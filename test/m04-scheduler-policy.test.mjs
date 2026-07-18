import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test from 'node:test';

import { SchedulerPolicy } from '../src/scheduling/policy.mjs';

function input(index, overrides = {}) {
  return { account: { id: `acct-${String(index).padStart(5, '0')}`, administrative_state: 'enabled', authorization_state: 'authorized', health_state: 'healthy', priority: 0, weight: 1, ...(overrides.account ?? {}) }, capabilities: ['chat', 'tools'], capacity: { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh', ...(overrides.capacity ?? {}) }, active: 0, limit: 10, recoveryEligible: true, ...Object.fromEntries(Object.entries(overrides).filter(([key]) => !['account', 'capacity'].includes(key))) };
}

test('candidate truth table records every exclusion and treats uncertain capacity conservatively', () => {
  const policy = new SchedulerPolicy(); const cases = [
    [input(1, { account: { administrative_state: 'disabled' } }), 'administrative-disabled'],
    [input(2, { account: { authorization_state: 'reauthorization-required' } }), 'authorization-reauthorization-required'],
    [input(3, { account: { health_state: 'cooldown' } }), 'health-cooldown'],
    [input(4, { capabilities: ['chat'] }), 'capability-missing'],
    [input(5, { capacity: { capacityClass: 'quota-exhausted' } }), 'capacity-quota-exhausted'],
    [input(6, { active: 10, limit: 10 }), 'account-concurrency-full'],
    [input(7, { recoveryEligible: false }), 'recovery-ineligible'],
  ];
  for (const [candidate, reason] of cases) { const result = policy.candidates([candidate], { requiredCapabilities: reason === 'capability-missing' ? ['tools'] : [], recovery: reason === 'recovery-ineligible' }); assert.equal(result.exclusions[0].reasons.includes(reason), true, reason); }
  for (const [quality, freshness] of [['unknown', 'unknown'], ['estimated', 'fresh'], ['authoritative', 'stale']]) { const result = policy.candidates([input(8, { capacity: { capacityClass: 'available', quality, freshness } })]); assert.equal(result.candidates.length, 1); assert.notEqual(result.candidates[0].capacityTreatment, 'available-authoritative'); assert.ok(result.candidates[0].effectiveWeight < 1); }
});

test('manual and recovery selection never bypass normal eligibility or migration constraints', () => {
  const policy = new SchedulerPolicy(); const inputs = [input(1), input(2, { recoveryEligible: false }), input(3, { account: { authorization_state: 'revoked' } })];
  assert.equal(policy.select(inputs, { manualAccountId: 'acct-00002' }).selectedAccountId, 'acct-00002');
  assert.equal(policy.select(inputs, { manualAccountId: 'acct-00003' }).selectedAccountId, null);
  assert.equal(policy.select(inputs, { manualAccountId: 'acct-00002', recovery: true }).selectedAccountId, null);
  assert.equal(policy.select(inputs, { recovery: true }).selectedAccountId, 'acct-00001');
});

test('selection is permutation-independent for identical seed and restored service state', () => {
  const inputs = Array.from({ length: 100 }, (_, index) => input(index, { account: { weight: index % 5 + 1 }, active: index % 3 })); const reversed = [...inputs].reverse();
  const first = new SchedulerPolicy({ seed: 'permutation-seed' }); const second = new SchedulerPolicy({ seed: 'permutation-seed' });
  for (let iteration = 0; iteration < 1000; iteration += 1) assert.equal(first.select(inputs).selectedAccountId, second.select(reversed).selectedAccountId);
  const restored = new SchedulerPolicy({ seed: 'permutation-seed' }); restored.restore(first.snapshot()); assert.equal(restored.select(inputs).selectedAccountId, first.select(reversed).selectedAccountId);
});

test('priority is strict while weight capacity and load control fairness within a tier', () => {
  const priority = new SchedulerPolicy(); assert.equal(priority.select([input(1), input(2, { account: { priority: 1, weight: 0.1 } })]).selectedAccountId, 'acct-00002');
  const policy = new SchedulerPolicy({ seed: 'fairness' }); const inputs = [input(1, { account: { weight: 1 } }), input(2, { account: { weight: 2 } }), input(3, { account: { weight: 7 } })]; const counts = new Map(inputs.map(item => [item.account.id, 0])); const last = new Map(); const maxGap = new Map(inputs.map(item => [item.account.id, 0]));
  for (let iteration = 0; iteration < 100000; iteration += 1) { const id = policy.select(inputs).selectedAccountId; counts.set(id, counts.get(id) + 1); if (last.has(id)) maxGap.set(id, Math.max(maxGap.get(id), iteration - last.get(id))); last.set(id, iteration); }
  for (const [index, expected] of [0.1, 0.2, 0.7].entries()) assert.ok(Math.abs(counts.get(inputs[index].account.id) / 100000 - expected) <= 0.005);
  assert.ok(maxGap.get('acct-00001') <= 11); assert.ok(maxGap.get('acct-00002') <= 6); assert.ok(maxGap.get('acct-00003') <= 3);
  const loaded = new SchedulerPolicy({ seed: 'load' }); const loadCounts = { light: 0, heavy: 0 }; const loadInputs = [input(10, { active: 0, limit: 10 }), input(11, { active: 9, limit: 10 })]; for (let i = 0; i < 1100; i += 1) loadCounts[loaded.select(loadInputs).selectedAccountId === 'acct-00010' ? 'light' : 'heavy'] += 1; assert.ok(loadCounts.light >= 990);
});

test('account-count matrix has no slots and 10,000-account selection stays under declared p99', () => {
  for (const count of [0, 1, 2, 10, 100]) { const result = new SchedulerPolicy({ seed: `count-${count}` }).select(Array.from({ length: count }, (_, index) => input(index))); assert.equal(result.evaluatedCount, count); assert.equal(result.selectedAccountId === null, count === 0); }
  const large = Array.from({ length: 10000 }, (_, index) => input(index, { account: { weight: index % 7 + 1 }, active: index % 5 })); const policy = new SchedulerPolicy({ seed: 'large' }); const samples = [];
  for (let iteration = 0; iteration < 110; iteration += 1) { const started = performance.now(); const result = policy.select(large); const elapsed = performance.now() - started; if (iteration >= 10) samples.push(elapsed); assert.notEqual(result.selectedAccountId, null); }
  samples.sort((a, b) => a - b); const p99 = samples[Math.ceil(samples.length * 0.99) - 1]; assert.ok(p99 <= 50, `p99 ${p99} ms`);
});
