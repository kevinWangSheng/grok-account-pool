import crypto from 'node:crypto';

// M07-T03: provider-scoped collection and normalization of the M07-E03/V03-accepted
// Grok CLI OAuth billing/rate-limit signals only. Unsupported or inconclusive fields
// stay absent or null with a reason; local token usage never substitutes for
// subscription credit, and no projection may mix the three domains
// (subscription-credit, upstream-rate-limit, local-token-usage).

export const grokQuotaContractVersion = 'grok-pool-grok-quota/v1';
export const GROK_CLI_OAUTH_PROVIDER = 'grok-cli-oauth';
export const PROVIDER_RAW_UNKNOWN_UNIT = 'provider-raw-unknown';

export const grokQuotaRoutes = Object.freeze({
  billingCredits: 'billing-credits',
  billing: 'billing',
  userSubscription: 'user-subscription',
});

export const grokQuotaMetrics = Object.freeze({
  monthlyLimit: 'subscription-credit.monthly.limit',
  monthlyUsed: 'subscription-credit.monthly.used',
  monthlyUsedPercent: 'subscription-credit.monthly.used-percent',
  onDemandCap: 'subscription-credit.on-demand.cap',
  onDemandUsed: 'subscription-credit.on-demand.used',
  prepaidBalance: 'subscription-credit.prepaid.balance',
  historyIncludedUsed: 'subscription-credit.history.included-used',
  historyOnDemandUsed: 'subscription-credit.history.on-demand-used',
  historyTotalUsed: 'subscription-credit.history.total-used',
  subscriptionTier: 'provider.subscription.tier',
  rateLimitRequestsLimit: 'upstream-rate-limit.requests.limit',
  rateLimitRequestsRemaining: 'upstream-rate-limit.requests.remaining',
  rateLimitTokensLimit: 'upstream-rate-limit.tokens.limit',
  rateLimitTokensRemaining: 'upstream-rate-limit.tokens.remaining',
});

const RATE_LIMIT_HEADER_MAP = Object.freeze({
  'x-ratelimit-limit-requests': Object.freeze({ metric: grokQuotaMetrics.rateLimitRequestsLimit, unit: 'requests' }),
  'x-ratelimit-remaining-requests': Object.freeze({ metric: grokQuotaMetrics.rateLimitRequestsRemaining, unit: 'requests' }),
  'x-ratelimit-limit-tokens': Object.freeze({ metric: grokQuotaMetrics.rateLimitTokensLimit, unit: 'tokens' }),
  'x-ratelimit-remaining-tokens': Object.freeze({ metric: grokQuotaMetrics.rateLimitTokensRemaining, unit: 'tokens' }),
});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function timestampOrNull(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null;
  return new Date(Date.parse(value)).toISOString();
}

// A numeric leaf is accepted only as a finite nonnegative number (E03/V03 shape).
// Missing, negative, non-finite or wrongly typed leaves are unavailable, never zero.
function numericLeaf(container, path) {
  if (!isPlainObject(container) || !Number.isFinite(container.val) || typeof container.val !== 'number') {
    return { value: null, unavailable: { field: path, reason: 'missing-or-not-finite' } };
  }
  if (container.val < 0) return { value: null, unavailable: { field: path, reason: 'negative' } };
  return { value: container.val, unavailable: null };
}

function windowFrom({ start, end, type }, prefix, unavailable) {
  const periodStart = timestampOrNull(start);
  const periodEnd = timestampOrNull(end);
  if (start === undefined && end === undefined) return { window: null, rejected: null };
  if (!periodStart || !periodEnd) {
    unavailable.push({ field: prefix, reason: 'period-timestamp-invalid' });
    return { window: null, rejected: 'period-timestamp-invalid' };
  }
  if (Date.parse(periodStart) >= Date.parse(periodEnd)) {
    unavailable.push({ field: prefix, reason: 'period-reversed' });
    return { window: null, rejected: 'period-reversed' };
  }
  const periodKind = typeof type === 'string' && type.trim() ? type.trim().toLowerCase() : null;
  return { window: Object.freeze({ periodStart, resetAt: periodEnd, periodKind }), rejected: null };
}

// GET /billing accepted leaves (V03): period boundaries, monthly limit/used,
// on-demand cap, history cycles with included/on-demand/total used. Units remain
// provider-raw unknown; history cycle ends are not inferred.
export function normalizeGrokBilling(body) {
  const unavailable = [];
  const metrics = [];
  const history = [];
  if (!isPlainObject(body) || !isPlainObject(body.config)) {
    return Object.freeze({ ok: false, reason: 'config-missing', window: null, metrics, history, unavailable });
  }
  const config = body.config;
  const { window, rejected } = windowFrom({ start: config.billingPeriodStart, end: config.billingPeriodEnd }, 'config.billingPeriod', unavailable);
  const leaves = [
    ['config.monthlyLimit', config.monthlyLimit, grokQuotaMetrics.monthlyLimit, true],
    ['config.used', config.used, grokQuotaMetrics.monthlyUsed, true],
    ['config.onDemandCap', config.onDemandCap, grokQuotaMetrics.onDemandCap, false],
  ];
  let limit = null;
  let used = null;
  for (const [path, container, metric, windowed] of leaves) {
    const leaf = numericLeaf(container, path);
    if (leaf.unavailable) { unavailable.push(leaf.unavailable); continue; }
    if (metric === grokQuotaMetrics.monthlyLimit) limit = leaf.value;
    if (metric === grokQuotaMetrics.monthlyUsed) used = leaf.value;
    if (windowed && rejected) {
      unavailable.push({ field: path, reason: rejected });
      continue;
    }
    metrics.push(Object.freeze({
      metric, value: leaf.value, unit: PROVIDER_RAW_UNKNOWN_UNIT, quality: 'authoritative',
      window: windowed ? window : null,
    }));
  }
  // Same-unit derived percent; over-100 derivation stays unavailable per the accepted
  // 0..100 percent semantics, because the leaf units are provider-raw unknown.
  if (limit !== null && used !== null) {
    if (limit <= 0) unavailable.push({ field: 'derived.used-percent', reason: 'limit-zero' });
    else if (rejected) unavailable.push({ field: 'derived.used-percent', reason: rejected });
    else {
      const percent = used / limit * 100;
      if (percent > 100) unavailable.push({ field: 'derived.used-percent', reason: 'derived-percent-over-100' });
      else metrics.push(Object.freeze({ metric: grokQuotaMetrics.monthlyUsedPercent, value: percent, unit: 'percent', quality: 'derived', window }));
    }
  } else {
    unavailable.push({ field: 'derived.used-percent', reason: 'limit-or-used-unknown' });
  }
  if (config.history !== undefined) {
    if (!Array.isArray(config.history)) unavailable.push({ field: 'config.history', reason: 'not-an-array' });
    else {
      for (const [index, entry] of config.history.entries()) {
        const cyclePath = `config.history[${index}]`;
        const cycle = isPlainObject(entry) && isPlainObject(entry.billingCycle) ? entry.billingCycle : null;
        const validCycle = cycle && Number.isSafeInteger(cycle.year) && cycle.year >= 1970 && cycle.year <= 2100
          && Number.isSafeInteger(cycle.month) && cycle.month >= 1 && cycle.month <= 12;
        if (!validCycle) { unavailable.push({ field: `${cyclePath}.billingCycle`, reason: 'cycle-invalid' }); continue; }
        const cycleStart = new Date(Date.UTC(cycle.year, cycle.month - 1, 1)).toISOString();
        const cycleWindow = Object.freeze({ periodStart: cycleStart, resetAt: null, periodKind: 'billing-cycle' });
        const cycleLabel = `${cycle.year}-${String(cycle.month).padStart(2, '0')}`;
        for (const [key, metric] of [['includedUsed', grokQuotaMetrics.historyIncludedUsed], ['onDemandUsed', grokQuotaMetrics.historyOnDemandUsed], ['totalUsed', grokQuotaMetrics.historyTotalUsed]]) {
          const leaf = numericLeaf(entry[key], `${cyclePath}.${key}`);
          if (leaf.unavailable) { unavailable.push(leaf.unavailable); continue; }
          history.push(Object.freeze({ metric, value: leaf.value, unit: PROVIDER_RAW_UNKNOWN_UNIT, quality: 'authoritative', window: cycleWindow, label: cycleLabel }));
        }
      }
    }
  }
  return Object.freeze({ ok: true, reason: null, window, metrics: Object.freeze(metrics), history: Object.freeze(history), unavailable: Object.freeze(unavailable) });
}

// GET /billing?format=credits accepted leaves (V03): current period boundaries and
// type, on-demand cap/used, prepaid balance. isUnifiedBillingUser/topUpMethod were
// observed but are not in the accepted decision set and are never persisted.
export function normalizeGrokBillingCredits(body) {
  const unavailable = [];
  const metrics = [];
  if (!isPlainObject(body) || !isPlainObject(body.config)) {
    return Object.freeze({ ok: false, reason: 'config-missing', window: null, metrics, unavailable });
  }
  const config = body.config;
  const currentPeriod = isPlainObject(config.currentPeriod) ? config.currentPeriod : {};
  let { window, rejected } = windowFrom({ start: currentPeriod.start, end: currentPeriod.end, type: currentPeriod.type }, 'config.currentPeriod', unavailable);
  if (!window && !rejected) {
    ({ window, rejected } = windowFrom({ start: config.billingPeriodStart, end: config.billingPeriodEnd }, 'config.billingPeriod', unavailable));
  }
  for (const [path, container, metric] of [
    ['config.onDemandCap', config.onDemandCap, grokQuotaMetrics.onDemandCap],
    ['config.onDemandUsed', config.onDemandUsed, grokQuotaMetrics.onDemandUsed],
    ['config.prepaidBalance', config.prepaidBalance, grokQuotaMetrics.prepaidBalance],
  ]) {
    const leaf = numericLeaf(container, path);
    if (leaf.unavailable) { unavailable.push(leaf.unavailable); continue; }
    metrics.push(Object.freeze({ metric, value: leaf.value, unit: PROVIDER_RAW_UNKNOWN_UNIT, quality: 'authoritative', window: null }));
  }
  return Object.freeze({ ok: true, reason: null, window, metrics: Object.freeze(metrics), unavailable: Object.freeze(unavailable) });
}

// GET /user?include=subscription: only subscriptionTier is accepted (provider-scoped
// label, never capacity). Every other field — including email, userId, names, team
// and organization identity — is never extracted, persisted or logged.
export function normalizeGrokUserSubscription(body) {
  if (!isPlainObject(body)) return Object.freeze({ ok: false, reason: 'body-not-an-object', tier: null, unavailable: Object.freeze([{ field: '$', reason: 'body-not-an-object' }]) });
  const unavailable = [];
  const tier = typeof body.subscriptionTier === 'string' && body.subscriptionTier.trim() ? body.subscriptionTier.trim() : null;
  if (tier === null) {
    if (Object.hasOwn(body, 'subscriptionTier')) unavailable.push({ field: 'subscriptionTier', reason: 'empty-or-not-a-string' });
    else unavailable.push({ field: 'subscriptionTier', reason: 'missing' });
  }
  return Object.freeze({ ok: true, reason: null, tier, unavailable: Object.freeze(unavailable) });
}

// Allowlisted response-scoped rate-limit headers (V03): integer shapes only; no
// reset time, window duration or provider-wide stability is inferred.
export function normalizeGrokRateLimitHeaders(headers) {
  const entries = headers instanceof Headers ? [...headers.entries()] : Object.entries(headers ?? {});
  const lowered = new Map(entries.map(([name, value]) => [String(name).toLowerCase(), String(value)]));
  const metrics = [];
  const unavailable = [];
  for (const [name, target] of Object.entries(RATE_LIMIT_HEADER_MAP)) {
    if (!lowered.has(name)) continue;
    const raw = lowered.get(name);
    if (!/^\d+$/.test(raw)) { unavailable.push({ field: name, reason: 'header-shape-invalid' }); continue; }
    const value = Number(raw);
    if (!Number.isSafeInteger(value)) { unavailable.push({ field: name, reason: 'header-not-safe-integer' }); continue; }
    metrics.push(Object.freeze({ metric: target.metric, value, unit: target.unit }));
  }
  return Object.freeze({ metrics: Object.freeze(metrics), unavailable: Object.freeze(unavailable) });
}

function classifyRouteAttempt(result) {
  if (result.outcome !== 'http') {
    if (result.outcome === 'credential-expired') return Object.freeze({ outcome: 'authorization', httpStatus: null, retryable: false, refreshable: true });
    return Object.freeze({ outcome: result.outcome === 'timeout' ? 'timeout' : 'network-error', httpStatus: null, retryable: false, refreshable: false });
  }
  const status = result.status;
  if (status === 200) return Object.freeze({ outcome: 'ok', httpStatus: status, retryable: false, refreshable: false });
  if (status === 204) return Object.freeze({ outcome: 'empty', httpStatus: status, retryable: false, refreshable: false });
  if (status === 401) return Object.freeze({ outcome: 'authorization', httpStatus: status, retryable: false, refreshable: true });
  if (status === 403 || status === 404) return Object.freeze({ outcome: 'unsupported', httpStatus: status, retryable: false, refreshable: false });
  if (status === 429) return Object.freeze({ outcome: 'rate-limit-or-exhaustion', httpStatus: status, retryable: false, refreshable: false });
  if ([502, 503, 504].includes(status)) return Object.freeze({ outcome: 'upstream-server', httpStatus: status, retryable: true, refreshable: false });
  if (status >= 500) return Object.freeze({ outcome: 'upstream-server', httpStatus: status, retryable: false, refreshable: false });
  return Object.freeze({ outcome: 'client-error', httpStatus: status, retryable: false, refreshable: false });
}

function minTimestamp(left, right) {
  if (left === null) return right;
  if (right === null) return left;
  return Date.parse(left) <= Date.parse(right) ? left : right;
}

export class GrokQuotaCollector {
  constructor({
    store, ledger, probe, credentialRefresher = null,
    now = () => new Date(), idFactory = () => crypto.randomUUID(),
    provider = GROK_CLI_OAUTH_PROVIDER, billingFreshnessMs = 900_000,
  }) {
    if (!store || !ledger || typeof probe !== 'function') throw new TypeError('grok quota collector requires a store, ledger and probe');
    this.store = store;
    this.ledger = ledger;
    this.probe = probe;
    this.credentialRefresher = credentialRefresher;
    this.now = now;
    this.idFactory = idFactory;
    this.provider = provider;
    this.billingFreshnessMs = billingFreshnessMs;
    this.inFlight = new Map();
  }

  #recordRun({ runId, accountId, trigger, route, attempt, outcome, httpStatus = null, reason = null, unavailableFields = [], observedAt }) {
    this.store.recordQuotaCollectionRun({
      id: this.idFactory(), runId, accountId, provider: this.provider, collectionTrigger: trigger,
      route, attempt, outcome, httpStatus, reason, unavailableFields, observedAt,
    });
  }

  #ingestMetric({ runId, route, accountId, entry, observedAt }) {
    const window = entry.window ?? null;
    const freshUntil = minTimestamp(window?.resetAt ?? null, new Date(Date.parse(observedAt) + this.billingFreshnessMs).toISOString());
    return this.ledger.ingestQuota({
      sourceObservationId: `grok-quota:${runId}:${route}:${entry.metric}${entry.label ? `:${entry.label}` : ''}`,
      accountId,
      scope: 'account',
      metric: entry.metric,
      value: entry.value ?? null,
      unit: entry.unit,
      label: entry.label ?? null,
      source: `grok-cli-oauth.${route}`,
      quality: entry.quality,
      freshness: 'fresh',
      freshUntil,
      resetAt: window?.resetAt ?? null,
      capacityClass: 'unknown',
      observedAt,
      provider: this.provider,
      periodKind: window?.periodKind ?? null,
      periodStart: window?.periodStart ?? null,
      sourceFetchId: runId,
    });
  }

  #ingestRoute({ runId, route, accountId, normalized, observedAt }) {
    const ingested = [];
    this.store.transaction(() => {
      for (const entry of normalized.metrics ?? []) ingested.push(this.#ingestMetric({ runId, route, accountId, entry, observedAt }));
      for (const entry of normalized.history ?? []) ingested.push(this.#ingestMetric({ runId, route, accountId, entry, observedAt }));
      if (normalized.tier) {
        ingested.push(this.ledger.ingestQuota({
          sourceObservationId: `grok-quota:${runId}:${route}:${grokQuotaMetrics.subscriptionTier}`,
          accountId, scope: 'account', metric: grokQuotaMetrics.subscriptionTier,
          value: null, unit: 'label', label: normalized.tier,
          source: `grok-cli-oauth.${route}`, quality: 'authoritative', freshness: 'fresh',
          freshUntil: new Date(Date.parse(observedAt) + this.billingFreshnessMs).toISOString(),
          resetAt: null, capacityClass: 'unknown', observedAt,
          provider: this.provider, sourceFetchId: runId,
        }));
      }
    });
    return ingested;
  }

  async collectAccount(accountId, { trigger = 'periodic' } = {}) {
    const key = String(accountId).toLowerCase();
    if (this.inFlight.has(key)) return this.inFlight.get(key);
    const promise = this.#collect(accountId, trigger).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, promise);
    return promise;
  }

  async #collect(accountId, trigger) {
    const runId = this.idFactory();
    const routes = {};
    let refreshed = false;
    for (const route of [grokQuotaRoutes.billingCredits, grokQuotaRoutes.billing, grokQuotaRoutes.userSubscription]) {
      let attempt = 0;
      let final = null;
      while (attempt < 2) {
        attempt += 1;
        const observedAt = this.now().toISOString();
        let result;
        try {
          result = await this.probe({ accountId, route, runId, attempt });
        } catch {
          result = { outcome: 'network-error' };
        }
        const classification = classifyRouteAttempt(result);
        if (classification.refreshable && !refreshed && this.credentialRefresher) {
          refreshed = true;
          try { await this.credentialRefresher(accountId); } catch {
            this.#recordRun({ runId, accountId, trigger, route, attempt, outcome: 'authorization', httpStatus: classification.httpStatus, reason: 'credential-refresh-failed', observedAt });
            final = { outcome: 'authorization', httpStatus: classification.httpStatus, reason: 'credential-refresh-failed', attempts: attempt };
            break;
          }
          this.#recordRun({ runId, accountId, trigger, route, attempt, outcome: 'authorization', httpStatus: classification.httpStatus, reason: 'refreshed-and-retried', observedAt });
          continue;
        }
        if (classification.retryable && attempt === 1) {
          this.#recordRun({ runId, accountId, trigger, route, attempt, outcome: 'upstream-server', httpStatus: classification.httpStatus, reason: 'retried-once', observedAt });
          continue;
        }
        if (classification.outcome !== 'ok') {
          this.#recordRun({ runId, accountId, trigger, route, attempt, outcome: classification.outcome, httpStatus: classification.httpStatus, observedAt });
          final = { outcome: classification.outcome, httpStatus: classification.httpStatus, attempts: attempt };
          break;
        }
        let parsed;
        try { parsed = JSON.parse(result.body ?? ''); } catch { parsed = null; }
        if (parsed === null) {
          this.#recordRun({ runId, accountId, trigger, route, attempt, outcome: 'malformed', httpStatus: 200, reason: 'body-json-parse', observedAt });
          final = { outcome: 'malformed', reason: 'body-json-parse', attempts: attempt };
          break;
        }
        const normalized = route === grokQuotaRoutes.billingCredits ? normalizeGrokBillingCredits(parsed)
          : route === grokQuotaRoutes.billing ? normalizeGrokBilling(parsed)
            : normalizeGrokUserSubscription(parsed);
        if (!normalized.ok) {
          this.#recordRun({ runId, accountId, trigger, route, attempt, outcome: 'malformed', httpStatus: 200, reason: normalized.reason, observedAt });
          final = { outcome: 'malformed', reason: normalized.reason, attempts: attempt };
          break;
        }
        const ingested = this.#ingestRoute({ runId, route, accountId, normalized, observedAt });
        this.#recordRun({
          runId, accountId, trigger, route, attempt, outcome: 'ok', httpStatus: 200,
          reason: normalized.unavailable.length ? 'partial-fields' : null,
          unavailableFields: normalized.unavailable, observedAt,
        });
        final = { outcome: 'ok', ingested: ingested.length, unavailableFields: normalized.unavailable, attempts: attempt };
        break;
      }
      routes[route] = Object.freeze(final ?? { outcome: 'malformed', reason: 'attempt-budget-exhausted', attempts: attempt });
    }
    return Object.freeze({ contractVersion: grokQuotaContractVersion, runId, accountId, provider: this.provider, trigger, routes: Object.freeze(routes) });
  }

  // Post-response header ingestion: response-scoped rate-limit limit/remaining only.
  // Headers are authoritative only at observation time (fresh_until = observedAt); a
  // zero remaining is ambiguous rate-limit-or-exhaustion, never quota exhaustion, and
  // no reset/window is inferred. This path never touches scheduler state.
  ingestResponseHeaders({ accountId, headers, correlationId, observedAt = this.now().toISOString() }) {
    if (typeof correlationId !== 'string' || !correlationId.trim() || correlationId.length > 200) {
      throw new TypeError('header ingestion requires a bounded correlation id');
    }
    const normalized = normalizeGrokRateLimitHeaders(headers);
    const ingested = [];
    for (const entry of normalized.metrics) {
      const isRemaining = entry.metric.endsWith('.remaining');
      const capacityClass = !isRemaining ? 'unknown' : entry.value > 0 ? 'available' : 'rate-limit-or-exhaustion';
      ingested.push(this.ledger.ingestQuota({
        sourceObservationId: `grok-quota:headers:${correlationId}:${entry.metric}`,
        accountId, scope: 'request', metric: entry.metric, value: entry.value, unit: entry.unit,
        source: 'grok-cli-oauth.response-headers', quality: 'authoritative', freshness: 'fresh',
        freshUntil: observedAt, resetAt: null, capacityClass, observedAt,
        provider: this.provider, sourceFetchId: `headers:${correlationId}`,
      }));
    }
    return Object.freeze({ ingested: Object.freeze(ingested), unavailable: normalized.unavailable });
  }
}
