import assert from 'node:assert/strict';
import test from 'node:test';

import { SchedulerPolicy } from '../src/scheduling/policy.mjs';

const admins = ['enabled', 'disabled', 'draining', 'removed']; const authorizations = ['unknown', 'authorized', 'refreshing', 'reauthorization-required', 'invalid', 'revoked']; const health = ['unknown', 'healthy', 'degraded', 'cooldown', 'unavailable']; const capacities = ['available', 'quota-exhausted', 'rate-limit-or-exhaustion', 'concurrency-limited', 'authorization-invalid', 'plan-restricted', 'upstream-overload', 'unknown'];

test('M04 verifier independently enumerates every lifecycle and capacity eligibility product', () => {
  const policy = new SchedulerPolicy(); let checked = 0;
  for (const administrative_state of admins) for (const authorization_state of authorizations) for (const health_state of health) for (const capacityClass of capacities) {
    const candidate = { account: { id: `candidate-${checked}`, administrative_state, authorization_state, health_state, priority: 0, weight: 1 }, capabilities: ['chat'], capacity: { capacityClass, quality: capacityClass === 'available' ? 'authoritative' : 'unknown', freshness: capacityClass === 'available' ? 'fresh' : 'unknown' }, active: 0, limit: 1, recoveryEligible: true };
    const observed = policy.candidates([candidate]); const expected = administrative_state === 'enabled' && authorization_state === 'authorized' && ['healthy', 'degraded'].includes(health_state) && !['quota-exhausted', 'rate-limit-or-exhaustion', 'concurrency-limited', 'authorization-invalid', 'plan-restricted', 'upstream-overload'].includes(capacityClass);
    assert.equal(observed.candidates.length === 1, expected, `${administrative_state}/${authorization_state}/${health_state}/${capacityClass}`); checked += 1;
  }
  assert.equal(checked, admins.length * authorizations.length * health.length * capacities.length);
});

test('M04 verifier independently recomputes weighted shares and permutation history', () => {
  const make = (id, weight) => ({ account: { id, administrative_state: 'enabled', authorization_state: 'authorized', health_state: 'healthy', priority: 0, weight }, capabilities: [], capacity: { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh' }, active: 0, limit: 10, recoveryEligible: true }); const inputs = [make('a', 1), make('b', 3), make('c', 6)];
  const forward = new SchedulerPolicy({ seed: 'independent' }); const reverse = new SchedulerPolicy({ seed: 'independent' }); const counts = { a: 0, b: 0, c: 0 };
  for (let index = 0; index < 10000; index += 1) { const selected = forward.select(inputs).selectedAccountId; counts[selected] += 1; assert.equal(selected, reverse.select([...inputs].reverse()).selectedAccountId); }
  assert.deepEqual(counts, { a: 1000, b: 3000, c: 6000 });
});
