import { operationalTimeframes, sameWatermarks } from './operational-analytics.mjs';

export const historicalReportContractVersion = 'grok-pool-historical-report/v1';

const DAY_MS = 86_400_000;
// Declared report bounds: a range covers at most 366 UTC days (leap-safe); hourly buckets
// are accepted up to 31 days; distribution row sets are bounded and fold into `other`.
export const historicalReportLimits = Object.freeze({
  maxRangeMs: 366 * DAY_MS,
  maxHourlyRangeMs: 31 * DAY_MS,
  hourlyDefaultRangeMs: 2 * DAY_MS,
  maxDistributionRows: 100,
});

export const activeAccountsDefinition = Object.freeze({
  rule: 'distinct accounts that served at least one attempt on a request received in the range',
});

export class HistoricalReportError extends Error {
  constructor(code, message) { super(message); this.name = 'HistoricalReportError'; this.code = code; }
}

const REPORT_CACHE_MAX_ENTRIES = 16;
const REPORT_CACHE_TTL_MS = 30_000;

const BUCKETS = Object.freeze({
  hour: Object.freeze({ mode: 'hour', seconds: 3_600 }),
  day: Object.freeze({ mode: 'day', seconds: 86_400 }),
});
const PRESET_BUCKET_MODE = Object.freeze({ '1d': 'hour', '7d': 'six-hour', '30d': 'day' });

function parseInstant(value, field) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw new HistoricalReportError('report-range-invalid', `report ${field} timestamp is invalid`);
  }
  return Date.parse(value);
}

function iso(ms) { return new Date(ms).toISOString(); }

// M08-T04 historical Reports analytics. One domain query for an arbitrary accepted UTC date
// range (preset or custom), the immediately preceding equal-length range, daily/hourly series
// and distributions by account, model, session and observed route class. Every request,
// error-rate, latency and token figure delegates to the single M08-T03 aggregation definition
// (OperationalAnalyticsQuery.aggregateWindow), so Reports and Dashboard cannot drift apart for
// the same observation boundary and bucket. Cost stays null: no accepted provider cost source
// exists (M07), and an unsupported cost must never be fabricated from token counts.
export class HistoricalReportQuery {
  constructor({ store, analytics, pseudonymizer, now = () => new Date(), limits = historicalReportLimits, cacheTtlMs = REPORT_CACHE_TTL_MS } = {}) {
    if (!store || !analytics || !pseudonymizer) throw new HistoricalReportError('report-dependencies-required', 'historical report store, analytics and pseudonymizer are required');
    this.store = store; this.analytics = analytics; this.pseudonymizer = pseudonymizer; this.now = now;
    this.limits = Object.freeze({ ...historicalReportLimits, ...limits });
    // Same consistency contract as the Dashboard aggregate cache: an entry is served only
    // when the storage watermarks read inside the same snapshot are unchanged, so a hit is
    // identical to recomputation at that snapshot (only snapshotAt is refreshed). Any write
    // through the store or external append invalidates; the TTL is a backstop.
    this.cacheTtlMs = cacheTtlMs;
    this.cache = new Map();
  }

  #resolveRange({ preset, from, to, bucket }) {
    const nowMs = this.now().getTime();
    if (preset !== null) {
      if (from !== null || to !== null || bucket !== null) throw new HistoricalReportError('report-input-conflict', 'a preset range does not accept explicit from/to/bucket');
      const spec = operationalTimeframes[preset];
      if (!spec) throw new HistoricalReportError('report-preset-invalid', 'report preset must be one of 1d, 7d, 30d');
      const toMs = Math.floor(nowMs / spec.bucketMs) * spec.bucketMs;
      return { preset, fromMs: toMs - spec.windowMs, toMs, bucketSeconds: spec.bucketMs / 1000, bucketMode: PRESET_BUCKET_MODE[preset] };
    }
    if (from === null || to === null) throw new HistoricalReportError('report-range-invalid', 'a custom report range requires both from and to');
    const fromMs = parseInstant(from, 'from'); const toMs = parseInstant(to, 'to');
    if (fromMs >= toMs) throw new HistoricalReportError('report-range-invalid', 'report range start must be before its end');
    if (toMs - fromMs > this.limits.maxRangeMs) throw new HistoricalReportError('report-range-too-wide', `report range exceeds the declared ${this.limits.maxRangeMs / DAY_MS}-day bound`);
    if (bucket !== null && !BUCKETS[bucket]) throw new HistoricalReportError('report-bucket-invalid', 'report bucket must be hour or day');
    const resolved = bucket ?? ((toMs - fromMs) <= this.limits.hourlyDefaultRangeMs ? 'hour' : 'day');
    if (resolved === 'hour' && toMs - fromMs > this.limits.maxHourlyRangeMs) throw new HistoricalReportError('report-bucket-invalid', `hourly report buckets are bounded to ${this.limits.maxHourlyRangeMs / DAY_MS} days`);
    return { preset: null, fromMs, toMs, bucketSeconds: BUCKETS[resolved].seconds, bucketMode: resolved };
  }

  // Bounds one distribution to maxDistributionRows sorted by share (requests descending, key
  // ascending, unattributed handled by the caller); the remainder folds into `other` with
  // `truncated: true`. Percentages use the distribution's own metric denominator.
  #shape({ metric, denominator, rows, keyOf, sortKeyOf, sumOf, unattributed = null }) {
    const sorted = [...rows].sort((left, right) => (right.requests - left.requests) || String(sortKeyOf(left)).localeCompare(String(sortKeyOf(right))));
    const kept = sorted.slice(0, this.limits.maxDistributionRows);
    const rest = sorted.slice(this.limits.maxDistributionRows);
    const shapeRow = row => Object.freeze({ ...row, share: denominator > 0 ? row.requests / denominator : null });
    const shaped = kept.map(shapeRow);
    let other = null;
    if (rest.length) other = Object.freeze({ key: 'other', ...rest.reduce((sum, row) => sumOf(sum, row), sumOf(null, null)), share: denominator > 0 ? rest.reduce((count, row) => count + row.requests, 0) / denominator : null });
    return Object.freeze({
      metric, denominator,
      rows: Object.freeze(shaped),
      other,
      unattributed: unattributed === null ? null : Object.freeze({ ...unattributed, share: denominator > 0 ? unattributed.requests / denominator : null }),
      truncated: rest.length > 0,
      groups: sorted.length,
    });
  }

  #distributions({ from, to }) {
    const accountRows = []; let accountUnattributed = { requests: 0, attempts: 0, failedAttempts: 0 };
    for (const row of this.store.operationalAccountDistribution({ from, to })) {
      const shaped = { requests: row.requests, attempts: row.attempts, failedAttempts: row.failedAttempts };
      if (row.accountId === null) accountUnattributed = shaped;
      else accountRows.push({ account: this.pseudonymizer.forAccount(row.accountId), ...shaped });
    }
    const accountDenominator = accountRows.reduce((sum, row) => sum + row.requests, 0) + accountUnattributed.requests;

    const modelRows = []; let nullModelRequests = 0;
    for (const row of this.store.operationalModelDistribution({ from, to })) {
      const tokens = Object.freeze({ input: row.input, output: row.output, reasoning: row.reasoning, cached: row.cached, total: row.total });
      if (row.modelId === null) nullModelRequests += row.requests;
      else modelRows.push({ model: row.modelId, requests: row.requests, tokens });
    }
    const withoutUsage = this.store.operationalUnattributedModelRequests({ from, to });
    const modelUnattributed = { requests: nullModelRequests + withoutUsage, reason: 'requests without an active usage leaf, or whose usage leaves carry no model observation' };
    const modelDenominator = modelRows.reduce((sum, row) => sum + row.requests, 0) + modelUnattributed.requests;

    const sessionRows = this.store.operationalSessionDistribution({ from, to })
      .map(row => ({ sessionId: row.sessionId, requests: row.requests, success: row.success, failed: row.failed, cancelled: row.cancelled }));
    const sessionDenominator = sessionRows.reduce((sum, row) => sum + row.requests, 0);

    const routeRows = this.store.operationalRouteClassDistribution({ from, to })
      .map(row => ({ routeClass: row.routeClass, requests: row.requests, success: row.success, failed: row.failed, cancelled: row.cancelled }));
    const routeDenominator = routeRows.reduce((sum, row) => sum + row.requests, 0);

    return Object.freeze({
      byAccount: this.#shape({
        metric: 'request-account attributions: a request retried or migrated across accounts counts once per serving account',
        denominator: accountDenominator, rows: accountRows, sortKeyOf: row => row.account,
        sumOf: (sum, row) => ({ requests: (sum?.requests ?? 0) + (row?.requests ?? 0), attempts: (sum?.attempts ?? 0) + (row?.attempts ?? 0), failedAttempts: (sum?.failedAttempts ?? 0) + (row?.failedAttempts ?? 0) }),
        unattributed: { ...accountUnattributed, reason: 'requests without any account-attributed attempt' },
      }),
      byModel: this.#shape({
        metric: 'logical requests with an active usage correction leaf per observed model',
        denominator: modelDenominator, rows: modelRows, sortKeyOf: row => row.model,
        sumOf: (sum, row) => ({
          requests: (sum?.requests ?? 0) + (row?.requests ?? 0),
          tokens: Object.freeze(Object.fromEntries(['input', 'output', 'reasoning', 'cached', 'total'].map(category => [category, (sum?.tokens?.[category] ?? 0) + (row?.tokens?.[category] ?? 0)]))),
        }),
        unattributed: modelUnattributed,
      }),
      bySession: this.#shape({
        metric: 'logical requests per session (conversation)',
        denominator: sessionDenominator, rows: sessionRows, sortKeyOf: row => row.sessionId,
        sumOf: (sum, row) => ({ requests: (sum?.requests ?? 0) + (row?.requests ?? 0), success: (sum?.success ?? 0) + (row?.success ?? 0), failed: (sum?.failed ?? 0) + (row?.failed ?? 0), cancelled: (sum?.cancelled ?? 0) + (row?.cancelled ?? 0) }),
      }),
      byRouteClass: this.#shape({
        metric: 'logical requests per observed route class',
        denominator: routeDenominator, rows: routeRows, sortKeyOf: row => row.routeClass,
        sumOf: (sum, row) => ({ requests: (sum?.requests ?? 0) + (row?.requests ?? 0), success: (sum?.success ?? 0) + (row?.success ?? 0), failed: (sum?.failed ?? 0) + (row?.failed ?? 0), cancelled: (sum?.cancelled ?? 0) + (row?.cancelled ?? 0) }),
      }),
    });
  }

  report({ preset = null, from = null, to = null, bucket = null } = {}) {
    const { fromMs, toMs, bucketSeconds, bucketMode } = this.#resolveRange({ preset, from, to, bucket });
    const nowMs = this.now().getTime();
    const snapshotAt = new Date(nowMs).toISOString();
    return this.store.readSnapshot(() => {
      const watermarks = this.store.operationalWatermarks();
      const cacheKey = `${preset}|${fromMs}|${toMs}|${bucketSeconds}|${bucketMode}`;
      const cached = this.cache.get(cacheKey);
      if (cached && nowMs - cached.createdMs <= this.cacheTtlMs && sameWatermarks(cached.watermarks, watermarks)) {
        this.cache.delete(cacheKey); this.cache.set(cacheKey, cached); // LRU refresh
        return Object.freeze({ ...cached.result, snapshotAt });
      }
      const current = this.analytics.aggregateWindow({ fromMs, toMs, bucketSeconds });
      const earliestRetainedAt = this.store.operationalEarliestRequestAt();
      const rangeMs = toMs - fromMs;
      // canCompare requires retained source data to reach the previous equal range's start.
      const canCompare = earliestRetainedAt !== null && earliestRetainedAt <= iso(fromMs - rangeMs);
      const previous = canCompare ? this.analytics.aggregateWindow({ fromMs: fromMs - rangeMs, toMs: fromMs, bucketSeconds }) : null;
      const truncated = earliestRetainedAt !== null && earliestRetainedAt > iso(fromMs);
      const result = Object.freeze({
        contractVersion: historicalReportContractVersion,
        preset,
        range: Object.freeze({ from: iso(fromMs), to: iso(toMs) }),
        timezone: 'UTC',
        bucket: Object.freeze({
          mode: bucketMode, seconds: bucketSeconds, count: current.window.bucketCount, alignment: 'UTC', halfOpen: true,
          partial: 'first/last buckets are partial when a custom range cuts into their UTC boundary',
        }),
        summary: Object.freeze({
          requests: current.requests, topError: current.topError, latency: current.latency, tokens: current.tokens,
          accountsActive: Object.freeze({ count: this.store.operationalActiveAccounts({ from: iso(fromMs), to: iso(toMs) }).count, definition: activeAccountsDefinition }),
        }),
        series: current.buckets,
        distributions: this.#distributions({ from: iso(fromMs), to: iso(toMs) }),
        comparison: Object.freeze({ canCompare, earliestRetainedAt, previous }),
        coverage: Object.freeze({
          earliestRetainedAt, truncated,
          coveredFrom: truncated ? earliestRetainedAt : iso(fromMs),
          definition: 'retained request history begins at earliestRetainedAt; ranges reaching before it are truncated and flagged',
        }),
        sourceQuality: Object.freeze({
          requests: 'authoritative requests ledger through the transactionally maintained request_operational_facts projection',
          attempts: 'authoritative attempts ledger; attempts never inflate logical request counts',
          tokens: 'active usage_observations correction leaves; unobserved categories are known zero, observed-only-unknown categories are null',
          latency: 'terminal request durations; missing or clock-skewed durations are excluded and counted',
          accountsActive: activeAccountsDefinition.rule,
          cost: 'unavailable: no accepted provider cost source exists (M07); cost is null and never inferred from token counts',
        }),
        cost: null,
        snapshotAt,
      });
      this.cache.set(cacheKey, { createdMs: nowMs, watermarks, result });
      while (this.cache.size > REPORT_CACHE_MAX_ENTRIES) this.cache.delete(this.cache.keys().next().value);
      return result;
    });
  }
}
