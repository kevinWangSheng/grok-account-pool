import { SchedulerPolicy } from './policy.mjs';

export const schedulerQueryContractVersion = 'grok-pool-scheduler-query/v1';

export class SchedulerQueryError extends Error {
  constructor(code, message) { super(message); this.name = 'SchedulerQueryError'; this.code = code; }
}

export class SchedulerQueryService {
  constructor({ store, schedulerService = null, policy = schedulerService?.policy ?? new SchedulerPolicy(), perAccountLimit = schedulerService?.perAccountLimit ?? 4 } = {}) {
    if (!store) throw new SchedulerQueryError('scheduler-query-store-required', 'scheduler query store is required');
    this.store = store; this.schedulerService = schedulerService; this.policy = policy; this.perAccountLimit = perAccountLimit;
  }

  describeAccount(account, { capabilities = [], capacity = null } = {}) {
    if (this.schedulerService?.accountPolicySnapshot) {
      const snapshot = this.schedulerService.accountPolicySnapshot(account, { capabilities, capacity });
      return this.#dto(snapshot.evaluation, snapshot.schedulerHealth, snapshot);
    }
    const schedulerHealth = this.store.getSchedulerHealth(account.id);
    const active = this.store.schedulerActiveCount(account.id);
    const normalizedAccount = schedulerHealth ? { ...account, health_state: schedulerHealth.state === 'healthy' ? 'healthy' : schedulerHealth.state } : account;
    const evaluated = this.policy.candidates([{
      account: normalizedAccount, capabilities,
      capacity: capacity ?? { capacityClass: 'unknown', quality: 'unknown', freshness: 'unknown' },
      active, limit: this.perAccountLimit,
    }], { allowQueue: true });
    const result = evaluated.candidates[0] ?? evaluated.exclusions[0];
    return this.#dto(result, schedulerHealth, {
      policyVersion: this.policy.version,
      activePolicyVersion: this.policy.version,
      activationSequence: 0,
    });
  }

  #dto(result, schedulerHealth, policy) {
    return Object.freeze({
      contractVersion: schedulerQueryContractVersion,
      policyVersion: policy.policyVersion,
      activePolicyVersion: policy.activePolicyVersion,
      activationSequence: policy.activationSequence,
      eligible: result.included,
      reasons: result.reasons,
      priority: result.priority,
      configuredWeight: result.configuredWeight,
      effectiveWeight: result.effectiveWeight,
      capacityClass: result.capacityClass,
      capacityQuality: result.capacityQuality,
      capacityFreshness: result.capacityFreshness,
      capacityTreatment: result.capacityTreatment,
      active: result.active,
      limit: result.limit,
      schedulerHealth: schedulerHealth ? Object.freeze({
        state: schedulerHealth.state,
        cooldownUntil: schedulerHealth.cooldown_until,
        probeInFlight: Boolean(schedulerHealth.probe_in_flight),
        consecutiveFailures: schedulerHealth.consecutive_failures,
      }) : null,
    });
  }

  poolSnapshot(accounts, contextByAccount = {}) {
    const rows = accounts.map(account => Object.freeze({ accountId: account.id, ...this.describeAccount(account, contextByAccount[account.id]) }));
    return Object.freeze({
      contractVersion: schedulerQueryContractVersion,
      total: rows.length,
      eligible: rows.filter(row => row.eligible).length,
      excluded: rows.filter(row => !row.eligible).length,
      active: rows.reduce((sum, row) => sum + row.active, 0),
      accounts: Object.freeze(rows),
    });
  }
}
