import crypto from 'node:crypto';

import { AccountingReconciler } from './reconciliation.mjs';

export const accountingQueryContractVersion = 'grok-pool-accounting-query/v1';

export class AccountingQueryError extends Error {
  constructor(code, message) { super(message); this.name = 'AccountingQueryError'; this.code = code; }
}

function bounded(value, fallback = 100) {
  const parsed = value === undefined || value === null || value === '' ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 1000) throw new AccountingQueryError('accounting-query-limit-invalid', 'accounting query limit must be between 1 and 1000');
  return parsed;
}

function optionalTimestamp(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new AccountingQueryError(`accounting-query-${field}-invalid`, `${field} must be an ISO timestamp`);
  return value;
}

function worstQuality(rows) {
  if (!rows.length || rows.every(row => row.quality === 'unknown')) return 'unknown';
  if (rows.some(row => row.quality === 'estimated')) return 'estimated';
  if (rows.some(row => row.quality === 'derived') || new Set(rows.map(row => row.quality)).size > 1) return 'derived';
  return 'authoritative';
}

function worstFreshness(rows) {
  if (!rows.length || rows.some(row => row.freshness_state === 'unknown')) return 'unknown';
  return rows.some(row => row.freshness_state === 'stale') ? 'stale' : 'fresh';
}

export class AccountingQueryService {
  constructor({ store, pseudonymizer = null, cursorKey = null, now = () => new Date(), snapshotTtlMs = 300_000, maxSnapshots = 32 } = {}) {
    if (!store) throw new AccountingQueryError('accounting-query-store-required', 'accounting query store is required');
    this.store = store; this.pseudonymizer = pseudonymizer; this.cursorKey = cursorKey; this.now = now;
    this.snapshotTtlMs = snapshotTtlMs; this.maxSnapshots = maxSnapshots; this.snapshots = new Map();
  }

  #account(accountId) {
    if (!this.pseudonymizer) throw new AccountingQueryError('accounting-query-pseudonymizer-required', 'management accounting queries require an account pseudonymizer');
    return this.pseudonymizer.forAccount(accountId);
  }

  // Filters as the store understands them, or null when the account handle names
  // no stored account — the JS filter simply matched nothing in that case, so the
  // caller returns an empty result rather than the error the resolver throws.
  #storeFilters(filters) {
    const resolved = {
      conversationId: filters.session ? filters.session.toLowerCase() : null,
      modelId: filters.model === undefined ? undefined : filters.model || null,
      observedFrom: filters.observedFrom, observedTo: filters.observedTo,
    };
    if (!filters.account) return resolved;
    try { return { ...resolved, accountId: this.#accountIdForHandle(filters.account) }; }
    catch (error) {
      if (error?.code === 'accounting-query-account-unknown') return null;
      throw error;
    }
  }

  #filters({ account = null, model = undefined, session = null, observedFrom = null, observedTo = null } = {}) {
    const from = optionalTimestamp(observedFrom, 'observed-from'); const to = optionalTimestamp(observedTo, 'observed-to');
    if (from && to && from >= to) throw new AccountingQueryError('accounting-query-time-range-invalid', 'observedFrom must precede observedTo');
    if (account !== null && account !== '' && !/^acct-[0-9a-f]{16}$/.test(account)) throw new AccountingQueryError('accounting-query-account-invalid', 'account filter must be an opaque account handle');
    if (session !== null && session !== '' && !/^[0-9a-f-]{36}$/i.test(session)) throw new AccountingQueryError('accounting-query-session-invalid', 'session filter is invalid');
    if (model !== undefined && model !== null && typeof model !== 'string') throw new AccountingQueryError('accounting-query-model-invalid', 'model filter is invalid');
    return Object.freeze({ account: account || null, model, session: session || null, observedFrom: from, observedTo: to });
  }

  #cleanupSnapshots() {
    const current = this.now().getTime();
    for (const [id, snapshot] of this.snapshots) if (snapshot.expiresAt <= current) this.snapshots.delete(id);
    while (this.snapshots.size >= this.maxSnapshots) this.snapshots.delete(this.snapshots.keys().next().value);
  }

  #cursor(payload) {
    if ((typeof this.cursorKey !== 'string' && !Buffer.isBuffer(this.cursorKey)) || this.cursorKey.length < 16) throw new AccountingQueryError('accounting-query-cursor-key-required', 'paginated accounting queries require a cursor key');
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = crypto.createHmac('sha256', this.cursorKey).update(body).digest('base64url');
    return `${body}.${signature}`;
  }

  #parseCursor(cursor, resource, filters) {
    try {
      const [body, signature, extra] = cursor.split('.'); if (!body || !signature || extra) throw new Error();
      const expected = crypto.createHmac('sha256', this.cursorKey).update(body).digest(); const supplied = Buffer.from(signature, 'base64url');
      if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) throw new Error();
      const parsed = JSON.parse(Buffer.from(body, 'base64url')); const snapshot = this.snapshots.get(parsed.sid);
      if (parsed.v !== 1 || parsed.resource !== resource || parsed.exp <= this.now().getTime() || !snapshot || snapshot.filters !== JSON.stringify(filters)) throw new Error();
      return Object.freeze({ parsed, snapshot });
    } catch { throw new AccountingQueryError('accounting-query-cursor-invalid', 'accounting query cursor is invalid, expired, or belongs to another query'); }
  }

  #page(resource, rows, filters, { cursor = null, limit } = {}) {
    const pageLimit = bounded(limit); this.#cleanupSnapshots(); let snapshot; let offset = 0;
    if (cursor) ({ parsed: { offset }, snapshot } = this.#parseCursor(cursor, resource, filters));
    else {
      const id = crypto.randomUUID(); const expiresAt = this.now().getTime() + this.snapshotTtlMs;
      snapshot = Object.freeze({ id, expiresAt, filters: JSON.stringify(filters), items: Object.freeze(rows) }); this.snapshots.set(id, snapshot);
    }
    const items = snapshot.items.slice(offset, offset + pageLimit); const nextOffset = offset + items.length;
    return Object.freeze({ contractVersion: accountingQueryContractVersion, snapshotId: `${resource}:${snapshot.id}`, items: Object.freeze(items), limit: pageLimit,
      nextCursor: nextOffset < snapshot.items.length ? this.#cursor({ v: 1, resource, sid: snapshot.id, offset: nextOffset, exp: snapshot.expiresAt }) : null });
  }

  // Read path behind every account list and dashboard render, which the UI polls
  // every 5s. Both reductions belong in SQL: the observation tables grow on every
  // proxied request, and pulling their full history through synchronous page reads
  // blocked the shared event loop long enough to stall the CLI proxy as well.
  accountSnapshot(accountId) {
    const quota = this.store.latestQuotaObservationsPerMetric(accountId).map(row => Object.freeze({
      metric: row.metric, scope: row.scope, model: row.model_id, value: row.numeric_value, unit: row.unit,
      source: row.source, quality: row.quality, freshness: row.freshness_state, observedAt: row.observed_at,
      freshUntil: row.fresh_until, resetAt: row.reset_at, capacityClass: row.capacity_class,
    // Scope closes the ordering: one metric name can appear under several scopes,
    // and SQL row order is not a tiebreak worth depending on.
    })).sort((a, b) => a.metric.localeCompare(b.metric) || (a.model ?? '').localeCompare(b.model ?? '') || a.scope.localeCompare(b.scope));
    const totals = {};
    const qualities = new Set();
    const freshness = new Set();
    let observationCount = 0;
    for (const row of this.store.usageTotalsPerCategory(accountId)) {
      qualities.add(row.quality); freshness.add(row.freshness_state); observationCount += row.observation_count;
      // A category observed only without a token count stays null; any numeric
      // observation for it wins, whichever group carries it.
      if (row.valued_count > 0) totals[row.category] = (totals[row.category] ?? 0) + row.token_total;
      else if (!(row.category in totals)) totals[row.category] = null;
    }
    const newestQuota = [...quota].sort((a, b) => b.observedAt.localeCompare(a.observedAt));
    const capacity = newestQuota.find(item => item.capacityClass !== 'unknown')
      ?? newestQuota[0]
      ?? Object.freeze({ capacityClass: 'unknown', quality: 'unknown', freshness: 'unknown', observedAt: null, source: 'unobserved' });
    return Object.freeze({
      contractVersion: accountingQueryContractVersion,
      quota: Object.freeze(quota),
      usage: Object.freeze({ totals: Object.freeze(totals), observationCount, qualities: Object.freeze([...qualities].sort()), freshness: Object.freeze([...freshness].sort()) }),
      capacity: Object.freeze({ capacityClass: capacity.capacityClass, quality: capacity.quality, freshness: capacity.freshness, observedAt: capacity.observedAt, source: capacity.source, resetAt: capacity.resetAt ?? null }),
    });
  }

  poolSnapshot(accountIds) {
    if (!Array.isArray(accountIds)) throw new AccountingQueryError('account-ids-invalid', 'account ids must be an array');
    const accounts = Object.fromEntries(accountIds.map(accountId => [accountId, this.accountSnapshot(accountId)]));
    const usageTotals = {};
    for (const snapshot of Object.values(accounts)) for (const [category, value] of Object.entries(snapshot.usage.totals)) {
      if (value !== null) usageTotals[category] = (usageTotals[category] ?? 0) + value;
      else if (!(category in usageTotals)) usageTotals[category] = null;
    }
    return Object.freeze({ contractVersion: accountingQueryContractVersion, accounts: Object.freeze(accounts), usageTotals: Object.freeze(usageTotals) });
  }

  page(input = {}) {
    const filters = this.#filters(input); const scope = this.#storeFilters(filters);
    const rows = (scope === null ? [] : this.store.listActiveUsageObservations(scope))
      .map(row => Object.freeze({ id: row.id, active: true, corrects: row.correction_of_id, account: this.#account(row.account_id), sessionId: row.conversation_id,
        requestId: row.request_id, attemptId: row.attempt_id, model: row.model_id, category: row.category, value: row.token_count, unit: 'tokens',
        source: row.source, quality: row.quality, freshness: row.freshness_state, observedAt: row.observed_at }));
    return this.#page('usage', rows, filters, input);
  }

  analytics(input = {}) {
    const filters = this.#filters(input); const requested = (input.groupBy || 'model').split(',').filter(Boolean);
    const allowed = new Set(['account', 'model', 'session']);
    if (!requested.length || requested.some(value => !allowed.has(value))) throw new AccountingQueryError('accounting-query-group-invalid', 'groupBy accepts account, model, and session');
    const scope = this.#storeFilters(filters);
    const buckets = scope === null ? [] : this.store.usageAnalyticsBuckets(scope);
    // worstQuality/worstFreshness read only the set of values present, so one entry
    // per bucket answers exactly what one entry per observation answered.
    const groups = new Map(); let observationCount = 0;
    for (const bucket of buckets) {
      observationCount += bucket.observation_count;
      const dimensions = Object.fromEntries(requested.map(dimension => [dimension, dimension === 'account' ? this.#account(bucket.account_id) : dimension === 'model' ? bucket.model_id : bucket.conversation_id]));
      const key = JSON.stringify(dimensions);
      if (!groups.has(key)) groups.set(key, { dimensions, categories: new Map() });
      const categories = groups.get(key).categories;
      if (!categories.has(bucket.category)) categories.set(bucket.category, { knownCount: 0, unknownCount: 0, total: 0, marks: [] });
      const category = categories.get(bucket.category);
      category.knownCount += bucket.known_count;
      category.unknownCount += bucket.observation_count - bucket.known_count;
      category.total += bucket.token_total ?? 0;
      category.marks.push(bucket);
    }
    const series = [...groups.values()].sort((a, b) => JSON.stringify(a.dimensions).localeCompare(JSON.stringify(b.dimensions))).map(group => {
      const values = {};
      for (const category of [...group.categories.keys()].sort()) {
        const totals = group.categories.get(category);
        values[category] = Object.freeze({ value: totals.knownCount ? totals.total : null, unit: 'tokens',
          knownCount: totals.knownCount, unknownCount: totals.unknownCount, quality: worstQuality(totals.marks), freshness: worstFreshness(totals.marks) });
      }
      return Object.freeze({ dimensions: Object.freeze(group.dimensions), values: Object.freeze(values) });
    });
    return Object.freeze({ contractVersion: accountingQueryContractVersion, groupBy: Object.freeze(requested), series: Object.freeze(series),
      observationCount, quality: worstQuality(buckets), freshness: worstFreshness(buckets) });
  }

  quotaHistory(input = {}) {
    const filters = this.#filters(input); const scope = this.#storeFilters(filters);
    // One read, not three: the quality and freshness summaries below used to
    // re-scan and re-filter the whole table for each of them.
    const matched = scope === null ? [] : this.store.listActiveQuotaObservations(scope);
    const rows = matched
      .map(row => Object.freeze({ id: row.id, active: true, corrects: row.correction_of_id, account: this.#account(row.account_id), sessionId: row.conversation_id,
        model: row.model_id, scope: row.scope, metric: row.metric, value: row.numeric_value, unit: row.unit, source: row.source,
        quality: row.quality, freshness: row.freshness_state, capacityClass: row.capacity_class, observedAt: row.observed_at,
        freshUntil: row.fresh_until, resetAt: row.reset_at,
        provider: row.provider, periodKind: row.period_kind, periodStart: row.period_start, label: row.label, sourceFetchId: row.source_fetch_id }));
    const result = this.#page('quota', rows, filters, input);
    return Object.freeze({ ...result, quality: worstQuality(matched), freshness: worstFreshness(matched) });
  }

  // M07-T03: provider quota windows, collection status and subscription-credit
  // projection for management consumers (M10). Domain formulas stay in the
  // reconciler; this service only resolves the pseudonymous account handle.
  #reconciler() {
    this.reconcilerInstance ??= new AccountingReconciler({ store: this.store, now: this.now });
    return this.reconcilerInstance;
  }

  #accountIdForHandle(handle) {
    if (typeof handle !== 'string' || !/^acct-[0-9a-f]{16}$/.test(handle)) throw new AccountingQueryError('accounting-query-account-invalid', 'account filter must be an opaque account handle');
    let afterId = '';
    for (;;) {
      const page = this.store.listAccounts({ afterId, limit: 100 });
      const match = page.find(account => this.#account(account.id) === handle);
      if (match) return match.id;
      if (page.length < 100) break;
      afterId = page.at(-1).id;
    }
    throw new AccountingQueryError('accounting-query-account-unknown', 'account handle does not resolve to a stored account');
  }

  quotaWindows({ account, provider = 'grok-cli-oauth', at = this.now().toISOString() } = {}) {
    const accountId = this.#accountIdForHandle(account);
    const { accountId: rawId, ...windows } = this.#reconciler().quotaWindows({ accountId, provider, at });
    return Object.freeze({ ...windows, account });
  }

  quotaCollectionStatus({ account, provider = 'grok-cli-oauth' } = {}) {
    const accountId = this.#accountIdForHandle(account);
    const { accountId: rawId, ...status } = this.#reconciler().quotaCollectionStatus({ accountId, provider });
    return Object.freeze({ ...status, account });
  }

  quotaAggregates({ account, provider = 'grok-cli-oauth', at = this.now().toISOString() } = {}) {
    const accountId = this.#accountIdForHandle(account);
    const { accountId: rawId, ...aggregates } = this.#reconciler().quotaAggregates({ accountId, provider, at });
    return Object.freeze({ ...aggregates, account });
  }

  quotaProjection({ account, provider = 'grok-cli-oauth', metric = 'subscription-credit.monthly.used-percent', at = this.now().toISOString() } = {}) {
    const accountId = this.#accountIdForHandle(account);
    const { accountId: rawId, ...projection } = this.#reconciler().projectSubscriptionCredit({ accountId, provider, metric, at });
    return Object.freeze({ ...projection, account });
  }
}
