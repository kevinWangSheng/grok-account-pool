import { performance } from 'node:perf_hooks';

import { validatePoolPolicy } from '../src/scheduling/pool-policy.mjs';
import { SchedulerPolicy } from '../src/scheduling/policy.mjs';

const percentile = (samples, value) => samples[Math.ceil(samples.length * value) - 1];
const accountId = index => `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
const input = (index, overrides = {}) => ({
  account: {
    id: overrides.id ?? accountId(index),
    administrative_state: 'enabled', authorization_state: 'authorized', health_state: 'healthy',
    priority: overrides.priority ?? 0, weight: overrides.weight ?? index % 7 + 1,
  },
  capabilities: ['chat'],
  capacity: overrides.capacity ?? { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh' },
  active: overrides.active ?? index % 5, limit: overrides.limit ?? 10, recoveryEligible: true,
});

const weightedIds = [accountId(0), accountId(1), accountId(2)];
const validation = validatePoolPolicy({
  fairness: { seed: 'm04-t03-measure' },
  capacity: { multipliers: { estimated: 0.5, unknown: 0.1 } },
  accountOverrides: {
    [weightedIds[0]]: { weight: 1 },
    [weightedIds[1]]: { weight: 2 },
    [weightedIds[2]]: { weight: 7 },
  },
});
if (!validation.valid) throw new Error(`measurement policy invalid: ${JSON.stringify(validation.errors)}`);

const configuredPolicy = () => new SchedulerPolicy({
  seed: validation.policy.fairness.seed,
  capacityMultipliers: validation.policy.capacity.multipliers,
  excludedCapacityClasses: validation.policy.capacity.excludedClasses,
});
const applyOverrides = item => {
  const override = validation.policy.accountOverrides[item.account.id] ?? {};
  return { ...item, account: { ...item.account, priority: override.priority ?? item.account.priority, weight: override.weight ?? item.account.weight } };
};

const accountCountMatrix = {};
for (const count of [0, 1, 2, 10, 100, 10000]) {
  const decision = configuredPolicy().select(Array.from({ length: count }, (_, index) => applyOverrides(input(index))));
  accountCountMatrix[count] = { evaluated: decision.evaluatedCount, selected: decision.selectedAccountId !== null };
}

const large = Array.from({ length: 10000 }, (_, index) => applyOverrides(input(index)));
const latencyPolicy = configuredPolicy();
const latencySamples = [];
for (let iteration = 0; iteration < 110; iteration += 1) {
  const started = performance.now();
  latencyPolicy.select(large);
  const elapsed = performance.now() - started;
  if (iteration >= 10) latencySamples.push(elapsed);
}
latencySamples.sort((a, b) => a - b);

const fairnessPolicy = configuredPolicy();
const weighted = [1, 2, 7].map((weight, index) => applyOverrides(input(index, { weight, active: 0 })));
const counts = Object.fromEntries(weightedIds.map(id => [id, 0]));
for (let iteration = 0; iteration < 100000; iteration += 1) counts[fairnessPolicy.select(weighted).selectedAccountId] += 1;
const expectedShares = Object.fromEntries(weightedIds.map((id, index) => [id, [0.1, 0.2, 0.7][index]]));
const observedShares = Object.fromEntries(weightedIds.map(id => [id, counts[id] / 100000]));
const absoluteErrors = Object.fromEntries(weightedIds.map(id => [id, Math.abs(observedShares[id] - expectedShares[id])]));

const report = {
  contractVersion: 'grok-pool-m04-t03-measure/v1',
  policyContract: validation.policy.contract,
  configuredPolicyHash: validation.contentHash,
  accountCountMatrix,
  latency: {
    candidates: large.length, warmups: 10, samples: latencySamples.length,
    p50Ms: percentile(latencySamples, 0.5), p95Ms: percentile(latencySamples, 0.95),
    p99Ms: percentile(latencySamples, 0.99), maxMs: latencySamples.at(-1), p99ThresholdMs: 50,
  },
  fairness: {
    selections: 100000, weights: [1, 2, 7], counts, expectedShares, observedShares,
    absoluteErrors, absoluteErrorThreshold: 0.005,
  },
};
report.pass = {
  accountCounts: Object.entries(report.accountCountMatrix).every(([count, result]) => result.evaluated === Number(count) && result.selected === (Number(count) > 0)),
  latency: report.latency.p99Ms <= report.latency.p99ThresholdMs,
  fairness: Object.values(absoluteErrors).every(error => error <= report.fairness.absoluteErrorThreshold),
};
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (!Object.values(report.pass).every(Boolean)) process.exitCode = 1;
