import crypto from 'node:crypto';

const QUALITIES = new Set(['authoritative', 'derived', 'estimated', 'unknown']);
const FRESHNESS = new Set(['fresh', 'stale', 'unknown']);
const TOKEN_CATEGORIES = Object.freeze(['input', 'output', 'reasoning', 'cached', 'total']);
const CAPACITY_CLASSES = new Set([
  'available', 'quota-exhausted', 'rate-limit-or-exhaustion', 'concurrency-limited',
  'authorization-invalid', 'plan-restricted', 'upstream-overload', 'unknown',
]);

export class AccountingError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'AccountingError';
    this.code = code;
    this.details = Object.freeze({ ...details });
    this.transactionSafe = true;
  }
}

function oneOf(value, accepted, field) {
  if (!accepted.has(value)) throw new AccountingError(`${field}-invalid`, `${field} is invalid`, { field });
}

function finiteNonnegative(value, field, { integer = false } = {}) {
  if (value === null) return;
  if (!Number.isFinite(value) || value < 0 || (integer && !Number.isSafeInteger(value))) {
    throw new AccountingError(`${field}-invalid`, `${field} must be a non-negative ${integer ? 'integer' : 'number'}`, { field });
  }
}

function qualityValue(value, quality, field) {
  oneOf(quality, QUALITIES, 'quality');
  if (quality === 'unknown' && value !== null) throw new AccountingError('unknown-value-conflict', `${field} must be null when quality is unknown`);
}

export function classifyCapacitySignal({ discriminator = null, httpStatus = null, authoritativeRemaining = null } = {}) {
  const normalized = typeof discriminator === 'string' ? discriminator.trim().toLowerCase().replaceAll('_', '-') : null;
  const exact = new Map([
    ['quota-exhausted', 'quota-exhausted'], ['quota-exceeded', 'quota-exhausted'],
    ['concurrency-limit', 'concurrency-limited'], ['too-many-concurrent-requests', 'concurrency-limited'],
    ['authorization-invalid', 'authorization-invalid'], ['unauthorized', 'authorization-invalid'], ['token-expired', 'authorization-invalid'],
    ['plan-restricted', 'plan-restricted'], ['feature-not-in-plan', 'plan-restricted'],
    ['upstream-overload', 'upstream-overload'], ['service-overloaded', 'upstream-overload'],
    ['available', 'available'], ['recovered', 'available'],
  ]);
  if (normalized && exact.has(normalized)) return Object.freeze({ capacityClass: exact.get(normalized), basis: 'accepted-discriminator' });
  if (authoritativeRemaining === 0) return Object.freeze({ capacityClass: 'quota-exhausted', basis: 'authoritative-remaining-zero' });
  if (Number.isFinite(authoritativeRemaining) && authoritativeRemaining > 0) return Object.freeze({ capacityClass: 'available', basis: 'authoritative-remaining-positive' });
  if (httpStatus === 429) return Object.freeze({ capacityClass: 'rate-limit-or-exhaustion', basis: 'ambiguous-http-429' });
  if (httpStatus === 401) return Object.freeze({ capacityClass: 'authorization-invalid', basis: 'http-401' });
  if (httpStatus === 503) return Object.freeze({ capacityClass: 'upstream-overload', basis: 'http-503' });
  return Object.freeze({ capacityClass: 'unknown', basis: 'insufficient-evidence' });
}

export class AccountingLedger {
  constructor({ store, idFactory = () => crypto.randomUUID(), now = () => new Date() }) {
    if (!store) throw new AccountingError('store-required', 'an accounting store is required');
    this.store = store;
    this.idFactory = idFactory;
    this.now = now;
  }

  ingestQuota(observation) {
    const {
      sourceObservationId, accountId, conversationId = null, modelId = null, scope = 'account', metric,
      value = null, unit, source, quality, freshness = 'unknown', freshUntil = null, resetAt = null,
      correctionOfId = null, observedAt = this.now().toISOString(),
      provider = null, periodKind = null, periodStart = null, label = null, sourceFetchId = null,
    } = observation;
    qualityValue(value, quality, 'quota value');
    oneOf(freshness, FRESHNESS, 'freshness');
    finiteNonnegative(value, 'quota-value');
    if (typeof metric !== 'string' || !metric.trim()) throw new AccountingError('metric-invalid', 'quota metric is required');
    if (typeof unit !== 'string' || !unit.trim()) throw new AccountingError('unit-invalid', 'quota unit is required');
    const classified = observation.capacityClass
      ? { capacityClass: observation.capacityClass, basis: 'supplied-normalized-class' }
      : classifyCapacitySignal({ discriminator: observation.discriminator, httpStatus: observation.httpStatus, authoritativeRemaining: quality === 'authoritative' && /remaining$/i.test(metric) ? value : null });
    oneOf(classified.capacityClass, CAPACITY_CLASSES, 'capacity-class');
    const result = this.store.recordQuotaObservation({
      id: this.idFactory(), sourceObservationId, accountId, conversationId, modelId, scope, metric,
      numericValue: value, unit, source, quality, freshnessState: freshness, freshUntil, resetAt,
      capacityClass: classified.capacityClass, correctionOfId, observedAt,
      provider, periodKind, periodStart, label, sourceFetchId,
    });
    return Object.freeze({ ...result, capacityClass: classified.capacityClass, classificationBasis: classified.basis });
  }

  ingestUsage({ sourceObservationId, attemptId, modelId = null, tokens, source, quality = 'authoritative', freshness = 'fresh', correctionOf = {}, observedAt = this.now().toISOString() }) {
    if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) throw new AccountingError('tokens-invalid', 'tokens must be a category object');
    oneOf(quality, QUALITIES, 'quality');
    oneOf(freshness, FRESHNESS, 'freshness');
    const supplied = Object.keys(tokens);
    for (const category of supplied) if (!TOKEN_CATEGORIES.includes(category)) throw new AccountingError('token-category-invalid', 'token category is invalid', { category });
    const rows = [];
    this.store.transaction(store => {
      for (const category of TOKEN_CATEGORIES) {
        if (!Object.hasOwn(tokens, category)) continue;
        const entry = tokens[category];
        const detailed = entry !== null && typeof entry === 'object' && !Array.isArray(entry);
        const tokenCount = detailed ? entry.value : entry;
        const categoryQuality = detailed ? (entry.quality ?? quality) : quality;
        const categoryFreshness = detailed ? (entry.freshness ?? freshness) : freshness;
        const categoryCorrection = detailed ? (entry.correctionOfId ?? correctionOf[category] ?? null) : (correctionOf[category] ?? null);
        finiteNonnegative(tokenCount, `${category}-tokens`, { integer: true });
        qualityValue(tokenCount, categoryQuality, `${category} tokens`);
        oneOf(categoryFreshness, FRESHNESS, 'freshness');
        rows.push(store.recordUsageObservation({
          id: this.idFactory(), sourceObservationId, attemptId, modelId, category, tokenCount,
          source, quality: categoryQuality, freshnessState: categoryFreshness, correctionOfId: categoryCorrection, observedAt,
        }));
      }
    });
    const missingCategories = TOKEN_CATEGORIES.filter(category => !Object.hasOwn(tokens, category));
    return Object.freeze({ rows: Object.freeze(rows), suppliedCategories: Object.freeze(supplied), missingCategories: Object.freeze(missingCategories) });
  }
}

export const accountingVocabulary = Object.freeze({
  qualities: Object.freeze([...QUALITIES]), freshness: Object.freeze([...FRESHNESS]),
  tokenCategories: TOKEN_CATEGORIES, capacityClasses: Object.freeze([...CAPACITY_CLASSES]),
});
