export const recoveryDecisionContractVersion = 'grok-pool-recovery-decision/v1';
const TRANSIENT = new Set(['timeout', 'network', 'upstream-server', 'malformed-stream']); const MIGRATABLE = new Set(['authorization', 'ownership', 'quota-exhausted']);
const KNOWN = new Set(['authorization', 'ownership', 'quota-exhausted', 'rate-limit-or-exhaustion', 'timeout', 'network', 'upstream-server', 'malformed-stream', 'cancellation', 'client-disconnect']);
const immutable = value => Object.freeze(value);

export function decideRecovery(input) {
  const facts = { failureClass: input.failureClass ?? 'unknown', outputBoundary: input.outputBoundary ?? 'unknown', replaySafety: input.replaySafety ?? 'unknown', contextQuality: input.contextQuality ?? 'unknown', ownershipQuality: input.ownershipQuality ?? 'unknown', sideEffectState: input.sideEffectState ?? 'unknown', attemptCount: input.attemptCount ?? 0, maxAttempts: input.maxAttempts ?? 0, sourceEligible: input.sourceEligible === true, targetEligible: input.targetEligible === true, probeEligible: input.probeEligible === true };
  const result = (action, reasonCode, automatic = false) => immutable({ contractVersion: recoveryDecisionContractVersion, action, reasonCode, automatic, ...facts });
  if (!KNOWN.has(facts.failureClass)) return result('terminal', 'failure-unclassified');
  if (facts.outputBoundary === 'complete') return result('no-retry', 'terminal-output-observed');
  if (['cancellation', 'client-disconnect'].includes(facts.failureClass)) return result('no-retry', facts.failureClass);
  if (facts.outputBoundary === 'partial-output') return result('terminal', 'client-output-started');
  if (facts.outputBoundary === 'side-effect' || ['possible', 'observed'].includes(facts.sideEffectState)) return result('manual-action', 'side-effect-not-replayable');
  if (facts.outputBoundary !== 'no-output' || facts.sideEffectState !== 'none') return result('terminal', 'output-or-side-effect-unknown');
  if (facts.attemptCount >= facts.maxAttempts || facts.maxAttempts < 1) return result('terminal', 'attempt-limit');
  if (facts.replaySafety !== 'proven-safe') return result('manual-action', 'replay-safety-unproven');
  if (facts.contextQuality !== 'complete-cumulative-text-no-compaction') return result('manual-action', 'context-incomplete');
  if (facts.failureClass === 'rate-limit-or-exhaustion') return facts.probeEligible ? result('recovery-probe', 'ambiguous-capacity-probe', true) : result('no-retry', 'ambiguous-capacity');
  if (MIGRATABLE.has(facts.failureClass)) {
    if (facts.ownershipQuality !== 'portable') return result('manual-action', 'ownership-not-portable');
    if (!facts.targetEligible) return result('no-retry', 'migration-target-unavailable');
    return result('propose-migration', `migrate-${facts.failureClass}`, true);
  }
  if (TRANSIENT.has(facts.failureClass)) {
    if (!facts.sourceEligible) return result('no-retry', 'source-account-unavailable');
    return result('retry-same-account', `retry-${facts.failureClass}`, true);
  }
  return result('terminal', 'unsupported-recovery-cell');
}
