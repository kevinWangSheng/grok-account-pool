import crypto from 'node:crypto';

export const schedulerPolicyContractVersion = 'grok-pool-scheduler-policy/v1';
const DEFAULT_EXCLUDED_CAPACITY = Object.freeze(['quota-exhausted', 'rate-limit-or-exhaustion', 'concurrency-limited', 'authorization-invalid', 'plan-restricted', 'upstream-overload']);
const DEFAULT_CAPACITY_MULTIPLIER = Object.freeze({ authoritative: 1, derived: 0.8, estimated: 0.6, unknown: 0.25 });
const KNOWN_CAPACITY_CLASSES = new Set([...DEFAULT_EXCLUDED_CAPACITY, 'available', 'unknown']);

export class SchedulerPolicyError extends Error { constructor(code, message) { super(message); this.name = 'SchedulerPolicyError'; this.code = code; } }
const immutable = value => Array.isArray(value) ? Object.freeze(value.map(immutable)) : value && typeof value === 'object' ? Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, immutable(item)]))) : value;
const tie = (seed, id) => crypto.createHash('sha256').update(`${seed}\0${id}`).digest('hex');

function evaluate(input, request, { excludedCapacity, capacityMultiplier }) {
  const account = input.account; const reasons = [];
  if (request.manualAccountId && account.id !== request.manualAccountId) reasons.push('manual-account-mismatch');
  if (account.administrative_state !== 'enabled') reasons.push(`administrative-${account.administrative_state}`);
  if (account.authorization_state !== 'authorized') reasons.push(`authorization-${account.authorization_state}`);
  if (!['healthy', 'degraded'].includes(account.health_state)) reasons.push(`health-${account.health_state}`);
  const missingCapabilities = (request.requiredCapabilities ?? []).filter(capability => !(input.capabilities ?? []).includes(capability));
  if (missingCapabilities.length) reasons.push('capability-missing');
  if (request.recovery === true && input.recoveryEligible !== true) reasons.push('recovery-ineligible');
  const capacity = input.capacity ?? { capacityClass: 'unknown', quality: 'unknown', freshness: 'unknown' };
  if (excludedCapacity.has(capacity.capacityClass)) reasons.push(`capacity-${capacity.capacityClass}`);
  const active = input.active ?? 0; const limit = input.limit ?? Number.POSITIVE_INFINITY;
  if (!Number.isSafeInteger(active) || active < 0 || !(limit === Number.POSITIVE_INFINITY || Number.isSafeInteger(limit) && limit > 0)) throw new SchedulerPolicyError('load-invalid', 'scheduler load is invalid');
  if (active >= limit && request.allowQueue !== true) reasons.push('account-concurrency-full');
  const capacityBasis = capacity.freshness === 'fresh' && capacity.capacityClass === 'available' ? (capacity.quality ?? 'unknown') : 'unknown';
  const capacityMultiplierValue = capacityMultiplier[capacityBasis] ?? capacityMultiplier.unknown;
  const loadMultiplier = limit === Number.POSITIVE_INFINITY ? 1 : Math.max(0.1, (limit - active) / limit);
  const effectiveWeight = account.weight * capacityMultiplierValue * loadMultiplier;
  return Object.freeze({ accountId: account.id, included: reasons.length === 0, reasons: Object.freeze(reasons.length ? reasons : [active >= limit ? 'eligible-queue' : 'eligible']), priority: account.priority, configuredWeight: account.weight, effectiveWeight, capacityClass: capacity.capacityClass, capacityQuality: capacity.quality, capacityFreshness: capacity.freshness, capacityTreatment: capacityBasis === 'unknown' ? 'conservative-unknown' : `available-${capacityBasis}`, active, limit: Number.isFinite(limit) ? limit : null, recoveryEligible: input.recoveryEligible ?? null, missingCapabilities: Object.freeze(missingCapabilities) });
}

export class SchedulerPolicy {
  constructor({ version = schedulerPolicyContractVersion, seed = 'default', capacityMultipliers = DEFAULT_CAPACITY_MULTIPLIER, excludedCapacityClasses = DEFAULT_EXCLUDED_CAPACITY } = {}) {
    if (typeof version !== 'string' || !version || typeof seed !== 'string') throw new SchedulerPolicyError('policy-config-invalid', 'scheduler policy configuration is invalid');
    if (!capacityMultipliers || typeof capacityMultipliers !== 'object' || !Object.keys(DEFAULT_CAPACITY_MULTIPLIER).every(name => typeof capacityMultipliers[name] === 'number' && Number.isFinite(capacityMultipliers[name]) && capacityMultipliers[name] > 0 && capacityMultipliers[name] <= 1)) throw new SchedulerPolicyError('policy-config-invalid', 'scheduler capacity multipliers are invalid');
    if (!Array.isArray(excludedCapacityClasses) || excludedCapacityClasses.some(name => !KNOWN_CAPACITY_CLASSES.has(name))) throw new SchedulerPolicyError('policy-config-invalid', 'scheduler excluded capacity classes are invalid');
    this.version = version; this.seed = seed; this.capacityMultipliers = Object.freeze({ ...capacityMultipliers }); this.excludedCapacity = new Set(excludedCapacityClasses); this.service = new Map(); this.ties = new Map();
  }

  candidates(inputs, request = {}) {
    if (!Array.isArray(inputs)) throw new SchedulerPolicyError('accounts-invalid', 'scheduler accounts are invalid');
    const seen = new Set(); const evaluations = [];
    for (const input of inputs) {
      const account = input?.account;
      if (!account || typeof account.id !== 'string' || seen.has(account.id) || !Number.isSafeInteger(account.priority) || typeof account.weight !== 'number' || !Number.isFinite(account.weight) || account.weight <= 0) throw new SchedulerPolicyError('account-input-invalid', 'scheduler account input is invalid');
      seen.add(account.id); evaluations.push(evaluate(input, request, { excludedCapacity: this.excludedCapacity, capacityMultiplier: this.capacityMultipliers }));
    }
    evaluations.sort((a, b) => a.accountId.localeCompare(b.accountId));
    return Object.freeze({ policyVersion: this.version, request: Object.freeze({ manualAccountId: request.manualAccountId ?? null, requiredCapabilities: Object.freeze([...(request.requiredCapabilities ?? [])].sort()), recovery: request.recovery === true, allowQueue: request.allowQueue === true }), candidates: Object.freeze(evaluations.filter(item => item.included)), exclusions: Object.freeze(evaluations.filter(item => !item.included)), evaluatedCount: evaluations.length });
  }

  select(inputs, request = {}) {
    const evaluated = this.candidates(inputs, request); if (!evaluated.candidates.length) return Object.freeze({ ...evaluated, selectedAccountId: null, reasonCode: 'no-eligible-account' });
    const priority = Math.max(...evaluated.candidates.map(candidate => candidate.priority)); const tier = evaluated.candidates.filter(candidate => candidate.priority === priority);
    const tieValue = id => { if (!this.ties.has(id)) this.ties.set(id, tie(this.seed, id)); return this.ties.get(id); };
    let selected = tier[0];
    for (const candidate of tier.slice(1)) {
      const candidateVirtual = (this.service.get(candidate.accountId) ?? 0) / candidate.effectiveWeight; const selectedVirtual = (this.service.get(selected.accountId) ?? 0) / selected.effectiveWeight;
      if (candidateVirtual < selectedVirtual || candidateVirtual === selectedVirtual && tieValue(candidate.accountId) < tieValue(selected.accountId)) selected = candidate;
    }
    this.service.set(selected.accountId, (this.service.get(selected.accountId) ?? 0) + 1);
    return Object.freeze({ ...evaluated, selectedAccountId: selected.accountId, reasonCode: request.manualAccountId ? 'manual-eligible' : 'priority-weight-capacity-load', selectedPriority: priority, selectedEffectiveWeight: selected.effectiveWeight, serviceCount: this.service.get(selected.accountId) });
  }

  snapshot() { return immutable([...this.service.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([accountId, serviceCount]) => ({ accountId, serviceCount }))); }
  restore(snapshot) { if (!Array.isArray(snapshot) || snapshot.some(item => typeof item.accountId !== 'string' || !Number.isSafeInteger(item.serviceCount) || item.serviceCount < 0)) throw new SchedulerPolicyError('policy-snapshot-invalid', 'scheduler policy snapshot is invalid'); this.service = new Map(snapshot.map(item => [item.accountId, item.serviceCount])); }
}
