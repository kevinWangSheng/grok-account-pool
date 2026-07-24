import crypto from 'node:crypto';

import { StorageError } from '../storage/store.mjs';
import { schedulerPolicyContractVersion } from './policy.mjs';
import { canonicalPoolPolicyJson, defaultPoolPolicy, poolPolicyContractVersion, validatePoolPolicy } from './pool-policy.mjs';

export class PoolPolicyError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'PoolPolicyError'; this.code = code; this.details = Object.freeze({ ...details }); Object.defineProperty(this, 'transactionSafe', { value: true }); }
}

const ACTOR = /^[a-z0-9][a-z0-9._:-]{0,127}$/i;

function parseVersionRow(row) {
  if (!row) return null;
  return Object.freeze({ ...row, policy: Object.freeze(JSON.parse(row.policy_json)) });
}

// Module-internal Pool policy service (M10-T09 maps this onto the management HTTP
// contract). Validation is side-effect free; activation and rollback are single atomic
// durable transactions guarded by activation-sequence preconditions, and every decision
// taken afterwards records the active policy version.
export class PoolPolicyService {
  constructor({ store, now = () => new Date() } = {}) {
    if (!store) throw new PoolPolicyError('pool-policy-store-required', 'pool policy store is required');
    this.store = store; this.now = now;
  }

  contractVersion() { return poolPolicyContractVersion; }
  defaults() { return defaultPoolPolicy(); }

  validate(draft) { return validatePoolPolicy(draft); }

  active() {
    const row = this.store.getActivePoolPolicy();
    if (!row) {
      return Object.freeze({
        contractVersion: poolPolicyContractVersion, source: 'default',
        policyId: null, revision: 0, activationSequence: 0, contentHash: null,
        actor: null, reason: null, activatedAt: null,
        policy: defaultPoolPolicy(),
      });
    }
    return Object.freeze({
      contractVersion: poolPolicyContractVersion, source: 'stored',
      policyId: row.policy_id, revision: row.revision, activationSequence: row.activation_sequence,
      contentHash: row.content_hash, actor: row.actor, reason: row.reason, activatedAt: row.activated_at,
      policy: Object.freeze(JSON.parse(row.policy_json)),
    });
  }

  // Effective scheduler runtime knobs derived from the active policy. This is the only
  // mapping the scheduler consumes; when no policy was ever activated the returned knobs
  // equal the accepted M04-V01 defaults.
  effectiveConfig() {
    const active = this.active();
    const { policy } = active;
    return Object.freeze({
      revision: active.revision,
      activationSequence: active.activationSequence,
      policyId: active.policyId,
      policyVersion: active.revision > 0 ? `${poolPolicyContractVersion}/r${active.revision}` : `${poolPolicyContractVersion}/default`,
      schedulerPolicyVersion: `${schedulerPolicyContractVersion}|${active.revision > 0 ? `${poolPolicyContractVersion}/r${active.revision}` : `${poolPolicyContractVersion}/default`}`,
      perAccountLimit: policy.concurrency.perAccountLimit,
      globalLimit: policy.concurrency.globalLimit,
      maxQueued: policy.concurrency.maxQueued,
      queueTimeoutMs: policy.concurrency.queueTimeoutMs,
      circuitThreshold: policy.health.circuitThreshold,
      baseCooldownMs: policy.health.baseCooldownMs,
      maxCooldownMs: policy.health.maxCooldownMs,
      seed: policy.fairness.seed,
      capacityMultipliers: policy.capacity.multipliers,
      excludedCapacityClasses: policy.capacity.excludedClasses,
      unknownCapacityTreatment: policy.capacity.unknownTreatment,
      accountOverrides: policy.accountOverrides,
    });
  }

  overrideFor(accountId) {
    const override = this.active().policy.accountOverrides[accountId?.toLowerCase?.() ?? accountId];
    return override ?? null;
  }

  getVersion(policyId) {
    const row = this.store.getPoolPolicyVersion(policyId);
    if (!row) throw new PoolPolicyError('policy-version-missing', 'pool policy version does not exist', { policyId });
    return parseVersionRow(row);
  }

  listVersions({ limit = 100, afterRevision = 0 } = {}) {
    return Object.freeze(this.store.listPoolPolicyVersions({ limit, afterRevision }).map(parseVersionRow));
  }

  listActivations({ limit = 100, afterSequence = 0 } = {}) {
    return this.store.listPoolPolicyActivations({ limit, afterSequence });
  }

  #writeMeta({ actor, reason, idempotencyKey }) {
    if (typeof actor !== 'string' || !ACTOR.test(actor)) throw new PoolPolicyError('policy-actor-invalid', 'policy actor is invalid');
    if (typeof reason !== 'string' || reason.length < 1 || reason.length > 200) throw new PoolPolicyError('policy-reason-invalid', 'policy reason must be 1..200 characters');
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 16 || idempotencyKey.length > 256) throw new PoolPolicyError('idempotency-key-invalid', 'idempotency key is invalid');
    return { actor, reason, idempotencyKey };
  }

  #commit({ draft, operation, sourcePolicyId = null, expectedActivationSequence, actor, reason, idempotencyKey, faultInjector = null }) {
    const meta = this.#writeMeta({ actor, reason, idempotencyKey });
    if (!Number.isSafeInteger(expectedActivationSequence) || expectedActivationSequence < 0) throw new PoolPolicyError('policy-revision-invalid', 'expected activation sequence is invalid');
    const validation = validatePoolPolicy(draft);
    if (!validation.valid) throw new PoolPolicyError('policy-invalid', 'pool policy draft is invalid', { fields: validation.errors });
    const operationType = `pool-policy.${operation}:${crypto.createHash('sha256').update(JSON.stringify({ contentHash: validation.contentHash, sourcePolicyId, expectedActivationSequence })).digest('hex')}`;
    const existing = this.store.getIdempotency(idempotencyKey);
    if (existing) {
      if (existing.operation_type !== operationType) throw new PoolPolicyError('idempotency-conflict', 'idempotency key was used for a different policy operation');
      const activation = this.store.getPoolPolicyActivation(existing.result_reference);
      return Object.freeze({ replayed: true, version: this.getVersion(activation.policy_id), activation, active: this.active() });
    }
    try {
      const committed = this.store.commitPoolPolicyActivation({
        policyJson: canonicalPoolPolicyJson(validation.policy), contentHash: validation.contentHash,
        sourcePolicyId, operation, actor: meta.actor, reason: meta.reason,
        expectedActivationSequence, idempotencyKey, operationType, at: this.now().toISOString(), faultInjector,
      });
      return Object.freeze({ replayed: false, ...committed, version: parseVersionRow(committed.version), active: this.active() });
    } catch (error) {
      if (error instanceof StorageError && error.code === 'compare-and-set-conflict') {
        throw new PoolPolicyError('policy-revision-conflict', 'pool policy activation sequence changed; reload and retry', { expectedActivationSequence });
      }
      throw error;
    }
  }

  activate({ draft, expectedActivationSequence, actor = 'local-operator', reason, idempotencyKey, faultInjector = null }) {
    return this.#commit({ draft, operation: 'create', expectedActivationSequence, actor, reason, idempotencyKey, faultInjector });
  }

  // Rollback derives a brand-new immutable version from an earlier policy and activates
  // it atomically; the earlier version and every activation between are preserved.
  rollback({ toPolicyId, expectedActivationSequence, actor = 'local-operator', reason, idempotencyKey, faultInjector = null }) {
    const source = this.getVersion(toPolicyId);
    return this.#commit({ draft: source.policy, operation: 'rollback', sourcePolicyId: toPolicyId, expectedActivationSequence, actor, reason, idempotencyKey, faultInjector });
  }
}
