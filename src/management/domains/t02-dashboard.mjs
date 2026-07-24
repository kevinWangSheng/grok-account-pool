// M10-T05 Dashboard snapshot composition. M07/M08 own every formula; this module only
// validates, selects and maps domain results into the typed snapshot contract. All reads
// happen inside one storage read snapshot (the caller supplies the scope), so the composed
// sections observe a single consistent view and `snapshotId` binds them together.

export const dashboardSnapshotContractVersion = 'grok-pool-dashboard-snapshot/v1';

export const dashboardTimeframes = Object.freeze(['1d', '7d', '30d']);
export const defaultDashboardTimeframe = '7d';

const SUBSCRIPTION_PREFIX = 'subscription-credit.';
const EXCLUDED_METRIC_SEGMENTS = Object.freeze(['.on-demand.', '.history.', '.prepaid.']);

function sectionQuality({ source = 'unobserved', quality = 'unknown', freshness = 'missing', observedAt = null } = {}) {
  return Object.freeze({ source, quality, freshness, observedAt });
}

function metricCell(view) {
  if (!view) return null;
  return Object.freeze({
    value: view.value ?? null, unit: view.unit ?? null,
    source: view.source ?? 'unobserved', quality: view.quality ?? 'unknown',
    freshness: view.freshness ?? 'missing', observedAt: view.observedAt ?? null,
  });
}

// Select the per-window subscription-credit metric by suffix. Metric names embed the
// provider's period naming; the window's own periodKind stays authoritative, so the
// selection excludes on-demand/history/prepaid pools instead of hardcoding period names.
function windowMetric(metrics, suffix) {
  const key = Object.keys(metrics ?? {}).find(name => name.startsWith(SUBSCRIPTION_PREFIX)
    && name.endsWith(suffix)
    && !EXCLUDED_METRIC_SEGMENTS.some(segment => name.includes(segment)));
  return key ? metrics[key] : null;
}

function trendSeries(buckets, pick) {
  return Object.freeze(buckets.map(bucket => Object.freeze({ from: bucket.from, to: bucket.to, value: pick(bucket) })));
}

function quotaWindowView(window) {
  const limit = metricCell(windowMetric(window.metrics, '.limit'));
  const used = metricCell(windowMetric(window.metrics, '.used'));
  const usedPercent = metricCell(windowMetric(window.metrics, '.used-percent'));
  const remaining = limit?.value != null && used?.value != null
    ? Object.freeze({ value: limit.value - used.value, unit: limit.unit, source: limit.source, quality: 'derived', freshness: limit.freshness, observedAt: used.observedAt })
    : null;
  return Object.freeze({
    periodKind: window.periodKind ?? null, periodStart: window.periodStart ?? null,
    resetAt: window.resetAt ?? null, observationCount: window.observationCount ?? 0,
    limit, used, usedPercent, remaining,
  });
}

function freshest(values) {
  const observed = values.filter(Boolean).sort();
  return observed.length ? observed[observed.length - 1] : null;
}

// One snapshot, one identity: every section below is mapped from reads taken inside the
// same storage snapshot by the caller. Optional quota/projection failures degrade into
// typed unavailable entries; they never erase operational sections.
export function composeDashboardSnapshot({ timeframe, dashboard, accounts, accountingQuery = null }) {
  const observedAt = dashboard.observedAt;
  const operational = dashboard.operational ?? null;
  const unavailable = [];
  const operationalQuality = sectionQuality(operational
    ? { source: 'M08.operational-analytics', quality: 'authoritative', freshness: 'fresh', observedAt: operational.snapshotAt }
    : { source: 'M08.operational-analytics' });
  if (!operational) unavailable.push({ field: 'requests', reason: 'operational-analytics-unavailable', requiredEvidence: 'M08-T03 operational analytics query' });

  const states = dashboard.accounts.states;
  const accountsSection = Object.freeze({
    total: dashboard.accounts.total,
    serving: dashboard.pool?.eligible ?? 0,
    active: states.enabled ?? 0,
    attention: dashboard.accounts.total - (states.enabled ?? 0),
    states,
    quality: sectionQuality({ source: 'M03/M04', quality: 'authoritative', freshness: 'fresh', observedAt }),
  });

  // Quota rows are pseudonymous: handle + operator label + resolved plan, never an email,
  // credential, raw response or provider account id.
  const quotaAccounts = [];
  const projectionRows = [];
  if (accountingQuery) {
    for (const account of accounts) {
      const reference = { account: account.id, label: account.label ?? null, plan: account.plan ?? null, planQuality: account.planQuality ?? 'unknown', state: account.state };
      try {
        const windows = accountingQuery.quotaWindows({ account: account.id });
        const observedWindows = windows.windows.filter(window => window.boundariesValid).map(quotaWindowView);
        quotaAccounts.push(Object.freeze({
          ...reference, windows: Object.freeze(observedWindows),
          currentWindow: windows.currentWindow ? quotaWindowView(windows.currentWindow) : null,
          reason: observedWindows.length ? null : 'no-quota-observations',
        }));
      } catch (error) {
        quotaAccounts.push(Object.freeze({ ...reference, windows: Object.freeze([]), currentWindow: null, reason: error?.code ?? 'quota-query-failed' }));
      }
      try {
        const projection = accountingQuery.quotaProjection({ account: account.id });
        projectionRows.push(Object.freeze({
          account: account.id, label: account.label ?? null,
          eligible: projection.eligible, reason: projection.reason ?? null, quality: projection.quality ?? 'unknown',
          sampleCount: projection.sampleCount ?? 0, prerequisites: projection.prerequisites ?? null,
          burnRatePercentPerHour: projection.burnRatePercentPerHour ?? null,
          usedPercent: projection.usedPercent ?? null, remainingPercent: projection.remainingPercent ?? null,
          periodStart: projection.periodStart ?? null, resetAt: projection.resetAt ?? null,
          projectedExhaustionAt: projection.projectedExhaustionAt ?? null,
          exhaustsBeforeReset: projection.exhaustsBeforeReset ?? null,
          pace: projection.pace ?? null,
        }));
      } catch (error) {
        projectionRows.push(Object.freeze({
          account: account.id, label: account.label ?? null, eligible: false, reason: error?.code ?? 'projection-query-failed',
          quality: 'unknown', sampleCount: 0, prerequisites: null, burnRatePercentPerHour: null, usedPercent: null,
          remainingPercent: null, periodStart: null, resetAt: null, projectedExhaustionAt: null, exhaustsBeforeReset: null, pace: null,
        }));
      }
    }
  } else {
    unavailable.push({ field: 'quota', reason: 'accounting-query-unavailable', requiredEvidence: 'M07 accounting query service' });
  }

  // Aggregate mirrors the pooled remaining/capacity view but only over accounts with an
  // observed current window and known values; every exclusion is counted with a reason.
  const aggregates = new Map();
  for (const row of quotaAccounts) {
    const window = row.currentWindow;
    // Only a missing current window excludes an account. A window with valid boundaries but
    // no provider period label (periodKind null — the real billing route carries none) is
    // still an observed, aggregatable window; the UI titles it from the observed boundaries.
    if (!window) {
      const key = 'unobserved';
      const group = aggregates.get(key) ?? { periodKind: null, unit: null, limit: 0, used: 0, included: 0, excluded: [], observed: false };
      group.excluded.push({ account: row.account, reason: row.reason ?? 'no-current-window' });
      aggregates.set(key, group);
      continue;
    }
    const key = `${window.periodKind ?? 'observed'}|${window.limit?.unit ?? window.used?.unit ?? 'unknown'}`;
    const group = aggregates.get(key) ?? { periodKind: window.periodKind ?? null, unit: window.limit?.unit ?? window.used?.unit ?? null, limit: 0, used: 0, included: 0, excluded: [], observed: true };
    if (window.limit?.value != null && window.used?.value != null) {
      group.limit += window.limit.value; group.used += window.used.value; group.included += 1;
    } else {
      group.excluded.push({ account: row.account, reason: window.limit?.value == null ? 'limit-unknown' : 'used-unknown' });
    }
    aggregates.set(key, group);
  }
  const observedAggregates = [...aggregates.values()].filter(group => group.observed);
  const unobservedExclusions = [...aggregates.values()].filter(group => !group.observed).flatMap(group => group.excluded);
  const quotaObserved = quotaAccounts.some(row => row.windows.length > 0);
  if (accountingQuery && !quotaObserved) unavailable.push({ field: 'quota', reason: 'no-quota-observations', requiredEvidence: 'M07-T03 provider quota collection run' });
  const quotaSection = Object.freeze({
    accounts: Object.freeze(quotaAccounts),
    aggregate: Object.freeze({
      groups: Object.freeze(observedAggregates.map(group => Object.freeze({
        periodKind: group.periodKind, unit: group.unit,
        accountsIncluded: group.included,
        limit: group.included ? group.limit : null, used: group.included ? group.used : null,
        remaining: group.included ? group.limit - group.used : null,
        usedPercent: group.included && group.limit > 0 ? (group.used / group.limit) * 100 : null,
        excluded: Object.freeze(group.excluded.map(entry => Object.freeze(entry))),
      }))),
      excludedAccounts: Object.freeze(unobservedExclusions.map(entry => Object.freeze(entry))),
    }),
    quality: sectionQuality(quotaObserved
      ? {
        source: 'M07.quota-reconciliation', quality: 'authoritative',
        freshness: quotaAccounts.some(row => row.currentWindow?.used?.freshness === 'fresh') ? 'fresh' : 'stale',
        observedAt: freshest(quotaAccounts.map(row => row.currentWindow?.used?.observedAt)),
      }
      : { source: 'M07.quota-reconciliation' }),
  });

  const eligibleProjections = projectionRows.filter(row => row.eligible);
  // Selection only, no arithmetic: the pool-level depletion feed is the eligible account
  // projected to exhaust first (accounts without an exhaustion date sort last).
  const depletionRow = [...eligibleProjections].sort((a, b) => (a.projectedExhaustionAt ?? '9999').localeCompare(b.projectedExhaustionAt ?? '9999'))[0] ?? null;
  if (accountingQuery && !eligibleProjections.length) unavailable.push({ field: 'projections', reason: 'prerequisites-unmet', requiredEvidence: 'at least two ordered quota observations for one account' });
  const projectionsSection = Object.freeze({
    prerequisites: Object.freeze({
      satisfied: eligibleProjections.length > 0,
      missing: Object.freeze(projectionRows.filter(row => !row.eligible).map(row => Object.freeze({ account: row.account, reason: row.reason ?? 'prerequisites-unmet' }))),
    }),
    accounts: Object.freeze(projectionRows),
    depletion: depletionRow ? Object.freeze({
      account: depletionRow.account, label: depletionRow.label,
      burnRatePercentPerHour: depletionRow.burnRatePercentPerHour,
      projectedExhaustionAt: depletionRow.projectedExhaustionAt, exhaustsBeforeReset: depletionRow.exhaustsBeforeReset,
      resetAt: depletionRow.resetAt, quality: depletionRow.quality,
    }) : null,
    pace: depletionRow?.pace ? Object.freeze({ account: depletionRow.account, label: depletionRow.label, ...depletionRow.pace }) : null,
    quality: sectionQuality(eligibleProjections.length
      ? { source: 'M07.quota-projection', quality: eligibleProjections.every(row => row.quality === 'derived') ? 'derived' : 'estimated', freshness: 'fresh', observedAt }
      : { source: 'M07.quota-projection' }),
  });

  return Object.freeze({
    contractVersion: dashboardSnapshotContractVersion,
    snapshotId: `dashboard-${timeframe}-${Date.parse(observedAt)}`,
    observedAt,
    timeframe: Object.freeze({
      key: timeframe,
      from: operational?.window.from ?? null, to: operational?.window.to ?? null,
      bucketSeconds: operational?.window.bucketSeconds ?? null, bucketCount: operational?.window.bucketCount ?? null,
    }),
    pool: dashboard.pool,
    runtime: dashboard.runtime ?? null,
    accounts: accountsSection,
    requests: Object.freeze({
      total: operational?.requests.total ?? null, lastHour: operational?.requests.lastHour ?? null,
      success: operational?.requests.success ?? null, failed: operational?.requests.failed ?? null,
      cancelled: operational?.requests.cancelled ?? null, attempts: operational?.requests.attempts ?? null,
      errorRate: operational?.requests.errorRate ?? null,
      topError: operational?.topError ?? null, latency: operational?.latency ?? null,
      quality: operationalQuality,
    }),
    tokens: Object.freeze({
      input: operational?.tokens.input ?? null, output: operational?.tokens.output ?? null,
      reasoning: operational?.tokens.reasoning ?? null, cached: operational?.tokens.cached ?? null,
      total: operational?.tokens.total ?? null,
      quality: operationalQuality,
    }),
    sessions: Object.freeze({
      active: operational?.sessions.active ?? null, total: operational?.sessions.total ?? null,
      activityTtlSeconds: operational?.sessions.ttlSeconds ?? null, definition: operational?.sessions.definition ?? null,
      quality: operationalQuality,
    }),
    trends: Object.freeze({
      requests: operational ? trendSeries(operational.buckets, bucket => bucket.requests) : Object.freeze([]),
      tokens: operational ? trendSeries(operational.buckets, bucket => bucket.tokens?.total ?? null) : Object.freeze([]),
      errorRate: operational ? trendSeries(operational.buckets, bucket => bucket.errorRate) : Object.freeze([]),
      latency: operational ? trendSeries(operational.buckets, bucket => bucket.averageLatencyMs ?? null) : Object.freeze([]),
    }),
    comparison: Object.freeze({
      canCompare: operational?.comparison.canCompare ?? false,
      earliestRetainedAt: operational?.comparison.earliestRetainedAt ?? null,
      requests: Object.freeze({ current: operational?.requests.total ?? null, previous: operational?.comparison.previous?.requests.total ?? null }),
      tokens: Object.freeze({ current: operational?.tokens.total ?? null, previous: operational?.comparison.previous?.tokens.total ?? null }),
      errors: Object.freeze({ current: operational?.requests.errorRate ?? null, previous: operational?.comparison.previous?.requests.errorRate ?? null }),
      latency: Object.freeze({ current: operational?.latency?.averageMs ?? null, previous: operational?.comparison.previous?.latency?.averageMs ?? null }),
    }),
    quota: quotaSection,
    projections: projectionsSection,
    unavailable: Object.freeze(unavailable.map(entry => Object.freeze(entry))),
  });
}
