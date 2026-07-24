import { activeSessionDefinition } from '../sessions/management-query.mjs';

export const operationalAnalyticsContractVersion = 'grok-pool-operational-analytics/v1';

// Fixed Dashboard timeframe semantics (DASHBOARD_TEST_PLAN §3.1): server UTC, half-open
// [from,to) windows, UTC-aligned buckets, every bucket returned including zero-activity ones.
// The window end is the start of the bucket containing `now`, so only complete buckets are
// reported and a frozen midnight `T0` yields exactly the documented boundaries.
export const operationalTimeframes = Object.freeze({
  '1d': Object.freeze({ windowMs: 24 * 3_600_000, bucketMs: 3_600_000, bucketCount: 24 }),
  '7d': Object.freeze({ windowMs: 7 * 24 * 3_600_000, bucketMs: 6 * 3_600_000, bucketCount: 28 }),
  '30d': Object.freeze({ windowMs: 30 * 24 * 3_600_000, bucketMs: 24 * 3_600_000, bucketCount: 30 }),
});

export const activeSessionTtlSeconds = activeSessionDefinition.ttlSeconds;
const TOKEN_CATEGORIES = Object.freeze(['input', 'output', 'reasoning', 'cached', 'total']);
const CACHE_MAX_ENTRIES = 8;
const CACHE_TTL_MS = 30_000;

export class OperationalAnalyticsError extends Error {
  constructor(code, message) { super(message); this.name = 'OperationalAnalyticsError'; this.code = code; }
}

function iso(ms) { return new Date(ms).toISOString(); }

// Nearest-rank percentile, one-based: sorted value at ceil(p*N).
function nearestRank(p, n) { return Math.ceil(p * n); }

// The store emits bucket keys as ISO prefixes: 'YYYY-MM-DD' for day buckets and
// 'YYYY-MM-DDTHH' for hour-aligned buckets. Map a key back to its bucket start instant
// purely in UTC (DST-independent, leap-safe Date math).
function bucketStartMs(key, bucketMs) {
  if (key.length === 10) return Date.parse(`${key}T00:00:00.000Z`);
  const dayMs = Date.parse(`${key.slice(0, 10)}T00:00:00.000Z`);
  const hour = Number(key.slice(11, 13));
  if (bucketMs === 3_600_000) return dayMs + hour * 3_600_000;
  return dayMs + Math.floor(hour / 6) * 6 * 3_600_000;
}

export function sameWatermarks(left, right) {
  return left && right && Object.keys(right).every(key => left[key] === right[key]);
}

export class OperationalAnalyticsQuery {
  constructor({ store, sessions = null, now = () => new Date(), sessionTtlSeconds = activeSessionTtlSeconds, cacheTtlMs = CACHE_TTL_MS } = {}) {
    if (!store) throw new OperationalAnalyticsError('operational-analytics-store-required', 'operational analytics store is required');
    if (!Number.isSafeInteger(sessionTtlSeconds) || sessionTtlSeconds < 1) throw new OperationalAnalyticsError('operational-analytics-ttl-invalid', 'session activity TTL is invalid');
    this.store = store; this.now = now; this.sessionTtlSeconds = sessionTtlSeconds; this.sessions = sessions;
    this.cacheTtlMs = cacheTtlMs;
    // Bounded by returned bucket/error cardinality (LRU over window keys), never by row
    // count. Entries are validated against the storage watermarks inside the same read
    // snapshot that serves the call, so a hit is byte-identical to recomputation at that
    // snapshot; any write through the store (state transitions included) or any external
    // append invalidates. The TTL is a backstop, not the consistency mechanism.
    this.cache = new Map();
  }

  // One windowed aggregate over an arbitrary half-open [fromMs,toMs) range. Buckets align to
  // UTC boundaries; the first/last bucket is flagged `partial` when the range cuts into it.
  // This is the single aggregation definition: the Dashboard summary (#aggregate) and the
  // M08-T04 historical report both consume it, so they cannot drift apart.
  aggregateWindow({ fromMs, toMs, bucketSeconds }) {
    const from = iso(fromMs); const to = iso(toMs);
    const bucketMs = bucketSeconds * 1000;
    const firstStartMs = Math.floor(fromMs / bucketMs) * bucketMs;
    const bucketCount = Math.ceil((toMs - firstStartMs) / bucketMs);
    const buckets = Array.from({ length: bucketCount }, (_, index) => {
      const startMs = firstStartMs + index * bucketMs;
      return {
        from: iso(startMs), to: iso(startMs + bucketMs),
        partial: startMs < fromMs || startMs + bucketMs > toMs,
        requests: 0, attempts: 0, success: 0, failed: 0, cancelled: 0, errorRate: null,
        latencyEligible: 0, latencyTotalMs: 0, averageLatencyMs: null,
        tokenTriplets: Object.fromEntries(TOKEN_CATEGORIES.map(category => [category, { total: 0, known: 0, rows: 0 }])),
      };
    });
    const bucketFor = key => {
      const index = Math.floor((bucketStartMs(key, bucketMs) - firstStartMs) / bucketMs);
      return index >= 0 && index < buckets.length ? buckets[index] : null;
    };
    const latencyTotals = { terminal: 0, eligible: 0, totalMs: 0 };
    const tokenTotals = Object.fromEntries(TOKEN_CATEGORIES.map(category => [category, { total: 0, known: 0, rows: 0 }]));
    for (const row of this.store.operationalRequestWindowStats({ from, to, bucketSeconds })) {
      const bucket = bucketFor(row.bucketKey);
      if (bucket) {
        bucket.requests += row.total; bucket.attempts += row.attempts; bucket.success += row.success; bucket.failed += row.failed; bucket.cancelled += row.cancelled;
        bucket.latencyEligible += row.eligible; bucket.latencyTotalMs += row.total_ms;
      }
      latencyTotals.terminal += row.terminal; latencyTotals.eligible += row.eligible; latencyTotals.totalMs += row.total_ms;
      for (const category of TOKEN_CATEGORIES) {
        tokenTotals[category].total += row[`${category}_total`];
        tokenTotals[category].known += row[`${category}_known`];
        tokenTotals[category].rows += row[`${category}_rows`];
        if (bucket) {
          bucket.tokenTriplets[category].total += row[`${category}_total`];
          bucket.tokenTriplets[category].known += row[`${category}_known`];
          bucket.tokenTriplets[category].rows += row[`${category}_rows`];
        }
      }
    }
    for (const bucket of buckets) {
      const terminal = bucket.success + bucket.failed;
      bucket.errorRate = terminal > 0 ? bucket.failed / terminal : null;
      bucket.averageLatencyMs = bucket.latencyEligible > 0 ? bucket.latencyTotalMs / bucket.latencyEligible : null;
      delete bucket.latencyEligible; delete bucket.latencyTotalMs;
      // Same known/zero semantics as the window-level totals, applied per bucket.
      bucket.tokens = Object.freeze(Object.fromEntries(TOKEN_CATEGORIES.map(category => [category,
        bucket.tokenTriplets[category].rows === 0 ? 0 : bucket.tokenTriplets[category].known > 0 ? bucket.tokenTriplets[category].total : null])));
      delete bucket.tokenTriplets;
    }
    const totals = buckets.reduce((sum, bucket) => ({
      requests: sum.requests + bucket.requests, attempts: sum.attempts + bucket.attempts,
      success: sum.success + bucket.success, failed: sum.failed + bucket.failed, cancelled: sum.cancelled + bucket.cancelled,
    }), { requests: 0, attempts: 0, success: 0, failed: 0, cancelled: 0 });
    const terminal = totals.success + totals.failed;
    const latency = latencyTotals.terminal === 0 ? null : Object.freeze({
      count: latencyTotals.eligible, missingCount: latencyTotals.terminal - latencyTotals.eligible,
      averageMs: latencyTotals.eligible > 0 ? latencyTotals.totalMs / latencyTotals.eligible : null,
      p50Ms: latencyTotals.eligible > 0 ? this.store.operationalLatencyAtRank({ from, to, rank: nearestRank(0.5, latencyTotals.eligible) }) : null,
      p95Ms: latencyTotals.eligible > 0 ? this.store.operationalLatencyAtRank({ from, to, rank: nearestRank(0.95, latencyTotals.eligible) }) : null,
    });
    const errorClasses = this.store.operationalErrorClasses({ from, to });
    // A category observed only with unknown values stays null; an unobserved category is a
    // known zero. The materialized source already contains only active correction leaves.
    const tokens = Object.fromEntries(TOKEN_CATEGORIES.map(category => [category,
      tokenTotals[category].rows === 0 ? 0 : tokenTotals[category].known > 0 ? tokenTotals[category].total : null]));
    return Object.freeze({
      window: Object.freeze({ from, to, bucketSeconds, bucketCount }),
      requests: Object.freeze({
        total: totals.requests, success: totals.success, failed: totals.failed, cancelled: totals.cancelled,
        attempts: totals.attempts, errorRate: terminal > 0 ? totals.failed / terminal : null,
        lastHour: this.store.operationalRequestCount({ from: iso(toMs - 3_600_000), to }),
      }),
      topError: errorClasses.length ? Object.freeze({ class: errorClasses[0].failureClass, count: errorClasses[0].count }) : null,
      latency,
      tokens: Object.freeze(tokens),
      buckets: Object.freeze(buckets.map(bucket => Object.freeze(bucket))),
    });
  }

  // One Dashboard windowed aggregate (used for both the current and the previous comparison
  // window). Delegates to aggregateWindow and strips report-only partial-bucket flags so the
  // Dashboard bucket shape is unchanged.
  #aggregate({ fromMs, toMs, spec }) {
    const result = this.aggregateWindow({ fromMs, toMs, bucketSeconds: spec.bucketMs / 1000 });
    return Object.freeze({
      ...result,
      buckets: Object.freeze(result.buckets.map(({ partial, ...bucket }) => Object.freeze(bucket))),
    });
  }

  #activeSessions(snapshotAt) {
    if (this.sessions) return this.sessions.activeSummary({ at: snapshotAt, ttlSeconds: this.sessionTtlSeconds });
    const counts = this.store.operationalSessionCounts({
      activityFrom: iso(Date.parse(snapshotAt) - this.sessionTtlSeconds * 1000), activityTo: snapshotAt,
    });
    return Object.freeze({
      total: counts.total, active: counts.active, ttlSeconds: this.sessionTtlSeconds,
      definition: Object.freeze({ ...activeSessionDefinition, ttlSeconds: this.sessionTtlSeconds, activityWindowSeconds: this.sessionTtlSeconds }),
    });
  }

  summary({ timeframe = '1d' } = {}) {
    const spec = operationalTimeframes[timeframe];
    if (!spec) throw new OperationalAnalyticsError('operational-analytics-timeframe-invalid', 'timeframe must be one of 1d, 7d, 30d');
    const nowMs = this.now().getTime();
    const snapshotAt = new Date(nowMs).toISOString();
    return this.store.readSnapshot(() => {
      const toMs = Math.floor(nowMs / spec.bucketMs) * spec.bucketMs;
      const fromMs = toMs - spec.windowMs;
      const watermarks = this.store.operationalWatermarks();
      const cacheKey = `${timeframe}|${fromMs}|${this.sessionTtlSeconds}`;
      const cached = this.cache.get(cacheKey);
      if (cached && nowMs - cached.createdMs <= this.cacheTtlMs && sameWatermarks(cached.watermarks, watermarks)) {
        this.cache.delete(cacheKey); this.cache.set(cacheKey, cached); // LRU refresh
        // Window aggregates are unchanged, but active-session membership is relative to
        // snapshotAt and may cross the TTL boundary without any storage write. Recompute
        // that bounded section on every hit so a cached result remains truthful in time.
        return Object.freeze({ ...cached.result, sessions: this.#activeSessions(snapshotAt), snapshotAt });
      }
      const current = this.#aggregate({ fromMs, toMs, spec });
      const earliestRetainedAt = this.store.operationalEarliestRequestAt();
      // canCompare requires retained source data to reach the previous window start.
      const canCompare = earliestRetainedAt !== null && earliestRetainedAt <= iso(fromMs - spec.windowMs);
      const previous = canCompare ? this.#aggregate({ fromMs: fromMs - spec.windowMs, toMs: fromMs, spec }) : null;
      const result = Object.freeze({
        contractVersion: operationalAnalyticsContractVersion, timeframe,
        ...current,
        sessions: this.#activeSessions(snapshotAt),
        comparison: Object.freeze({ canCompare, earliestRetainedAt, previous }),
      });
      this.cache.set(cacheKey, { createdMs: nowMs, watermarks, result });
      while (this.cache.size > CACHE_MAX_ENTRIES) this.cache.delete(this.cache.keys().next().value);
      return Object.freeze({ ...result, snapshotAt });
    });
  }
}
