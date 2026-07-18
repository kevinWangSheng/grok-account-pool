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
}

export const reconciliationInternals = Object.freeze({ leafRows });
