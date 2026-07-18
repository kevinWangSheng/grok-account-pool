import assert from 'node:assert/strict';
import test from 'node:test';
import { decideRecovery } from '../src/recovery/decision-engine.mjs';

const safe = { outputBoundary: 'no-output', replaySafety: 'proven-safe', contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'portable', sideEffectState: 'none', attemptCount: 0, maxAttempts: 2, sourceEligible: true, targetEligible: true, probeEligible: true };

test('typed failures remain distinct across accepted safe recovery cells', () => {
  const expected = { authorization: 'propose-migration', ownership: 'propose-migration', 'quota-exhausted': 'propose-migration', 'rate-limit-or-exhaustion': 'recovery-probe', timeout: 'retry-same-account', network: 'retry-same-account', 'upstream-server': 'retry-same-account', 'malformed-stream': 'retry-same-account', cancellation: 'no-retry', 'client-disconnect': 'no-retry' };
  for (const [failureClass, action] of Object.entries(expected)) assert.equal(decideRecovery({ ...safe, failureClass }).action, action, failureClass);
});

test('partial output side effects unknowns incomplete context ownership and attempts always fail closed', () => {
  const mutations = [
    [{ outputBoundary: 'partial-output' }, 'terminal'], [{ outputBoundary: 'side-effect' }, 'manual-action'], [{ sideEffectState: 'possible' }, 'manual-action'], [{ sideEffectState: 'observed' }, 'manual-action'], [{ sideEffectState: 'unknown' }, 'terminal'], [{ outputBoundary: 'unknown' }, 'terminal'], [{ replaySafety: 'unknown' }, 'manual-action'], [{ replaySafety: 'unsafe' }, 'manual-action'], [{ contextQuality: 'incomplete' }, 'manual-action'], [{ contextQuality: 'compacted' }, 'manual-action'], [{ ownershipQuality: 'unknown' }, 'manual-action'], [{ attemptCount: 2 }, 'terminal'], [{ maxAttempts: 0 }, 'terminal'], [{ failureClass: 'new-failure' }, 'terminal'],
  ];
  for (const [mutation, action] of mutations) assert.equal(decideRecovery({ ...safe, failureClass: 'authorization', ...mutation }).action, action, JSON.stringify(mutation));
});

test('full Cartesian decision matrix never automatically replays unsafe output or side effects', () => {
  let checked = 0; const failures = ['authorization', 'ownership', 'quota-exhausted', 'rate-limit-or-exhaustion', 'timeout', 'network', 'upstream-server', 'malformed-stream', 'cancellation', 'client-disconnect', 'unknown']; const outputs = ['unknown', 'no-output', 'partial-output', 'side-effect', 'complete']; const replay = ['unknown', 'proven-safe', 'unsafe']; const contexts = ['unknown', 'complete-cumulative-text-no-compaction', 'incomplete', 'compacted', 'upstream-only']; const ownership = ['unknown', 'portable', 'non-portable']; const effects = ['unknown', 'none', 'possible', 'observed'];
  for (const failureClass of failures) for (const outputBoundary of outputs) for (const replaySafety of replay) for (const contextQuality of contexts) for (const ownershipQuality of ownership) for (const sideEffectState of effects) { const decision = decideRecovery({ ...safe, failureClass, outputBoundary, replaySafety, contextQuality, ownershipQuality, sideEffectState }); if (decision.automatic) { assert.equal(outputBoundary, 'no-output'); assert.equal(sideEffectState, 'none'); assert.equal(replaySafety, 'proven-safe'); assert.equal(contextQuality, 'complete-cumulative-text-no-compaction'); } checked += 1; }
  assert.equal(checked, failures.length * outputs.length * replay.length * contexts.length * ownership.length * effects.length);
});
