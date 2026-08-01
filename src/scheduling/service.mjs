import { SchedulerPolicy } from './policy.mjs';

export const schedulerRuntimeContractVersion = 'grok-pool-scheduler-runtime/v1';
export const schedulerDecisionEnvelopeContractVersion = 'grok-pool-scheduler-decision-envelope/v1';
export class SchedulerRuntimeError extends Error { constructor(code, message, details = {}) { super(message); this.name = 'SchedulerRuntimeError'; this.code = code; this.details = Object.freeze({ ...details }); } }

const immutable = value => Array.isArray(value) ? Object.freeze(value.map(immutable)) : value && typeof value === 'object' ? Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, immutable(item)]))) : value;

export class SchedulerService {
  constructor({ store, policy = new SchedulerPolicy(), poolPolicyService = null, perAccountLimit = 4, globalLimit = 32, maxQueued = 256, queueTimeoutMs = 30000, pollIntervalMs = 10, circuitThreshold = 3, baseCooldownMs = 1000, maxCooldownMs = 60000, now = () => new Date() } = {}) {
    if (!store || ![perAccountLimit, globalLimit, maxQueued, queueTimeoutMs, pollIntervalMs, circuitThreshold, baseCooldownMs, maxCooldownMs].every(value => Number.isSafeInteger(value) && value > 0) || perAccountLimit > globalLimit || baseCooldownMs > maxCooldownMs) throw new SchedulerRuntimeError('scheduler-config-invalid', 'scheduler runtime configuration is invalid');
    this.store = store; this.policy = policy; this.poolPolicyService = poolPolicyService; this.perAccountLimit = perAccountLimit; this.globalLimit = globalLimit; this.maxQueued = maxQueued; this.queueTimeoutMs = queueTimeoutMs; this.pollIntervalMs = pollIntervalMs; this.circuitThreshold = circuitThreshold; this.baseCooldownMs = baseCooldownMs; this.maxCooldownMs = maxCooldownMs; this.now = now;
    this.#policyCache = { revision: null, policy: null };
  }

  #policyCache;

  // Runtime knobs. When a PoolPolicyService is attached, the active stored policy wins
  // over constructor defaults and is re-read on every operation, so activation takes
  // effect on the next decision without a restart and each decision records the active
  // policy version. Without a policy service the constructor values are authoritative
  // (the accepted M04-V01 behavior).
  #config() {
    if (!this.poolPolicyService) {
      return Object.freeze({ revision: null, policyVersion: this.policy.version, schedulerPolicyVersion: this.policy.version, perAccountLimit: this.perAccountLimit, globalLimit: this.globalLimit, maxQueued: this.maxQueued, queueTimeoutMs: this.queueTimeoutMs, circuitThreshold: this.circuitThreshold, baseCooldownMs: this.baseCooldownMs, maxCooldownMs: this.maxCooldownMs, accountOverrides: Object.freeze({}) });
    }
    return this.poolPolicyService.effectiveConfig();
  }

  #policyFor(config) {
    if (!this.poolPolicyService) return this.policy;
    if (this.#policyCache.revision !== config.policyVersion) {
      this.#policyCache = { revision: config.policyVersion, policy: new SchedulerPolicy({ seed: config.seed, capacityMultipliers: config.capacityMultipliers, excludedCapacityClasses: config.excludedCapacityClasses }) };
    }
    return this.#policyCache.policy;
  }

  #perAccountLimits(config) {
    return Object.freeze(Object.fromEntries(Object.entries(config.accountOverrides)
      .filter(([, override]) => override.perAccountLimit !== undefined)
      .map(([accountId, override]) => [accountId, override.perAccountLimit])));
  }

  #recordedResult(admission, { replayed, bindingCreated }) {
    const recorded = this.store.getSchedulerDecision(admission.id);
    if (!recorded) throw new SchedulerRuntimeError('decision-missing', 'scheduler admission has no recorded decision');
    if (recorded.envelope_version === 1 && recorded.envelope) {
      return Object.freeze({ admission, replayed, bindingCreated, decision: immutable(recorded.envelope) });
    }
    // v5 databases created before decision-envelope/v1 retain the analytical decision and
    // evaluation rows. They remain readable and replayable through this explicit legacy
    // projection; only new admissions claim the complete v1 DTO guarantee.
    const evaluations = recorded.evaluations.map(item => Object.freeze({
      accountId: item.account_id, included: item.included === 1, reasons: item.reasons,
      priority: item.priority, configuredWeight: item.configured_weight, effectiveWeight: item.effective_weight,
      capacityClass: item.capacity_class, capacityQuality: item.capacity_quality,
      capacityFreshness: item.capacity_freshness, capacityTreatment: item.capacity_treatment,
      active: item.active_count, limit: item.limit_count,
    }));
    return Object.freeze({ admission, replayed, bindingCreated, decision: Object.freeze({
      policyVersion: recorded.policy_version, selectedAccountId: recorded.selected_account_id,
      reasonCode: recorded.reason_code,
      candidates: Object.freeze(evaluations.filter(item => item.included)),
      exclusions: Object.freeze(evaluations.filter(item => !item.included)),
      evaluatedCount: evaluations.length,
    }) });
  }

  // Normalize scheduler health onto the account for policy evaluation. A cooldown whose
  // window has already elapsed is treated as healthy (lazy recovery) so a recovered account
  // is eligible for selection even before the persisted state has been swept back.
  #policyInputs(inputs, config) {
    const now = this.now().getTime();
    return inputs.map(input => {
      const health = this.store.getSchedulerHealth(input.account.id);
      const override = config.accountOverrides[input.account.id] ?? null;
      let next = input;
      if (health) {
        const elapsed = ['cooldown', 'circuit-open'].includes(health.state) && health.cooldown_until !== null && Date.parse(health.cooldown_until) <= now;
        const healthState = health.state === 'healthy' || elapsed ? 'healthy' : health.state;
        next = { ...next, account: { ...next.account, health_state: healthState } };
      }
      // Per-account overrides apply inside accepted bounds; the policy-driven
      // per-account concurrency limit supersedes caller-supplied limits.
      if (override) next = { ...next, account: { ...next.account, priority: override.priority ?? next.account.priority, weight: override.weight ?? next.account.weight } };
      if (this.poolPolicyService) next = { ...next, limit: override?.perAccountLimit ?? config.perAccountLimit };
      return next;
    });
  }

  admit({ conversationId, requestKey, inputs, requiredCapabilities = [], manualAccountId = null, recovery = false, pinnedAccountId = null }) {
    // Idempotency is the first durable read. A replay must never run cooldown recovery,
    // candidate selection or binding migration before returning the original decision.
    const replay = typeof requestKey === 'string' && requestKey.length >= 8 && requestKey.length <= 256
      ? this.store.getSchedulerAdmissionByRequestKey(requestKey) : null;
    if (replay) {
      if (replay.conversation_id !== conversationId?.toLowerCase?.()) throw new SchedulerRuntimeError('idempotency-conflict', 'scheduler request key conflicts');
      return this.#recordedResult(replay, { replayed: true, bindingCreated: false });
    }
    const stored = this.store.getBinding(conversationId);
    // Released bindings are cooldown-migration tombstones and no longer pin the conversation.
    let binding = stored && stored.state !== 'released' ? stored : null; let decision;
    // Self-heal: return every account whose cooldown window elapsed to healthy, except this
    // conversation's own bound account — a cooled bound account must still be migrated off
    // below even if its window has lapsed, rather than silently re-served.
    // A pinned request has nowhere else to go, so its owner is never held back from recovery:
    // the exclusion exists only to force a migratable conversation off its cooled account.
    this.store.recoverElapsedSchedulerCooldowns(this.now().toISOString(), pinnedAccountId ? null : binding?.account_id ?? null);
    // Capture exactly one active-policy snapshot for the whole decision/admission. A policy
    // activation in another runtime may commit while candidate evaluation is in progress;
    // that new version applies to the next decision, while this decision keeps one coherent
    // set of selection inputs, limits and recorded policy version.
    const config = this.#config();
    // A pinned request names the only account that can serve it (upstream session ownership),
    // so neither cooldown migration nor binding affinity applies: migrating it away is what
    // produces an unrecoverable 403 loop upstream. When the owner cannot serve, fail the single
    // request and let the caller retry — the conversation keeps its owner either way.
    if (pinnedAccountId) {
      const owner = inputs.find(input => input.account?.id === pinnedAccountId);
      if (!owner) throw new SchedulerRuntimeError('session-owner-unavailable', 'session owner account is absent from scheduler inputs', { accountId: pinnedAccountId });
      if (!this.#boundAccountServable(pinnedAccountId)) throw new SchedulerRuntimeError('session-owner-unavailable', 'session owner account is cooling down', { accountId: pinnedAccountId });
      const policy = this.#policyFor(config);
      const evaluated = policy.candidates(this.#policyInputs(inputs, config), { requiredCapabilities, manualAccountId, recovery, allowQueue: true });
      const found = [...evaluated.candidates, ...evaluated.exclusions].find(item => item.accountId === pinnedAccountId);
      if (!found) throw new SchedulerRuntimeError('session-owner-unavailable', 'session owner account was not evaluated', { accountId: pinnedAccountId });
      decision = Object.freeze({ policyVersion: config.schedulerPolicyVersion, request: evaluated.request, selectedAccountId: pinnedAccountId, reasonCode: 'session-owner-affinity', candidates: Object.freeze([Object.freeze({ ...found, included: true, reasons: Object.freeze(['session-owner-affinity']) })]), exclusions: Object.freeze([]), evaluatedCount: inputs.length, selectedPriority: found.priority, selectedEffectiveWeight: found.effectiveWeight });
      binding = null;
    }
    else if (binding && !this.#boundAccountServable(binding.account_id)) {
      // The bound account is cooling down: migrate the conversation to a different healthy
      // account. Select only among the alternatives (never re-pick the cooled account, which
      // lazy recovery might otherwise make eligible again) and release the sticky binding
      // only when one is available; otherwise keep affinity and let the request retry.
      const alternatives = inputs.filter(input => input.account?.id !== binding.account_id);
      const migrated = alternatives.length ? this.#select(alternatives, { requiredCapabilities, manualAccountId, recovery }, config) : { selectedAccountId: null };
      if (migrated.selectedAccountId) {
        this.store.bindConversation({ conversationId, accountId: binding.account_id, expectedVersion: binding.version, state: 'released', at: this.now().toISOString() });
        decision = Object.freeze({ ...migrated, reasonCode: 'cooldown-migration' }); binding = null;
      }
    }
    if (binding) {
      const policy = this.#policyFor(config);
      const evaluated = policy.candidates(this.#policyInputs(inputs, config), { requiredCapabilities, manualAccountId, recovery, allowQueue: true }); const found = [...evaluated.candidates, ...evaluated.exclusions].find(item => item.accountId === binding.account_id); if (!found) throw new SchedulerRuntimeError('bound-account-missing', 'bound account is absent from scheduler inputs');
      decision = Object.freeze({ policyVersion: config.schedulerPolicyVersion, request: evaluated.request, selectedAccountId: binding.account_id, reasonCode: 'durable-affinity', candidates: Object.freeze([Object.freeze({ ...found, included: true, reasons: Object.freeze(['durable-affinity']) })]), exclusions: Object.freeze([]), evaluatedCount: inputs.length, selectedPriority: found.priority, selectedEffectiveWeight: found.effectiveWeight });
    }
    else if (!decision) {
      decision = this.#select(inputs, { requiredCapabilities, manualAccountId, recovery }, config);
      if (!decision.selectedAccountId) throw new SchedulerRuntimeError('no-eligible-account', 'no account is eligible', { exclusions: decision.exclusions.map(item => ({ accountId: item.accountId, reasons: item.reasons })) });
    }
    const at = this.now(); const claimed = this.store.claimSchedulerAdmission({ requestKey, conversationId, selectedAccountId: decision.selectedAccountId, pinnedAccountId, perAccountLimit: config.perAccountLimit, perAccountLimits: this.#perAccountLimits(config), globalLimit: config.globalLimit, maxQueued: config.maxQueued, deadlineAt: new Date(at.getTime() + config.queueTimeoutMs).toISOString(), decision, at: at.toISOString() });
    return this.#recordedResult(claimed.admission, claimed);
  }

  // Stateless account selection for pre-flight auxiliary GETs (/models, /settings, /user,
  // /feedback/config). Reuses the same weighted policy the model path uses, but claims no
  // admission slot and creates no binding — the request is not part of any conversation turn,
  // so it must not pin the conversation to an account. The in-memory policy service counter that
  // #select touches is transient (overwritten from persisted state on the next #select), so this
  // leaves no durable scheduler state.
  // Auxiliary selection: no admission slot, no binding, no persisted decision. `pinnedAccountId`
  // serves session-scoped routes, whose upstream resource belongs to exactly one account and
  // answers 403 for every other — those must not be re-selected even when the account is busy.
  selectStateless({ inputs, requiredCapabilities = [], pinnedAccountId = null }) {
    this.store.recoverElapsedSchedulerCooldowns(this.now().toISOString(), null);
    const config = this.#config();
    if (pinnedAccountId && inputs.some(input => input.account?.id === pinnedAccountId)) {
      return Object.freeze({ accountId: pinnedAccountId, decision: null, pinned: true });
    }
    const decision = this.#select(inputs, { requiredCapabilities }, config);
    if (!decision.selectedAccountId) throw new SchedulerRuntimeError('no-eligible-account', 'no account is eligible', { exclusions: decision.exclusions.map(item => ({ accountId: item.accountId, reasons: item.reasons })) });
    return Object.freeze({ accountId: decision.selectedAccountId, decision });
  }

  // Read-only owner projection for management/query consumers. It captures the same
  // active policy snapshot and applies the same overrides, health and capacity rules as
  // an admission without mutating fairness, bindings, cooldowns or queue state.
  accountPolicySnapshot(account, { capabilities = [], capacity = null } = {}) {
    const config = this.#config();
    const policy = this.#policyFor(config);
    const input = this.#policyInputs([{
      account, capabilities,
      capacity: capacity ?? { capacityClass: 'unknown', quality: 'unknown', freshness: 'unknown' },
      active: this.store.schedulerActiveCount(account.id), limit: config.perAccountLimit,
      recoveryEligible: false,
    }], config)[0];
    const evaluated = policy.candidates([input], { allowQueue: true });
    const evaluation = evaluated.candidates[0] ?? evaluated.exclusions[0];
    const schedulerHealth = this.store.getSchedulerHealth(account.id);
    return Object.freeze({
      policyVersion: config.schedulerPolicyVersion,
      activePolicyVersion: config.policyVersion,
      activationSequence: config.activationSequence ?? 0,
      evaluation,
      schedulerHealth,
    });
  }

  #select(inputs, { requiredCapabilities = [], manualAccountId = null, recovery = false } = {}, config = this.#config()) {
    const policy = this.#policyFor(config);
    policy.restore(this.store.listSchedulerServiceState().map(row => ({ accountId: row.account_id, serviceCount: row.service_count })));
    const decision = policy.select(this.#policyInputs(inputs, config), { requiredCapabilities, manualAccountId, recovery, allowQueue: true });
    return Object.freeze({ ...decision, policyVersion: config.schedulerPolicyVersion });
  }

  // A conversation bound to an account in cooldown/circuit-open is migrated off it on its
  // next request. Keyed on the raw persisted state (not the elapsed window) so a just-429'd
  // account is always vacated, even if a subsequent request lands after the window lapses.
  #boundAccountServable(accountId) {
    const health = this.store.getSchedulerHealth(accountId);
    return !health || !['cooldown', 'circuit-open'].includes(health.state);
  }

  async awaitAdmission(id, { signal } = {}) {
    while (true) {
      const config = this.#config();
      if (signal?.aborted) { const current = this.store.getSchedulerAdmission(id); if (['queued', 'active'].includes(current?.state)) this.store.completeSchedulerAdmission({ id, toState: 'cancelled', at: this.now().toISOString() }); throw new SchedulerRuntimeError('admission-cancelled', 'scheduler admission was cancelled'); }
      this.store.promoteSchedulerQueue({ perAccountLimit: config.perAccountLimit, globalLimit: config.globalLimit, at: this.now().toISOString() }); const current = this.store.getSchedulerAdmission(id);
      if (!current) throw new SchedulerRuntimeError('admission-missing', 'scheduler admission is missing');
      if (current.state === 'active') return current;
      if (current.state === 'timed-out') throw new SchedulerRuntimeError('admission-timeout', 'scheduler admission timed out');
      if (current.state === 'cancelled') throw new SchedulerRuntimeError('admission-cancelled', 'scheduler admission was cancelled');
      await new Promise(resolve => setTimeout(resolve, this.pollIntervalMs));
    }
  }

  release(id) { const config = this.#config(); const admission = this.store.completeSchedulerAdmission({ id, toState: 'released', at: this.now().toISOString() }); const queue = this.store.promoteSchedulerQueue({ perAccountLimit: config.perAccountLimit, globalLimit: config.globalLimit, at: this.now().toISOString() }); return Object.freeze({ admission, queue }); }

  recordFailure(accountId, reasonCode) {
    if (typeof reasonCode !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,127}$/.test(reasonCode)) throw new SchedulerRuntimeError('failure-reason-invalid', 'scheduler failure reason is invalid');
    const config = this.#config();
    const current = this.store.getSchedulerHealth(accountId); const failures = (current?.consecutive_failures ?? 0) + 1; const circuit = failures >= config.circuitThreshold; const duration = Math.min(config.maxCooldownMs, config.baseCooldownMs * 2 ** Math.min(failures - 1, 20)); const at = this.now();
    return this.store.setSchedulerHealth({ accountId, expectedVersion: current?.version ?? 0, state: circuit ? 'circuit-open' : 'cooldown', consecutiveFailures: failures, cooldownUntil: new Date(at.getTime() + duration).toISOString(), probeInFlight: false, at: at.toISOString() });
  }

  recordSuccess(accountId) { const current = this.store.getSchedulerHealth(accountId); return this.store.setSchedulerHealth({ accountId, expectedVersion: current?.version ?? 0, state: 'healthy', consecutiveFailures: 0, cooldownUntil: null, probeInFlight: false, at: this.now().toISOString() }); }

  acquireRecoveryProbe(accountId) {
    const current = this.store.getSchedulerHealth(accountId); if (!current || !['cooldown', 'circuit-open'].includes(current.state) || current.probe_in_flight || current.cooldown_until === null || Date.parse(current.cooldown_until) > this.now().getTime()) return Object.freeze({ acquired: false, reasonCode: 'probe-not-eligible' });
    const health = this.store.setSchedulerHealth({ accountId, expectedVersion: current.version, state: 'half-open', consecutiveFailures: current.consecutive_failures, cooldownUntil: current.cooldown_until, probeInFlight: true, at: this.now().toISOString() }); return Object.freeze({ acquired: true, reasonCode: 'cooldown-elapsed', health });
  }

  completeRecoveryProbe(accountId, { success }) {
    const current = this.store.getSchedulerHealth(accountId); if (!current || current.state !== 'half-open' || !current.probe_in_flight) throw new SchedulerRuntimeError('probe-state-conflict', 'scheduler recovery probe is not active');
    if (success) return this.store.setSchedulerHealth({ accountId, expectedVersion: current.version, state: 'healthy', consecutiveFailures: 0, cooldownUntil: null, probeInFlight: false, at: this.now().toISOString() });
    const config = this.#config();
    const at = this.now(); return this.store.setSchedulerHealth({ accountId, expectedVersion: current.version, state: 'circuit-open', consecutiveFailures: current.consecutive_failures + 1, cooldownUntil: new Date(at.getTime() + config.maxCooldownMs).toISOString(), probeInFlight: false, at: at.toISOString() });
  }
}
