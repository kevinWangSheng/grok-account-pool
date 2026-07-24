const QUALITY_RANK = Object.freeze({ authoritative: 4, derived: 3, estimated: 2, unknown: 1 });
const CATEGORIES = Object.freeze(['input', 'output', 'reasoning', 'cached', 'total']);

function immutable(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(immutable));
  if (value && typeof value === 'object') {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, immutable(item)])));
  }
  return value;
}

function leafRows(rows) {
  const corrected = new Set(rows.map(row => row.correction_of_id).filter(Boolean));
  return rows.filter(row => !corrected.has(row.id));
}

function pageAll(fetchPage) {
  const rows = [];
  let afterId = '';
  while (true) {
    const page = fetchPage(afterId);
    rows.push(...page);
    if (page.length < 1000) return rows;
    const next = page.at(-1).id;
    if (next === afterId) throw new Error('accounting pagination did not advance');
    afterId = next;
  }
}

function effectiveFreshness(row, nowMs) {
  if (row.freshness_state === 'stale') return 'stale';
  if (row.fresh_until !== null && Date.parse(row.fresh_until) <= nowMs) return 'stale';
  return row.freshness_state;
}

function aggregateKey(row, dimensions) {
  return dimensions.map(dimension => row[dimension] ?? null).join('\u001f');
}

export class AccountingReconciler {
  constructor({ store, now = () => new Date() }) {
    this.store = store;
    this.now = now;
  }

  activeLedger() {
    const usage = leafRows(pageAll(afterId => this.store.listUsageObservations({ afterId, limit: 1000 })));
    const quota = leafRows(pageAll(afterId => this.store.listQuotaObservations({ afterId, limit: 1000 })));
    return immutable({ usage, quota });
  }

  aggregateUsage({ dimensions = ['account_id'], observedFrom = null, observedTo = null } = {}) {
    const allowed = new Set(['account_id', 'model_id', 'conversation_id', 'request_id', 'attempt_id']);
    for (const dimension of dimensions) if (!allowed.has(dimension)) throw new Error(`unsupported accounting dimension: ${dimension}`);
    const rows = this.activeLedger().usage.filter(row => (!observedFrom || row.observed_at >= observedFrom) && (!observedTo || row.observed_at < observedTo));
    const groups = new Map();
    for (const row of rows) {
      const key = aggregateKey(row, dimensions);
      if (!groups.has(key)) {
        const identity = Object.fromEntries(dimensions.map(dimension => [dimension, row[dimension] ?? null]));
        groups.set(key, { ...identity, categories: Object.fromEntries(CATEGORIES.map(category => [category, { knownTotal: 0, knownCount: 0, unknownCount: 0 }])) });
      }
      const category = groups.get(key).categories[row.category];
      if (!category) continue;
      if (row.token_count === null) category.unknownCount += 1;
      else { category.knownTotal += row.token_count; category.knownCount += 1; }
    }
    return immutable([...groups.values()].sort((a, b) => aggregateKey(a, dimensions).localeCompare(aggregateKey(b, dimensions))));
  }

  capacitySnapshot({ accountId, modelId = undefined, at = this.now().toISOString() }) {
    const nowMs = Date.parse(at);
    const rows = this.activeLedger().quota.filter(row => row.account_id === accountId.toLowerCase() && (modelId === undefined || row.model_id === modelId));
    const byMetric = new Map();
    for (const row of rows) {
      const current = byMetric.get(row.metric);
      const rank = QUALITY_RANK[row.quality] ?? 0;
      const currentRank = current ? QUALITY_RANK[current.quality] ?? 0 : -1;
      if (!current || rank > currentRank || (rank === currentRank && `${row.observed_at}\u001f${row.id}` > `${current.observed_at}\u001f${current.id}`)) byMetric.set(row.metric, row);
    }
    const metrics = {};
    for (const [metric, row] of byMetric) metrics[metric] = {
      value: row.numeric_value, unit: row.unit, source: row.source, quality: row.quality,
      freshness: effectiveFreshness(row, nowMs), observedAt: row.observed_at, freshUntil: row.fresh_until, resetAt: row.reset_at,
    };
    const classified = [...byMetric.values()].filter(row => row.capacity_class !== 'unknown').sort((a, b) => {
      const rank = (QUALITY_RANK[b.quality] ?? 0) - (QUALITY_RANK[a.quality] ?? 0);
      return rank || b.observed_at.localeCompare(a.observed_at) || b.id.localeCompare(a.id);
    })[0] ?? null;
    let capacityClass = classified?.capacity_class ?? 'unknown';
    let freshness = classified ? effectiveFreshness(classified, nowMs) : 'unknown';
    if (classified?.reset_at && Date.parse(classified.reset_at) <= nowMs && capacityClass === 'quota-exhausted') {
      capacityClass = 'unknown';
      freshness = 'stale';
    }
    return immutable({ accountId: accountId.toLowerCase(), modelId: modelId ?? null, at, capacityClass, quality: classified?.quality ?? 'unknown', freshness, metrics, sourceObservationId: classified?.source_observation_id ?? null });
  }

  resetHistory({ accountId }) {
    return immutable(this.activeLedger().quota.filter(row => row.account_id === accountId.toLowerCase() && (row.reset_at !== null || ['quota-exhausted', 'available'].includes(row.capacity_class)))
      .sort((a, b) => a.observed_at.localeCompare(b.observed_at) || a.id.localeCompare(b.id))
      .map(row => ({ observationId: row.id, capacityClass: row.capacity_class, observedAt: row.observed_at, resetAt: row.reset_at, quality: row.quality })));
  }

  projectExhaustion({ accountId, modelId = undefined, category = 'total', at = this.now().toISOString() }) {
    const snapshot = this.capacitySnapshot({ accountId, modelId, at });
    const remainingEntry = Object.entries(snapshot.metrics).find(([metric, value]) => /remaining$/i.test(metric) && value.value !== null);
    if (!remainingEntry) return immutable({ accountId: accountId.toLowerCase(), modelId: modelId ?? null, category, quality: 'unknown', projectedAt: null, reason: 'remaining-unknown' });
    const rows = this.activeLedger().usage.filter(row => row.account_id === accountId.toLowerCase() && row.category === category && row.token_count !== null && (modelId === undefined || row.model_id === modelId));
    if (rows.length < 2) return immutable({ accountId: accountId.toLowerCase(), modelId: modelId ?? null, category, quality: 'unknown', projectedAt: null, reason: 'insufficient-usage-history' });
    rows.sort((a, b) => a.observed_at.localeCompare(b.observed_at) || a.id.localeCompare(b.id));
    const elapsedMs = Date.parse(rows.at(-1).observed_at) - Date.parse(rows[0].observed_at);
    const consumed = rows.reduce((sum, row) => sum + row.token_count, 0);
    if (elapsedMs <= 0 || consumed <= 0) return immutable({ accountId: accountId.toLowerCase(), modelId: modelId ?? null, category, quality: 'unknown', projectedAt: null, reason: 'rate-unavailable' });
    const remaining = remainingEntry[1].value;
    const projectedAt = new Date(Date.parse(at) + remaining / (consumed / elapsedMs)).toISOString();
    const authoritativeInputs = remainingEntry[1].quality === 'authoritative' && rows.every(row => row.quality === 'authoritative');
    return immutable({ accountId: accountId.toLowerCase(), modelId: modelId ?? null, category, quality: authoritativeInputs ? 'derived' : 'estimated', projectedAt, reason: 'linear-observed-rate', doesNotOverrideCapacity: true });
  }

  // M07-T03 provider quota windows (E03/V03 restricted contract). Windowed rows carry
  // period_start/reset_at; response-scoped rate-limit rows stay unwindowed. A reset
  // rollover only ever appends a new window; prior periods are immutable history.
  #providerQuotaLeaves(accountId, provider) {
    const rows = pageAll(afterId => this.store.listQuotaObservations({ accountId, afterId, limit: 1000 }));
    return leafRows(rows).filter(row => row.provider === provider);
  }

  quotaCollectionStatus({ accountId, provider = 'grok-cli-oauth' } = {}) {
    const runs = pageAll(afterId => this.store.listQuotaCollectionRuns({ accountId, afterId, limit: 1000 }))
      .filter(run => run.provider === provider);
    const latest = new Map();
    for (const run of runs) {
      const key = `${run.route}`;
      const existing = latest.get(key);
      if (!existing || `${run.observed_at}${run.id}` > `${existing.observed_at}${existing.id}`) latest.set(key, run);
    }
    const routes = {};
    for (const [route, run] of [...latest.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      routes[route] = {
        outcome: run.outcome, httpStatus: run.http_status, reason: run.reason,
        unavailableFields: JSON.parse(run.unavailable_fields_json), attempt: run.attempt,
        trigger: run.collection_trigger, observedAt: run.observed_at,
      };
    }
    return immutable({ accountId: accountId.toLowerCase(), provider, routes });
  }

  quotaWindows({ accountId, provider = 'grok-cli-oauth', at = this.now().toISOString() } = {}) {
    const nowMs = Date.parse(at);
    const rows = this.#providerQuotaLeaves(accountId.toLowerCase(), provider);
    const windowGroups = new Map();
    const unwindowed = new Map();
    const metricView = row => ({
      value: row.numeric_value, unit: row.unit, label: row.label, source: row.source, quality: row.quality,
      freshness: effectiveFreshness(row, nowMs), observedAt: row.observed_at,
      freshUntil: row.fresh_until, resetAt: row.reset_at, capacityClass: row.capacity_class,
    });
    const put = (map, key, row) => {
      const existing = map.get(key);
      if (!existing || `${row.observed_at}${row.id}` > `${existing.observed_at}${existing.id}`) map.set(key, row);
    };
    for (const row of rows) {
      if (row.period_start === null) { put(unwindowed, row.metric, row); continue; }
      const key = `${row.period_start}${row.reset_at ?? ''}`;
      if (!windowGroups.has(key)) windowGroups.set(key, { periodStart: row.period_start, resetAt: row.reset_at, rows: [] });
      windowGroups.get(key).rows.push(row);
    }
    const windows = [...windowGroups.values()].map(group => {
      const metrics = new Map();
      for (const row of group.rows) put(metrics, row.metric, row);
      const periodKind = group.rows.find(row => row.period_kind !== null)?.period_kind ?? null;
      const boundariesValid = group.resetAt === null || Date.parse(group.periodStart) < Date.parse(group.resetAt);
      return {
        periodKind, periodStart: group.periodStart, resetAt: group.resetAt,
        boundariesValid,
        metrics: Object.fromEntries([...metrics.entries()].map(([metric, row]) => [metric, metricView(row)])),
        observationCount: group.rows.length,
      };
    }).sort((a, b) => a.periodStart.localeCompare(b.periodStart) || (a.resetAt ?? '').localeCompare(b.resetAt ?? ''));
    windows.forEach((window, index) => {
      window.rolloverFrom = index > 0 ? windows[index - 1].periodStart : null;
      window.resetDetected = index > 0;
    });
    const currentWindow = windows.filter(window => window.resetAt !== null && window.boundariesValid).at(-1) ?? null;
    return immutable({
      accountId: accountId.toLowerCase(), provider, at,
      currentWindow,
      windows,
      unwindowed: { metrics: Object.fromEntries([...unwindowed.entries()].map(([metric, row]) => [metric, metricView(row)])) },
    });
  }

  quotaAggregates({ accountId, provider = 'grok-cli-oauth', at = this.now().toISOString() } = {}) {
    const { windows } = this.quotaWindows({ accountId, provider, at });
    const groups = new Map();
    for (const window of windows) {
      const eligible = window.boundariesValid && window.resetAt !== null;
      for (const [metric, view] of Object.entries(window.metrics)) {
        const key = `${window.periodKind ?? 'unknown'}${view.unit}`;
        if (!groups.has(key)) groups.set(key, { periodKind: window.periodKind ?? 'unknown', unit: view.unit, metrics: new Set(), windowStarts: new Set(), eligibleWindows: new Set(), excludedWindows: new Set(), excludedReasons: new Set() });
        const group = groups.get(key);
        group.metrics.add(metric);
        group.windowStarts.add(window.periodStart);
        if (eligible) group.eligibleWindows.add(window.periodStart);
        else {
          group.excludedWindows.add(window.periodStart);
          group.excludedReasons.add(!window.boundariesValid ? 'period-boundaries-invalid' : 'reset-unknown');
        }
      }
    }
    return immutable({
      accountId: accountId.toLowerCase(), provider, at,
      groups: [...groups.values()].sort((a, b) => `${a.periodKind}${a.unit}`.localeCompare(`${b.periodKind}${b.unit}`)).map(group => ({
        periodKind: group.periodKind, unit: group.unit,
        metrics: [...group.metrics].sort(),
        windowCount: group.windowStarts.size,
        eligibleWindowCount: group.eligibleWindows.size,
        excludedWindowCount: group.excludedWindows.size,
        excludedReasons: [...group.excludedReasons].sort(),
      })),
    });
  }

  // Depletion/pace projection for the subscription-credit percent domain. Never
  // combines units across domains and never overrides scheduler capacity. Golden
  // oracle: DSH-F03 (constant-rate linear method declared in DASHBOARD_TEST_PLAN §3.3).
  projectSubscriptionCredit({ accountId, provider = 'grok-cli-oauth', metric = 'subscription-credit.monthly.used-percent', at = this.now().toISOString() } = {}) {
    const account = accountId.toLowerCase();
    const atMs = Date.parse(at);
    const base = { accountId: account, provider, metric, at, method: 'linear-constant-rate', doesNotOverrideCapacity: true };
    const done = result => immutable({ ...base, ...result });
    const { currentWindow } = this.quotaWindows({ accountId: account, provider, at });
    if (!currentWindow) {
      return done({ eligible: false, quality: 'unknown', reason: 'no-current-window', sampleCount: 0, prerequisites: { window: { satisfied: false, reason: 'no-current-window' } }, projectedExhaustionAt: null, pace: null });
    }
    const resetMs = Date.parse(currentWindow.resetAt);
    const startMs = Date.parse(currentWindow.periodStart);
    const samples = this.#providerQuotaLeaves(account, provider)
      .filter(row => row.metric === metric && row.period_start === currentWindow.periodStart && row.numeric_value !== null)
      .sort((a, b) => a.observed_at.localeCompare(b.observed_at) || a.id.localeCompare(b.id));
    const latest = samples.at(-1) ?? null;
    const prerequisites = {
      window: { satisfied: true },
      reset: resetMs > atMs ? { satisfied: true } : { satisfied: false, reason: 'reset-elapsed' },
      samples: samples.length >= 2 ? { satisfied: true, count: samples.length } : { satisfied: false, count: samples.length, reason: 'insufficient-history' },
      remaining: latest !== null && latest.numeric_value <= 100 ? { satisfied: true } : { satisfied: false, reason: 'remaining-unknown' },
    };
    const eligible = Object.values(prerequisites).every(prerequisite => prerequisite.satisfied);
    if (!eligible) {
      const reason = Object.values(prerequisites).find(prerequisite => !prerequisite.satisfied)?.reason ?? 'prerequisites-unmet';
      return done({ eligible: false, quality: 'unknown', reason, sampleCount: samples.length, prerequisites, projectedExhaustionAt: null, pace: null });
    }
    const first = samples[0];
    const elapsedHours = (Date.parse(latest.observed_at) - Date.parse(first.observed_at)) / 3_600_000;
    const burnRate = elapsedHours > 0 ? (latest.numeric_value - first.numeric_value) / elapsedHours : 0;
    const remainingPercent = 100 - latest.numeric_value;
    let projectedExhaustionAt = null;
    let exhaustsBeforeReset = null;
    let reason;
    if (elapsedHours <= 0) reason = 'rate-unavailable';
    else if (burnRate <= 0) reason = 'zero-burn';
    else {
      // Rounded to the nearest millisecond so constant-rate projections on exact
      // rational vectors (DSH-F03) land on the exact boundary timestamp.
      const projectedMs = Math.round(Date.parse(latest.observed_at) + remainingPercent / burnRate * 3_600_000);
      exhaustsBeforeReset = projectedMs < resetMs;
      projectedExhaustionAt = exhaustsBeforeReset ? new Date(projectedMs).toISOString() : null;
      reason = exhaustsBeforeReset ? 'linear-observed-rate' : 'reset-precedes-exhaustion';
    }
    const scheduleSatisfied = Number.isFinite(startMs) && Number.isFinite(resetMs) && startMs < resetMs;
    let pace = null;
    if (scheduleSatisfied) {
      const periodHours = (resetMs - startMs) / 3_600_000;
      const scheduledUsedPercent = (atMs - startMs) / (resetMs - startMs) * 100;
      const limitView = currentWindow.metrics['subscription-credit.monthly.limit'] ?? null;
      const total = limitView && limitView.value !== null && limitView.value > 0 ? limitView.value : null;
      pace = {
        scheduledUsedPercent,
        paceDeltaPercent: latest.numeric_value - scheduledUsedPercent,
        throttleToSchedulePercent: burnRate > 0 ? 100 / periodHours / burnRate * 100 : null,
        absolute: total !== null ? { total, used: latest.numeric_value / 100 * total, remaining: remainingPercent / 100 * total, unit: limitView.unit } : null,
        absoluteReason: total !== null ? null : 'total-capacity-unknown',
      };
    }
    const inputQualities = samples.map(row => row.quality);
    if (currentWindow.metrics['subscription-credit.monthly.limit']) inputQualities.push(currentWindow.metrics['subscription-credit.monthly.limit'].quality);
    const quality = inputQualities.every(value => value === 'authoritative') ? 'derived' : 'estimated';
    return done({
      eligible: true, quality, reason, sampleCount: samples.length, prerequisites,
      samples: { firstObservedAt: first.observed_at, lastObservedAt: latest.observed_at },
      burnRatePercentPerHour: elapsedHours > 0 ? burnRate : null,
      usedPercent: latest.numeric_value,
      remainingPercent,
      periodStart: currentWindow.periodStart,
      resetAt: currentWindow.resetAt,
      projectedExhaustionAt,
      exhaustsBeforeReset,
      pace,
    });
  }
}

export const reconciliationInternals = Object.freeze({ leafRows });
