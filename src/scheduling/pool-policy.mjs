import crypto from 'node:crypto';

// Versioned operator-configurable Pool policy. Defaults reproduce the accepted M04-V01
// scheduler behavior exactly (see docs/wiki/modules/M04-account-scheduling/POLICY_CONTRACT.md);
// every knob is validated against fixed bounds before it can be activated, and the
// accepted exclusion classes can only ever be widened (to also exclude unknown capacity),
// never narrowed.
export const poolPolicyContractVersion = 'grok-pool-policy/v1';

export const ACCEPTED_CAPACITY_MULTIPLIERS = Object.freeze({ authoritative: 1, derived: 0.8, estimated: 0.6, unknown: 0.25 });
export const ACCEPTED_EXCLUDED_CAPACITY_CLASSES = Object.freeze(['authorization-invalid', 'concurrency-limited', 'plan-restricted', 'quota-exhausted', 'rate-limit-or-exhaustion', 'upstream-overload']);
const KNOWN_CAPACITY_CLASSES = Object.freeze([...ACCEPTED_EXCLUDED_CAPACITY_CLASSES, 'available', 'unknown']);

export const poolPolicyBounds = Object.freeze({
  perAccountLimit: Object.freeze({ minimum: 1, maximum: 4096 }),
  globalLimit: Object.freeze({ minimum: 1, maximum: 65536 }),
  maxQueued: Object.freeze({ minimum: 1, maximum: 100000 }),
  queueTimeoutMs: Object.freeze({ minimum: 100, maximum: 3600000 }),
  circuitThreshold: Object.freeze({ minimum: 1, maximum: 100 }),
  baseCooldownMs: Object.freeze({ minimum: 1, maximum: 3600000 }),
  maxCooldownMs: Object.freeze({ minimum: 1, maximum: 86400000 }),
  priority: Object.freeze({ minimum: -1000, maximum: 1000 }),
  weight: Object.freeze({ exclusiveMinimum: 0, maximum: 1000 }),
  accountOverrides: Object.freeze({ maximum: 10000 }),
});

const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function defaultPoolPolicy() {
  return Object.freeze({
    contract: poolPolicyContractVersion,
    concurrency: Object.freeze({ perAccountLimit: 4, globalLimit: 32, maxQueued: 256, queueTimeoutMs: 30000 }),
    health: Object.freeze({ circuitThreshold: 3, baseCooldownMs: 1000, maxCooldownMs: 60000 }),
    capacity: Object.freeze({
      multipliers: ACCEPTED_CAPACITY_MULTIPLIERS,
      excludedClasses: ACCEPTED_EXCLUDED_CAPACITY_CLASSES,
      unknownTreatment: 'conservative-participation',
    }),
    affinity: Object.freeze({ sticky: true, drainPreservesBindings: true, cooldownMigration: true }),
    fairness: Object.freeze({ seed: 'default' }),
    accountOverrides: Object.freeze({}),
  });
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  return value;
}

export function canonicalPoolPolicyJson(policy) {
  return JSON.stringify(canonicalize(policy));
}

export function poolPolicyContentHash(policy) {
  return crypto.createHash('sha256').update(canonicalPoolPolicyJson(policy)).digest('hex');
}

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function unknownFields(object, allowed, path, errors) {
  for (const key of Object.keys(object)) if (!allowed.includes(key)) errors.push(Object.freeze({ field: `${path}${key}`, code: 'field-unknown', reason: `unknown field '${key}'` }));
}

function integerField(value, { minimum, maximum }, field, errors) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    errors.push(Object.freeze({ field, code: 'field-out-of-bounds', reason: `must be an integer between ${minimum} and ${maximum}` }));
    return null;
  }
  return value;
}

function numberField(value, { exclusiveMinimum = null, minimum = null, maximum }, field, errors) {
  const lower = exclusiveMinimum !== null ? value > exclusiveMinimum : value >= minimum;
  if (typeof value !== 'number' || !Number.isFinite(value) || !lower || value > maximum) {
    const bound = exclusiveMinimum !== null ? `greater than ${exclusiveMinimum}` : `at least ${minimum}`;
    errors.push(Object.freeze({ field, code: 'field-out-of-bounds', reason: `must be a finite number ${bound} and at most ${maximum}` }));
    return null;
  }
  return value;
}

// Side-effect free draft validation. Returns field-level reasons for every invalid or
// unknown field; a draft with any error yields policy: null and must never be stored.
export function validatePoolPolicy(input) {
  const errors = [];
  if (!isPlainObject(input)) {
    return Object.freeze({ valid: false, errors: Object.freeze([Object.freeze({ field: '$', code: 'policy-invalid', reason: 'policy draft must be an object' })]), policy: null, contentHash: null });
  }
  const defaults = defaultPoolPolicy();
  unknownFields(input, ['contract', 'concurrency', 'health', 'capacity', 'affinity', 'fairness', 'accountOverrides'], '', errors);

  if (input.contract !== undefined && input.contract !== poolPolicyContractVersion) {
    errors.push(Object.freeze({ field: 'contract', code: 'contract-unsupported', reason: `must be '${poolPolicyContractVersion}'` }));
  }

  const concurrency = {};
  if (input.concurrency !== undefined) {
    if (!isPlainObject(input.concurrency)) errors.push(Object.freeze({ field: 'concurrency', code: 'section-invalid', reason: 'must be an object' }));
    else {
      unknownFields(input.concurrency, ['perAccountLimit', 'globalLimit', 'maxQueued', 'queueTimeoutMs'], 'concurrency.', errors);
      for (const name of ['perAccountLimit', 'globalLimit', 'maxQueued', 'queueTimeoutMs']) {
        if (input.concurrency[name] !== undefined) {
          const value = integerField(input.concurrency[name], poolPolicyBounds[name], `concurrency.${name}`, errors);
          if (value !== null) concurrency[name] = value;
        }
      }
    }
  }
  const resolvedConcurrency = { ...defaults.concurrency, ...concurrency };
  if (resolvedConcurrency.perAccountLimit > resolvedConcurrency.globalLimit) {
    errors.push(Object.freeze({ field: 'concurrency.perAccountLimit', code: 'field-conflict', reason: 'must not exceed concurrency.globalLimit' }));
  }

  const health = {};
  if (input.health !== undefined) {
    if (!isPlainObject(input.health)) errors.push(Object.freeze({ field: 'health', code: 'section-invalid', reason: 'must be an object' }));
    else {
      unknownFields(input.health, ['circuitThreshold', 'baseCooldownMs', 'maxCooldownMs'], 'health.', errors);
      for (const name of ['circuitThreshold', 'baseCooldownMs', 'maxCooldownMs']) {
        if (input.health[name] !== undefined) {
          const value = integerField(input.health[name], poolPolicyBounds[name], `health.${name}`, errors);
          if (value !== null) health[name] = value;
        }
      }
    }
  }
  const resolvedHealth = { ...defaults.health, ...health };
  if (resolvedHealth.baseCooldownMs > resolvedHealth.maxCooldownMs) {
    errors.push(Object.freeze({ field: 'health.baseCooldownMs', code: 'field-conflict', reason: 'must not exceed health.maxCooldownMs' }));
  }

  const capacity = {};
  if (input.capacity !== undefined) {
    if (!isPlainObject(input.capacity)) errors.push(Object.freeze({ field: 'capacity', code: 'section-invalid', reason: 'must be an object' }));
    else {
      unknownFields(input.capacity, ['multipliers', 'excludedClasses', 'unknownTreatment'], 'capacity.', errors);
      if (input.capacity.multipliers !== undefined) {
        if (!isPlainObject(input.capacity.multipliers)) errors.push(Object.freeze({ field: 'capacity.multipliers', code: 'section-invalid', reason: 'must be an object' }));
        else {
          unknownFields(input.capacity.multipliers, Object.keys(ACCEPTED_CAPACITY_MULTIPLIERS), 'capacity.multipliers.', errors);
          const multipliers = {};
          for (const name of Object.keys(ACCEPTED_CAPACITY_MULTIPLIERS)) {
            if (input.capacity.multipliers[name] !== undefined) {
              const value = numberField(input.capacity.multipliers[name], { exclusiveMinimum: 0, maximum: 1 }, `capacity.multipliers.${name}`, errors);
              if (value !== null) multipliers[name] = value;
            }
          }
          const resolved = { ...ACCEPTED_CAPACITY_MULTIPLIERS, ...multipliers };
          if (resolved.authoritative !== 1) errors.push(Object.freeze({ field: 'capacity.multipliers.authoritative', code: 'field-conflict', reason: 'must remain 1 so fresh authoritative capacity is never devalued' }));
          if (!(resolved.derived >= resolved.estimated && resolved.estimated >= resolved.unknown)) {
            errors.push(Object.freeze({ field: 'capacity.multipliers', code: 'field-conflict', reason: 'must keep derived >= estimated >= unknown ordering' }));
          }
          capacity.multipliers = resolved;
        }
      }
      if (input.capacity.excludedClasses !== undefined) {
        const classes = input.capacity.excludedClasses;
        if (!Array.isArray(classes) || classes.some(item => typeof item !== 'string' || !KNOWN_CAPACITY_CLASSES.includes(item))) {
          errors.push(Object.freeze({ field: 'capacity.excludedClasses', code: 'field-out-of-bounds', reason: `must name known capacity classes (${KNOWN_CAPACITY_CLASSES.join(', ')})` }));
        } else if (new Set(classes).size !== classes.length) {
          errors.push(Object.freeze({ field: 'capacity.excludedClasses', code: 'field-conflict', reason: 'must not contain duplicates' }));
        } else {
          const missing = ACCEPTED_EXCLUDED_CAPACITY_CLASSES.filter(item => !classes.includes(item));
          if (missing.length) errors.push(Object.freeze({ field: 'capacity.excludedClasses', code: 'field-conflict', reason: `must keep accepted exclusions (${missing.join(', ')})` }));
          else if (classes.includes('available')) errors.push(Object.freeze({ field: 'capacity.excludedClasses', code: 'field-conflict', reason: "must not exclude 'available'" }));
          else capacity.excludedClasses = Object.freeze([...classes].sort());
        }
      }
      if (input.capacity.unknownTreatment !== undefined && !['conservative-participation', 'excluded'].includes(input.capacity.unknownTreatment)) {
        errors.push(Object.freeze({ field: 'capacity.unknownTreatment', code: 'field-out-of-bounds', reason: "must be 'conservative-participation' or 'excluded'" }));
      }
    }
  }
  const excludedClasses = capacity.excludedClasses ?? defaults.capacity.excludedClasses;
  if (isPlainObject(input.capacity) && input.capacity.unknownTreatment === 'excluded' && !excludedClasses.includes('unknown')) {
    errors.push(Object.freeze({ field: 'capacity.unknownTreatment', code: 'field-conflict', reason: "'excluded' requires the unknown capacity class in capacity.excludedClasses" }));
  }
  if (isPlainObject(input.capacity) && input.capacity.unknownTreatment === 'conservative-participation' && excludedClasses.includes('unknown')) {
    errors.push(Object.freeze({ field: 'capacity.unknownTreatment', code: 'field-conflict', reason: "'conservative-participation' conflicts with excluding the unknown capacity class" }));
  }
  const resolvedCapacity = {
    multipliers: Object.freeze(capacity.multipliers ?? defaults.capacity.multipliers),
    excludedClasses,
    unknownTreatment: excludedClasses.includes('unknown') ? 'excluded' : 'conservative-participation',
  };

  if (input.affinity !== undefined) {
    if (!isPlainObject(input.affinity)) errors.push(Object.freeze({ field: 'affinity', code: 'section-invalid', reason: 'must be an object' }));
    else {
      unknownFields(input.affinity, ['sticky', 'drainPreservesBindings', 'cooldownMigration'], 'affinity.', errors);
      for (const name of ['sticky', 'drainPreservesBindings', 'cooldownMigration']) {
        if (input.affinity[name] !== undefined && input.affinity[name] !== true) {
          errors.push(Object.freeze({ field: `affinity.${name}`, code: 'field-conflict', reason: 'is fixed to true by the accepted affinity/drain contract' }));
        }
      }
    }
  }

  let seed = defaults.fairness.seed;
  if (input.fairness !== undefined) {
    if (!isPlainObject(input.fairness)) errors.push(Object.freeze({ field: 'fairness', code: 'section-invalid', reason: 'must be an object' }));
    else {
      unknownFields(input.fairness, ['seed'], 'fairness.', errors);
      if (input.fairness.seed !== undefined) {
        if (typeof input.fairness.seed !== 'string' || input.fairness.seed.length < 1 || input.fairness.seed.length > 128) {
          errors.push(Object.freeze({ field: 'fairness.seed', code: 'field-out-of-bounds', reason: 'must be a string of 1..128 characters' }));
        } else seed = input.fairness.seed;
      }
    }
  }

  const accountOverrides = {};
  if (input.accountOverrides !== undefined) {
    if (!isPlainObject(input.accountOverrides)) errors.push(Object.freeze({ field: 'accountOverrides', code: 'section-invalid', reason: 'must be an object keyed by account id' }));
    else {
      const entries = Object.entries(input.accountOverrides);
      if (entries.length > poolPolicyBounds.accountOverrides.maximum) {
        errors.push(Object.freeze({ field: 'accountOverrides', code: 'field-out-of-bounds', reason: `supports at most ${poolPolicyBounds.accountOverrides.maximum} overrides` }));
      }
      for (const [accountId, override] of entries) {
        if (!ACCOUNT_ID.test(accountId)) { errors.push(Object.freeze({ field: `accountOverrides.${accountId}`, code: 'field-invalid', reason: 'override key must be an account id (UUID)' })); continue; }
        const normalizedId = accountId.toLowerCase();
        if (!isPlainObject(override)) { errors.push(Object.freeze({ field: `accountOverrides.${normalizedId}`, code: 'section-invalid', reason: 'override must be an object' })); continue; }
        unknownFields(override, ['priority', 'weight', 'perAccountLimit'], `accountOverrides.${normalizedId}.`, errors);
        const normalized = {};
        if (override.priority !== undefined) {
          const value = integerField(override.priority, poolPolicyBounds.priority, `accountOverrides.${normalizedId}.priority`, errors);
          if (value !== null) normalized.priority = value;
        }
        if (override.weight !== undefined) {
          const value = numberField(override.weight, poolPolicyBounds.weight, `accountOverrides.${normalizedId}.weight`, errors);
          if (value !== null) normalized.weight = value;
        }
        if (override.perAccountLimit !== undefined) {
          const value = integerField(override.perAccountLimit, poolPolicyBounds.perAccountLimit, `accountOverrides.${normalizedId}.perAccountLimit`, errors);
          if (value !== null) {
            if (value > resolvedConcurrency.globalLimit) errors.push(Object.freeze({ field: `accountOverrides.${normalizedId}.perAccountLimit`, code: 'field-conflict', reason: 'must not exceed concurrency.globalLimit' }));
            else normalized.perAccountLimit = value;
          }
        }
        if (!Object.keys(normalized).length && isPlainObject(override) && !errors.some(error => error.field.startsWith(`accountOverrides.${normalizedId}`))) {
          errors.push(Object.freeze({ field: `accountOverrides.${normalizedId}`, code: 'field-conflict', reason: 'override must set at least one field' }));
        }
        if (Object.keys(normalized).length) accountOverrides[normalizedId] = Object.freeze(normalized);
      }
    }
  }

  if (errors.length) {
    return Object.freeze({ valid: false, errors: Object.freeze(errors.sort((a, b) => a.field.localeCompare(b.field))), policy: null, contentHash: null });
  }
  const policy = Object.freeze({
    contract: poolPolicyContractVersion,
    concurrency: Object.freeze(resolvedConcurrency),
    health: Object.freeze(resolvedHealth),
    capacity: Object.freeze(resolvedCapacity),
    affinity: defaults.affinity,
    fairness: Object.freeze({ seed }),
    accountOverrides: Object.freeze(accountOverrides),
  });
  return Object.freeze({ valid: true, errors: Object.freeze([]), policy, contentHash: poolPolicyContentHash(policy) });
}
