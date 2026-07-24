// Aggregate Pool decision analytics (M04-T03). Every figure is computed from the immutable
// scheduler_decisions / scheduler_candidate_evaluations / scheduler_admissions records; nothing
// is recomputed from live account state, so analytics always reflect what was decided. Outputs
// carry account UUID pseudonyms only — labels and upstream identities are never read.
export const poolDecisionAnalyticsContractVersion = 'grok-pool-decision-analytics/v1';

export class PoolDecisionAnalyticsError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'PoolDecisionAnalyticsError'; this.code = code; this.details = Object.freeze({ ...details }); }
}

function range({ observedFrom = null, observedTo = null } = {}) {
  for (const [value, field] of [[observedFrom, 'observedFrom'], [observedTo, 'observedTo']]) {
    if (value !== null && (typeof value !== 'string' || !Number.isFinite(Date.parse(value)))) throw new PoolDecisionAnalyticsError('analytics-range-invalid', 'analytics time range is invalid', { field });
  }
  return { from: observedFrom, to: observedTo };
}

export class PoolDecisionAnalytics {
  constructor({ store } = {}) {
    if (!store) throw new PoolDecisionAnalyticsError('analytics-store-required', 'decision analytics store is required');
    this.store = store;
  }

  // Full per-decision explanation for one admission: policy version, selected account, reason,
  // and every candidate evaluation (inclusion/exclusion reasons, configured/effective weight,
  // capacity treatment, load) exactly as recorded in the admission transaction.
  decisionDetail(admissionId) {
    const decision = this.store.getSchedulerDecision(admissionId);
    if (!decision) throw new PoolDecisionAnalyticsError('decision-missing', 'scheduler decision does not exist', { admissionId });
    return Object.freeze({ contractVersion: poolDecisionAnalyticsContractVersion, ...decision });
  }

  recentDecisions({ limit = 100, afterCreatedAt = '', afterAdmissionId = '' } = {}) {
    return Object.freeze({
      contractVersion: poolDecisionAnalyticsContractVersion,
      decisions: this.store.listSchedulerDecisions({ limit, afterCreatedAt, afterAdmissionId }),
    });
  }

  // Distribution/fairness, exclusion, load and migration-decision aggregates over the
  // immutable decision records in the requested observation window.
  distribution({ observedFrom = null, observedTo = null } = {}) {
    const { from, to } = range({ observedFrom, observedTo });
    const selections = this.store.schedulerSelectionDistribution({ from, to });
    const totalSelections = selections.reduce((sum, row) => sum + row.selections, 0);
    const reasonHistogram = this.store.schedulerDecisionReasonHistogram({ from, to });
    const policyHistogram = this.store.schedulerDecisionPolicyHistogram({ from, to });
    const evaluationHistograms = this.store.schedulerEvaluationHistograms({ from, to });
    const evaluationLoad = this.store.schedulerEvaluationLoad({ from, to });
    const admissionStates = this.store.schedulerAdmissionStateCounts({ from, to });
    const migrationDecisions = reasonHistogram.find(row => row.reason_code === 'cooldown-migration')?.count ?? 0;
    return Object.freeze({
      contractVersion: poolDecisionAnalyticsContractVersion,
      window: Object.freeze({ observedFrom: from, observedTo: to }),
      totals: Object.freeze({
        decisions: reasonHistogram.reduce((sum, row) => sum + row.count, 0),
        selections: totalSelections,
        migrationDecisions,
      }),
      selectionsByAccount: Object.freeze(selections.map(row => Object.freeze({
        accountId: row.account_id,
        selections: row.selections,
        share: totalSelections ? row.selections / totalSelections : 0,
      }))),
      decisionsByReason: Object.freeze(Object.fromEntries(reasonHistogram.map(row => [row.reason_code, row.count]))),
      decisionsByPolicyVersion: Object.freeze(Object.fromEntries(policyHistogram.map(row => [row.policy_version, row.count]))),
      exclusionsByReason: evaluationHistograms.exclusionReasons,
      evaluationsByCapacityTreatment: Object.freeze(Object.fromEntries(evaluationHistograms.capacityTreatment.map(row => [row.capacity_treatment, row.count]))),
      load: evaluationLoad,
      admissionsByState: Object.freeze(Object.fromEntries(admissionStates.map(row => [row.state, row.count]))),
    });
  }

  // Recomputes the aggregates through independent query paths over the same immutable
  // records and reports whether every figure reconciles exactly.
  reconcile({ observedFrom = null, observedTo = null } = {}) {
    const { from, to } = range({ observedFrom, observedTo });
    const aggregate = this.distribution({ observedFrom: from, observedTo: to });
    const independent = this.store.schedulerDecisionReconciliation({ from, to });
    const checks = [];
    const check = (name, expected, observed) => checks.push(Object.freeze({ name, expected, observed, equal: expected === observed }));
    check('decision-count', aggregate.totals.decisions, independent.decisions);
    check('included-evaluations', independent.sumCandidates, independent.evaluationsIncluded);
    check('excluded-evaluations', independent.sumExcluded, independent.evaluationsExcluded);
    check('exclusion-reason-occurrences', Object.values(aggregate.exclusionsByReason).reduce((sum, count) => sum + count, 0), independent.exclusionReasonOccurrences);
    check('load-evaluation-count', aggregate.load.evaluations, independent.loadEvaluations);
    check('load-active-sum', aggregate.load.activeSum, independent.loadActiveSum);
    check('load-maximum-active', aggregate.load.maximumActive, independent.loadMaximumActive);
    check('load-finite-limit-count', aggregate.load.finiteLimitEvaluations, independent.loadFiniteLimitEvaluations);
    check('load-at-limit-count', aggregate.load.atOrOverLimitEvaluations, independent.loadAtOrOverLimitEvaluations);
    const aggregateSelections = new Map(aggregate.selectionsByAccount.map(row => [row.accountId, row.selections]));
    const independentSelections = new Map(independent.selectionsByAdmissionAccount.map(row => [row.account_id, row.selections]));
    const selectionKeys = new Set([...aggregateSelections.keys(), ...independentSelections.keys()]);
    check('selection-accounts', [...selectionKeys].every(key => (aggregateSelections.get(key) ?? 0) === (independentSelections.get(key) ?? 0)), true);
    check('selection-total', aggregate.totals.selections, [...independentSelections.values()].reduce((sum, count) => sum + count, 0));
    return Object.freeze({
      contractVersion: poolDecisionAnalyticsContractVersion,
      window: aggregate.window,
      reconciled: checks.every(item => item.equal),
      checks: Object.freeze(checks),
    });
  }
}
