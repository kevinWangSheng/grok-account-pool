import { SchedulerPolicy } from './policy.mjs';

export const schedulerRuntimeContractVersion = 'grok-pool-scheduler-runtime/v1';
export class SchedulerRuntimeError extends Error { constructor(code, message, details = {}) { super(message); this.name = 'SchedulerRuntimeError'; this.code = code; this.details = Object.freeze({ ...details }); } }

export class SchedulerService {
  constructor({ store, policy = new SchedulerPolicy(), perAccountLimit = 4, globalLimit = 32, maxQueued = 256, queueTimeoutMs = 30000, pollIntervalMs = 10, circuitThreshold = 3, baseCooldownMs = 1000, maxCooldownMs = 60000, now = () => new Date() } = {}) {
    if (!store || ![perAccountLimit, globalLimit, maxQueued, queueTimeoutMs, pollIntervalMs, circuitThreshold, baseCooldownMs, maxCooldownMs].every(value => Number.isSafeInteger(value) && value > 0) || perAccountLimit > globalLimit || baseCooldownMs > maxCooldownMs) throw new SchedulerRuntimeError('scheduler-config-invalid', 'scheduler runtime configuration is invalid');
    this.store = store; this.policy = policy; this.perAccountLimit = perAccountLimit; this.globalLimit = globalLimit; this.maxQueued = maxQueued; this.queueTimeoutMs = queueTimeoutMs; this.pollIntervalMs = pollIntervalMs; this.circuitThreshold = circuitThreshold; this.baseCooldownMs = baseCooldownMs; this.maxCooldownMs = maxCooldownMs; this.now = now;
  }

  // Normalize scheduler health onto the account for policy evaluation. A cooldown whose
  // window has already elapsed is treated as healthy (lazy recovery) so a recovered account
  // is eligible for selection even before the persisted state has been swept back.
  #policyInputs(inputs) {
    const now = this.now().getTime();
    return inputs.map(input => {
      const health = this.store.getSchedulerHealth(input.account.id);
      if (!health) return input;
      const elapsed = ['cooldown', 'circuit-open'].includes(health.state) && health.cooldown_until !== null && Date.parse(health.cooldown_until) <= now;
      const healthState = health.state === 'healthy' || elapsed ? 'healthy' : health.state;
      return { ...input, account: { ...input.account, health_state: healthState } };
    });
  }

  admit({ conversationId, requestKey, inputs, requiredCapabilities = [], manualAccountId = null, recovery = false }) {
    const stored = this.store.getBinding(conversationId);
    // Released bindings are cooldown-migration tombstones and no longer pin the conversation.
    let binding = stored && stored.state !== 'released' ? stored : null; let decision;
    // Self-heal: return every account whose cooldown window elapsed to healthy, except this
    // conversation's own bound account — a cooled bound account must still be migrated off
    // below even if its window has lapsed, rather than silently re-served.
    this.store.recoverElapsedSchedulerCooldowns(this.now().toISOString(), binding?.account_id ?? null);
    if (binding && !this.#boundAccountServable(binding.account_id)) {
      // The bound account is cooling down: migrate the conversation to a different healthy
      // account. Select only among the alternatives (never re-pick the cooled account, which
      // lazy recovery might otherwise make eligible again) and release the sticky binding
      // only when one is available; otherwise keep affinity and let the request retry.
      const alternatives = inputs.filter(input => input.account?.id !== binding.account_id);
      const migrated = alternatives.length ? this.#select(alternatives, { requiredCapabilities, manualAccountId, recovery }) : { selectedAccountId: null };
      if (migrated.selectedAccountId) {
        this.store.bindConversation({ conversationId, accountId: binding.account_id, expectedVersion: binding.version, state: 'released', at: this.now().toISOString() });
        decision = Object.freeze({ ...migrated, reasonCode: 'cooldown-migration' }); binding = null;
      }
    }
    if (binding) {
      const evaluated = this.policy.candidates(this.#policyInputs(inputs), { requiredCapabilities, allowQueue: true }); const found = [...evaluated.candidates, ...evaluated.exclusions].find(item => item.accountId === binding.account_id); if (!found) throw new SchedulerRuntimeError('bound-account-missing', 'bound account is absent from scheduler inputs');
      decision = Object.freeze({ policyVersion: this.policy.version, selectedAccountId: binding.account_id, reasonCode: 'durable-affinity', candidates: Object.freeze([Object.freeze({ ...found, included: true, reasons: Object.freeze(['durable-affinity']) })]), exclusions: Object.freeze([]), evaluatedCount: inputs.length });
    }
    else if (!decision) {
      decision = this.#select(inputs, { requiredCapabilities, manualAccountId, recovery });
      if (!decision.selectedAccountId) throw new SchedulerRuntimeError('no-eligible-account', 'no account is eligible', { exclusions: decision.exclusions.map(item => ({ accountId: item.accountId, reasons: item.reasons })) });
    }
    const at = this.now(); const claimed = this.store.claimSchedulerAdmission({ requestKey, conversationId, selectedAccountId: decision.selectedAccountId, perAccountLimit: this.perAccountLimit, globalLimit: this.globalLimit, maxQueued: this.maxQueued, deadlineAt: new Date(at.getTime() + this.queueTimeoutMs).toISOString(), decision: { policyVersion: decision.policyVersion, reasonCode: decision.reasonCode, evaluations: [...decision.candidates, ...decision.exclusions] }, at: at.toISOString() });
    return Object.freeze({ ...claimed, decision: Object.freeze({ ...decision, selectedAccountId: claimed.admission.account_id, reasonCode: binding ? 'durable-affinity' : decision.reasonCode }) });
  }

  // Stateless account selection for pre-flight auxiliary GETs (/models, /settings, /user,
  // /feedback/config). Reuses the same weighted policy the model path uses, but claims no
  // admission slot and creates no binding — the request is not part of any conversation turn,
  // so it must not pin the conversation to an account. The in-memory policy service counter that
  // #select touches is transient (overwritten from persisted state on the next #select), so this
  // leaves no durable scheduler state.
  selectStateless({ inputs, requiredCapabilities = [] }) {
    this.store.recoverElapsedSchedulerCooldowns(this.now().toISOString(), null);
    const decision = this.#select(inputs, { requiredCapabilities });
    if (!decision.selectedAccountId) throw new SchedulerRuntimeError('no-eligible-account', 'no account is eligible', { exclusions: decision.exclusions.map(item => ({ accountId: item.accountId, reasons: item.reasons })) });
    return Object.freeze({ accountId: decision.selectedAccountId, decision });
  }

  #select(inputs, { requiredCapabilities = [], manualAccountId = null, recovery = false } = {}) {
    this.policy.restore(this.store.listSchedulerServiceState().map(row => ({ accountId: row.account_id, serviceCount: row.service_count })));
    return this.policy.select(this.#policyInputs(inputs), { requiredCapabilities, manualAccountId, recovery, allowQueue: true });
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
      if (signal?.aborted) { const current = this.store.getSchedulerAdmission(id); if (['queued', 'active'].includes(current?.state)) this.store.completeSchedulerAdmission({ id, toState: 'cancelled', at: this.now().toISOString() }); throw new SchedulerRuntimeError('admission-cancelled', 'scheduler admission was cancelled'); }
      this.store.promoteSchedulerQueue({ perAccountLimit: this.perAccountLimit, globalLimit: this.globalLimit, at: this.now().toISOString() }); const current = this.store.getSchedulerAdmission(id);
      if (!current) throw new SchedulerRuntimeError('admission-missing', 'scheduler admission is missing');
      if (current.state === 'active') return current;
      if (current.state === 'timed-out') throw new SchedulerRuntimeError('admission-timeout', 'scheduler admission timed out');
      if (current.state === 'cancelled') throw new SchedulerRuntimeError('admission-cancelled', 'scheduler admission was cancelled');
      await new Promise(resolve => setTimeout(resolve, this.pollIntervalMs));
    }
  }

  release(id) { const admission = this.store.completeSchedulerAdmission({ id, toState: 'released', at: this.now().toISOString() }); const queue = this.store.promoteSchedulerQueue({ perAccountLimit: this.perAccountLimit, globalLimit: this.globalLimit, at: this.now().toISOString() }); return Object.freeze({ admission, queue }); }

  recordFailure(accountId, reasonCode) {
    if (typeof reasonCode !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,127}$/.test(reasonCode)) throw new SchedulerRuntimeError('failure-reason-invalid', 'scheduler failure reason is invalid');
    const current = this.store.getSchedulerHealth(accountId); const failures = (current?.consecutive_failures ?? 0) + 1; const circuit = failures >= this.circuitThreshold; const duration = Math.min(this.maxCooldownMs, this.baseCooldownMs * 2 ** Math.min(failures - 1, 20)); const at = this.now();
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
    const at = this.now(); return this.store.setSchedulerHealth({ accountId, expectedVersion: current.version, state: 'circuit-open', consecutiveFailures: current.consecutive_failures + 1, cooldownUntil: new Date(at.getTime() + this.maxCooldownMs).toISOString(), probeInFlight: false, at: at.toISOString() });
  }
}
