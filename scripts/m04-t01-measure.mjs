import { performance } from 'node:perf_hooks';
import { SchedulerPolicy } from '../src/scheduling/policy.mjs';

const input = index => ({ account: { id: `acct-${String(index).padStart(5, '0')}`, administrative_state: 'enabled', authorization_state: 'authorized', health_state: 'healthy', priority: 0, weight: index % 7 + 1 }, capabilities: ['chat'], capacity: { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh' }, active: index % 5, limit: 10, recoveryEligible: true });
const large = Array.from({ length: 10000 }, (_, index) => input(index)); const policy = new SchedulerPolicy({ seed: 'm04-measure' }); const timings = [];
for (let iteration = 0; iteration < 110; iteration += 1) { const started = performance.now(); policy.select(large); const elapsed = performance.now() - started; if (iteration >= 10) timings.push(elapsed); }
timings.sort((a, b) => a - b); const percentile = value => timings[Math.ceil(timings.length * value) - 1];
const fairness = new SchedulerPolicy({ seed: 'm04-fairness' }); const weighted = [1, 2, 7].map((weight, index) => ({ ...input(index), account: { ...input(index).account, weight }, active: 0 })); const counts = Object.fromEntries(weighted.map(item => [item.account.id, 0]));
for (let iteration = 0; iteration < 100000; iteration += 1) counts[fairness.select(weighted).selectedAccountId] += 1;
const shares = Object.fromEntries(Object.entries(counts).map(([id, count]) => [id, count / 100000]));
process.stdout.write(`${JSON.stringify({ contractVersion: 'grok-pool-m04-measure/v1', accountCount: large.length, selectionSamples: timings.length, latencyMs: { p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: timings.at(-1) }, thresholdMs: { p99: 50 }, fairness: { selections: 100000, weights: [1, 2, 7], counts, shares, absoluteErrorThreshold: 0.005 } }, null, 2)}\n`);
