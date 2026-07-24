import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';

import { PoolDecisionAnalytics } from '../src/scheduling/decision-analytics.mjs';
import { ACCEPTED_CAPACITY_MULTIPLIERS, ACCEPTED_EXCLUDED_CAPACITY_CLASSES, defaultPoolPolicy, poolPolicyContentHash, validatePoolPolicy } from '../src/scheduling/pool-policy.mjs';
import { PoolPolicyService } from '../src/scheduling/pool-policy-service.mjs';
import { SchedulerPolicy } from '../src/scheduling/policy.mjs';
import { SchedulerService } from '../src/scheduling/service.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const FIXED = Date.parse('2026-07-18T12:00:00.000Z');
const key = () => `test-key-${crypto.randomUUID()}`;

async function fixture(t, { accountCount = 2, clock = { value: FIXED }, config = {}, activate = null } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-pool-policy-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dataDir = path.join(root, 'data');
  const store = await Phase2Store.open({ dataDir, now: () => new Date(clock.value) });
  const accounts = Array.from({ length: accountCount }, (_, index) => store.createAccount({
    id: crypto.randomUUID(),
    upstreamIdentityHash: crypto.createHash('sha256').update(`pool-policy-account-${index}`).digest('hex'),
    label: `operator-${index}@example.com`,
    authorizationState: 'authorized', healthState: 'healthy', weight: 1,
    at: new Date(clock.value).toISOString(),
  }));
  const policyService = new PoolPolicyService({ store, now: () => new Date(clock.value) });
  const service = new SchedulerService({ store, poolPolicyService: policyService, pollIntervalMs: 1, now: () => new Date(clock.value), ...config });
  const analytics = new PoolDecisionAnalytics({ store });
  const inputs = (overrides = {}) => accounts.map(account => ({
    account: store.getAccount(account.id),
    capabilities: ['chat', 'tools'],
    capacity: overrides.capacity?.(account.id) ?? { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh' },
    active: store.schedulerActiveCount(account.id),
    limit: 4096,
    recoveryEligible: true,
  }));
  const conversation = () => { const id = crypto.randomUUID(); store.createConversation({ id, clientId: crypto.randomUUID(), at: new Date(clock.value).toISOString() }); return id; };
  let activated = null;
  if (activate) activated = policyService.activate({ draft: activate, expectedActivationSequence: 0, actor: 'test-operator', reason: 'fixture activation', idempotencyKey: key() });
  return { root, dataDir, store, accounts, policyService, service, analytics, inputs, conversation, clock, activated };
}

// --- Schema, defaults, validation ------------------------------------------------

test('defaults reproduce the accepted M04-V01 policy and validation is deterministic', () => {
  const defaults = defaultPoolPolicy();
  assert.deepEqual(defaults.concurrency, { perAccountLimit: 4, globalLimit: 32, maxQueued: 256, queueTimeoutMs: 30000 });
  assert.deepEqual(defaults.health, { circuitThreshold: 3, baseCooldownMs: 1000, maxCooldownMs: 60000 });
  assert.deepEqual(defaults.capacity.multipliers, ACCEPTED_CAPACITY_MULTIPLIERS);
  assert.deepEqual(defaults.capacity.excludedClasses, ACCEPTED_EXCLUDED_CAPACITY_CLASSES);
  assert.deepEqual(defaults.affinity, { sticky: true, drainPreservesBindings: true, cooldownMigration: true });
  const first = validatePoolPolicy({});
  const second = validatePoolPolicy({ contract: 'grok-pool-policy/v1', concurrency: { globalLimit: 32, maxQueued: 256, perAccountLimit: 4, queueTimeoutMs: 30000 } });
  assert.equal(first.valid, true); assert.equal(second.valid, true);
  assert.deepEqual(first.policy, defaults);
  assert.deepEqual(second.policy, first.policy);
  assert.equal(first.contentHash, second.contentHash);
  assert.equal(first.contentHash, poolPolicyContentHash(defaults));
  assert.equal(validatePoolPolicy({ fairness: { seed: 'alpha' } }).contentHash === validatePoolPolicy({ fairness: { seed: 'beta' } }).contentHash, false);
});

test('unknown fields, out-of-bounds values and conflicts return field-level reasons', () => {
  const cases = [
    [{ unknown: 1 }, 'unknown'],
    [{ contract: 'grok-pool-policy/v0' }, 'contract'],
    [{ concurrency: { perAccountLimit: 0 } }, 'concurrency.perAccountLimit'],
    [{ concurrency: { perAccountLimit: 4097 } }, 'concurrency.perAccountLimit'],
    [{ concurrency: { globalLimit: 0 } }, 'concurrency.globalLimit'],
    [{ concurrency: { maxQueued: 100001 } }, 'concurrency.maxQueued'],
    [{ concurrency: { queueTimeoutMs: 99 } }, 'concurrency.queueTimeoutMs'],
    [{ concurrency: { perAccountLimit: 64, globalLimit: 32 } }, 'concurrency.perAccountLimit'],
    [{ concurrency: { bogus: 1 } }, 'concurrency.bogus'],
    [{ health: { circuitThreshold: 0 } }, 'health.circuitThreshold'],
    [{ health: { baseCooldownMs: 2000, maxCooldownMs: 1000 } }, 'health.baseCooldownMs'],
    [{ capacity: { multipliers: { authoritative: 0.9 } } }, 'capacity.multipliers.authoritative'],
    [{ capacity: { multipliers: { estimated: 0.9 } } }, 'capacity.multipliers'],
    [{ capacity: { multipliers: { unknown: 0 } } }, 'capacity.multipliers.unknown'],
    [{ capacity: { multipliers: { bogus: 0.5 } } }, 'capacity.multipliers.bogus'],
    [{ capacity: { excludedClasses: ['quota-exhausted'] } }, 'capacity.excludedClasses'],
    [{ capacity: { excludedClasses: [...ACCEPTED_EXCLUDED_CAPACITY_CLASSES, 'available'] } }, 'capacity.excludedClasses'],
    [{ capacity: { excludedClasses: [...ACCEPTED_EXCLUDED_CAPACITY_CLASSES, 'bogus'] } }, 'capacity.excludedClasses'],
    [{ affinity: { sticky: false } }, 'affinity.sticky'],
    [{ affinity: { drainPreservesBindings: false } }, 'affinity.drainPreservesBindings'],
    [{ fairness: { seed: '' } }, 'fairness.seed'],
    [{ accountOverrides: { 'not-a-uuid': { weight: 2 } } }, 'accountOverrides.not-a-uuid'],
  ];
  for (const [draft, field] of cases) {
    const result = validatePoolPolicy(draft);
    assert.equal(result.valid, false, JSON.stringify(draft));
    assert.equal(result.policy, null);
    assert.ok(result.errors.some(error => error.field === field), `${field} in ${JSON.stringify(result.errors)}`);
    for (const error of result.errors) { assert.equal(typeof error.code, 'string'); assert.equal(typeof error.reason, 'string'); }
  }
  const accountId = crypto.randomUUID();
  for (const [override, field] of [
    [{ weight: 0 }, 'weight'], [{ weight: -1 }, 'weight'], [{ weight: 1001 }, 'weight'], [{ weight: Number.NaN }, 'weight'],
    [{ priority: -1001 }, 'priority'], [{ priority: 1.5 }, 'priority'],
    [{ perAccountLimit: 0 }, 'perAccountLimit'], [{ bogus: 1 }, 'bogus'],
  ]) {
    const result = validatePoolPolicy({ accountOverrides: { [accountId]: override } });
    assert.equal(result.valid, false, JSON.stringify(override));
    assert.ok(result.errors.some(error => error.field === `accountOverrides.${accountId}.${field}`), `${field}: ${JSON.stringify(result.errors)}`);
  }
  assert.equal(validatePoolPolicy({ accountOverrides: { [accountId]: { perAccountLimit: 64 }, }, concurrency: { globalLimit: 32 } }).valid, false);
  assert.equal(validatePoolPolicy({ accountOverrides: { [accountId]: {} } }).valid, false);
  assert.equal(validatePoolPolicy('nope').valid, false);
  assert.equal(validatePoolPolicy(null).valid, false);
});

test('valid drafts normalize deterministically; unknown capacity exclusion is explicit', () => {
  const accountId = crypto.randomUUID().toUpperCase();
  const result = validatePoolPolicy({
    concurrency: { perAccountLimit: 2, globalLimit: 8, maxQueued: 4, queueTimeoutMs: 5000 },
    health: { circuitThreshold: 2, baseCooldownMs: 100, maxCooldownMs: 200 },
    capacity: { multipliers: { estimated: 0.5, unknown: 0.1 }, excludedClasses: [...ACCEPTED_EXCLUDED_CAPACITY_CLASSES, 'unknown'] },
    fairness: { seed: 'operator-seed' },
    accountOverrides: { [accountId]: { weight: 3, priority: 5, perAccountLimit: 2 } },
  });
  assert.equal(result.valid, true, JSON.stringify(result.errors));
  assert.equal(result.policy.capacity.unknownTreatment, 'excluded');
  assert.deepEqual(result.policy.capacity.multipliers, { authoritative: 1, derived: 0.8, estimated: 0.5, unknown: 0.1 });
  assert.deepEqual(result.policy.accountOverrides[accountId.toLowerCase()], { weight: 3, priority: 5, perAccountLimit: 2 });
  assert.equal(result.contentHash, validatePoolPolicy(JSON.parse(JSON.stringify(result.policy))).contentHash);
});

// --- Activation, conflict, rollback, idempotency, audit --------------------------

test('activate stores an immutable audited version and decisions record the active version', async t => {
  const fx = await fixture(t, { accountCount: 2, config: { perAccountLimit: 1, globalLimit: 2, maxQueued: 2, queueTimeoutMs: 1000 } });
  assert.equal(fx.policyService.active().source, 'default');
  const before = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'pre-activation', inputs: fx.inputs() });
  assert.match(before.decision.policyVersion, /grok-pool-policy\/v1\/default$/);
  fx.service.release(before.admission.id);

  const activated = fx.policyService.activate({
    draft: { concurrency: { perAccountLimit: 2, globalLimit: 8 }, fairness: { seed: 'operator' } },
    expectedActivationSequence: 0, actor: 'test-operator', reason: 'raise pool throughput', idempotencyKey: key(),
  });
  assert.equal(activated.replayed, false);
  assert.equal(activated.version.revision, 1);
  assert.equal(activated.version.operation, 'create');
  assert.equal(activated.version.actor, 'test-operator');
  assert.equal(activated.version.reason, 'raise pool throughput');
  assert.equal(activated.active.revision, 1);
  assert.equal(activated.active.activationSequence, 1);
  assert.equal(activated.active.source, 'stored');
  assert.deepEqual(fx.policyService.getVersion(activated.version.policy_id).content_hash, activated.version.content_hash);

  const audits = fx.store.listAuditForManagement({ action: 'pool-policy.activate' });
  assert.equal(audits.length, 1);
  assert.equal(JSON.parse(audits[0].payload_json).revision, 1);

  const after = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'post-activation', inputs: fx.inputs() });
  assert.match(after.decision.policyVersion, /grok-pool-policy\/v1\/r1$/);
  assert.equal(fx.store.getSchedulerDecision(after.admission.id).policy_version, after.decision.policyVersion);
  fx.service.release(after.admission.id);
  await fx.store.close();
});

test('activation revision preconditions, idempotent replay and immutable history hold', async t => {
  const fx = await fixture(t, { accountCount: 0 });
  const first = fx.policyService.activate({ draft: { fairness: { seed: 'one' } }, expectedActivationSequence: 0, actor: 'test-operator', reason: 'first', idempotencyKey: key() });
  assert.throws(
    () => fx.policyService.activate({ draft: { fairness: { seed: 'two' } }, expectedActivationSequence: 0, actor: 'test-operator', reason: 'stale', idempotencyKey: key() }),
    error => error.code === 'policy-revision-conflict' && error.details.expectedActivationSequence === 0);
  assert.throws(
    () => fx.policyService.rollback({ toPolicyId: first.version.policy_id, expectedActivationSequence: 99, actor: 'test-operator', reason: 'stale', idempotencyKey: key() }),
    error => error.code === 'policy-revision-conflict');
  assert.equal(fx.policyService.active().revision, 1);

  const idempotencyKey = key();
  const replayed = fx.policyService.activate({ draft: { fairness: { seed: 'two' } }, expectedActivationSequence: 1, actor: 'test-operator', reason: 'second', idempotencyKey });
  const replay = fx.policyService.activate({ draft: { fairness: { seed: 'two' } }, expectedActivationSequence: 1, actor: 'test-operator', reason: 'second', idempotencyKey });
  assert.equal(replay.replayed, true);
  assert.equal(replay.version.policy_id, replayed.version.policy_id);
  assert.equal(fx.policyService.listVersions().length, 2);
  assert.throws(
    () => fx.policyService.activate({ draft: { fairness: { seed: 'three' } }, expectedActivationSequence: 1, actor: 'test-operator', reason: 'reuse', idempotencyKey }),
    error => error.code === 'idempotency-conflict');

  assert.throws(
    () => fx.policyService.activate({ draft: { bogus: 1 }, expectedActivationSequence: 2, actor: 'test-operator', reason: 'invalid', idempotencyKey: key() }),
    error => error.code === 'policy-invalid' && error.details.fields.some(field => field.field === 'bogus'));
  assert.equal(fx.policyService.active().revision, 2);

  // Policy version rows are immutable at the storage layer.
  const update = () => fx.store.rawForVerification('SELECT policy_id FROM pool_policy_versions');
  assert.ok(update().length === 2);
  assert.throws(
    () => fx.store.rawForVerification("UPDATE pool_policy_versions SET reason='mutated'"),
    error => error.code === 'verification-read-only');
  await fx.store.close();
});

test('concurrent activations from one revision commit exactly one new version', async t => {
  const fx = await fixture(t, { accountCount: 0 });
  const attempts = await Promise.allSettled([
    Promise.resolve().then(() => fx.policyService.activate({ draft: { fairness: { seed: 'concurrent-a' } }, expectedActivationSequence: 0, actor: 'operator-a', reason: 'concurrent A', idempotencyKey: key() })),
    Promise.resolve().then(() => fx.policyService.activate({ draft: { fairness: { seed: 'concurrent-b' } }, expectedActivationSequence: 0, actor: 'operator-b', reason: 'concurrent B', idempotencyKey: key() })),
  ]);
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  const rejected = attempts.find(result => result.status === 'rejected');
  assert.equal(rejected.reason.code, 'policy-revision-conflict');
  assert.equal(fx.policyService.active().activationSequence, 1);
  assert.equal(fx.policyService.listVersions().length, 1);
  assert.equal(fx.policyService.listActivations().length, 1);
  await fx.store.close();
});

test('database triggers reject mutation and deletion of policy versions and activations', async t => {
  const fx = await fixture(t, { accountCount: 0 });
  fx.policyService.activate({ draft: { fairness: { seed: 'immutable' } }, expectedActivationSequence: 0, actor: 'test-operator', reason: 'immutable fixture', idempotencyKey: key() });
  await fx.store.close();
  const database = new DatabaseSync(path.join(fx.dataDir, 'phase2.sqlite'));
  t.after(() => database.close());
  assert.throws(() => database.exec("UPDATE pool_policy_versions SET reason='mutated'"), /pool-policy-immutable/);
  assert.throws(() => database.exec('DELETE FROM pool_policy_versions'), /pool-policy-immutable/);
  assert.throws(() => database.exec("UPDATE pool_policy_activations SET reason='mutated'"), /pool-policy-immutable/);
  assert.throws(() => database.exec('DELETE FROM pool_policy_activations'), /pool-policy-immutable/);
});

test('rollback derives a new auditable version without rewriting history', async t => {
  const fx = await fixture(t, { accountCount: 0 });
  const first = fx.policyService.activate({ draft: { concurrency: { perAccountLimit: 2, globalLimit: 8 } }, expectedActivationSequence: 0, actor: 'test-operator', reason: 'first', idempotencyKey: key() });
  fx.policyService.activate({ draft: { concurrency: { perAccountLimit: 3, globalLimit: 12 } }, expectedActivationSequence: 1, actor: 'test-operator', reason: 'second', idempotencyKey: key() });
  const rolled = fx.policyService.rollback({ toPolicyId: first.version.policy_id, expectedActivationSequence: 2, actor: 'test-operator', reason: 'second policy caused overload', idempotencyKey: key() });
  assert.equal(rolled.version.operation, 'rollback');
  assert.equal(rolled.version.source_policy_id, first.version.policy_id);
  assert.equal(rolled.version.revision, 3);
  assert.deepEqual(JSON.parse(rolled.version.policy_json), JSON.parse(first.version.policy_json));
  assert.equal(rolled.active.policy.concurrency.perAccountLimit, 2);
  assert.equal(rolled.active.revision, 3);
  assert.equal(rolled.active.activationSequence, 3);

  const versions = fx.policyService.listVersions();
  assert.deepEqual(versions.map(version => version.revision), [1, 2, 3]);
  assert.deepEqual(versions.map(version => version.operation), ['create', 'create', 'rollback']);
  // Rollback normalizes through the same deterministic validator, so the derived content
  // is byte-identical to the source version it was derived from.
  assert.equal(rolled.version.content_hash, first.version.content_hash);
  const activations = fx.policyService.listActivations();
  assert.deepEqual(activations.map(row => row.activation_sequence), [1, 2, 3]);
  assert.deepEqual(activations.map(row => row.expected_activation_sequence), [0, 1, 2]);
  const audits = fx.store.listAuditForManagement({ targetType: 'pool-policy' });
  assert.deepEqual(audits.map(row => row.action).sort(), ['pool-policy.activate', 'pool-policy.activate', 'pool-policy.rollback']);
  assert.deepEqual(audits.map(row => JSON.parse(row.payload_json).operation).sort(), ['create', 'create', 'rollback']);
  assert.throws(
    () => fx.policyService.rollback({ toPolicyId: 'r99-000000000000000000000000', expectedActivationSequence: 3, actor: 'test-operator', reason: 'missing', idempotencyKey: key() }),
    error => error.code === 'policy-version-missing');
  await fx.store.close();
});

// --- Restart and crash recovery ---------------------------------------------------

test('active policy, versions and activation audit survive restart; decisions keep recording it', async t => {
  const fx = await fixture(t, { accountCount: 2, config: { perAccountLimit: 1, globalLimit: 2, maxQueued: 2, queueTimeoutMs: 1000 } });
  fx.policyService.activate({ draft: { concurrency: { perAccountLimit: 2, globalLimit: 8 }, fairness: { seed: 'restart' } }, expectedActivationSequence: 0, actor: 'test-operator', reason: 'restart fixture', idempotencyKey: key() });
  const conversationId = fx.conversation();
  const admitted = fx.service.admit({ conversationId, requestKey: 'pre-restart', inputs: fx.inputs() });
  fx.service.release(admitted.admission.id);
  const versionsBefore = fx.store.listPoolPolicyVersions();
  await fx.store.close();

  const store = await Phase2Store.open({ dataDir: fx.dataDir, now: () => new Date(fx.clock.value) });
  const policyService = new PoolPolicyService({ store, now: () => new Date(fx.clock.value) });
  assert.equal(policyService.active().revision, 1);
  assert.equal(policyService.active().policy.fairness.seed, 'restart');
  assert.deepEqual(store.listPoolPolicyVersions(), versionsBefore);
  const service = new SchedulerService({ store, poolPolicyService: policyService, pollIntervalMs: 1, now: () => new Date(fx.clock.value) });
  const inputs = fx.accounts.map(account => ({ account: store.getAccount(account.id), capabilities: ['chat'], capacity: { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh' }, active: 0, limit: 2, recoveryEligible: true }));
  const bound = service.admit({ conversationId, requestKey: 'post-restart', inputs });
  assert.equal(bound.decision.reasonCode, 'durable-affinity');
  assert.match(bound.decision.policyVersion, /grok-pool-policy\/v1\/r1$/);
  service.release(bound.admission.id);
  await store.close();
});

test('a decision uses one policy snapshot when a newer activation commits concurrently', async t => {
  const fx = await fixture(t, { accountCount: 2 });
  const [first, second] = fx.accounts;
  fx.policyService.activate({
    draft: { accountOverrides: { [first.id]: { priority: 10 } }, concurrency: { perAccountLimit: 1, globalLimit: 2 } },
    expectedActivationSequence: 0, actor: 'operator-a', reason: 'initial policy', idempotencyKey: key(),
  });
  let reads = 0;
  const switchingPolicyService = {
    effectiveConfig() {
      reads += 1;
      const captured = fx.policyService.effectiveConfig();
      if (reads === 1) {
        fx.policyService.activate({
          draft: { accountOverrides: { [second.id]: { priority: 20 } }, concurrency: { perAccountLimit: 2, globalLimit: 4 } },
          expectedActivationSequence: 1, actor: 'operator-b', reason: 'concurrent replacement', idempotencyKey: key(),
        });
      }
      return captured;
    },
  };
  const service = new SchedulerService({ store: fx.store, poolPolicyService: switchingPolicyService, now: () => new Date(fx.clock.value) });
  const admitted = service.admit({ conversationId: fx.conversation(), requestKey: 'snapshot-decision', inputs: fx.inputs() });
  assert.equal(reads, 1);
  assert.equal(admitted.decision.selectedAccountId, first.id);
  assert.match(admitted.decision.policyVersion, /grok-pool-policy\/v1\/r1$/);
  assert.equal(fx.store.getSchedulerDecision(admitted.admission.id).policy_version, admitted.decision.policyVersion);
  assert.equal(fx.policyService.active().revision, 2);
  service.release(admitted.admission.id);
  await fx.store.close();
});

test('idempotent admission replay returns the immutable original decision across policy versions', async t => {
  const fx = await fixture(t, { accountCount: 2 });
  const [first, second] = fx.accounts;
  fx.policyService.activate({
    draft: { accountOverrides: { [first.id]: { priority: 10 } } },
    expectedActivationSequence: 0, actor: 'operator-a', reason: 'original policy', idempotencyKey: key(),
  });
  const conversationId = fx.conversation();
  const original = fx.service.admit({ conversationId, requestKey: 'policy-replay-key', inputs: fx.inputs() });
  assert.equal(original.decision.selectedAccountId, first.id);
  assert.match(original.decision.policyVersion, /grok-pool-policy\/v1\/r1$/);
  fx.service.release(original.admission.id);
  fx.service.recordFailure(first.id, 'rate-limit');
  fx.policyService.activate({
    draft: { accountOverrides: { [second.id]: { priority: 20 } } },
    expectedActivationSequence: 1, actor: 'operator-b', reason: 'replacement policy', idempotencyKey: key(),
  });
  const conflictingConversation = fx.conversation();
  const snapshot = () => ({
    binding: fx.store.getBinding(conversationId),
    health: fx.store.getSchedulerHealth(first.id),
    admissions: fx.store.rawForVerification('SELECT count(*) AS count FROM scheduler_admissions')[0].count,
    decisions: fx.store.rawForVerification('SELECT count(*) AS count FROM scheduler_decisions')[0].count,
    evaluations: fx.store.rawForVerification('SELECT count(*) AS count FROM scheduler_candidate_evaluations')[0].count,
    serviceState: fx.store.rawForVerification('SELECT account_id,service_count FROM scheduler_service_state ORDER BY account_id'),
    audits: fx.store.rawForVerification('SELECT count(*) AS count FROM audit_events')[0].count,
  });
  const before = snapshot();
  const replay = fx.service.admit({ conversationId, requestKey: 'policy-replay-key', inputs: [] });
  assert.equal(replay.replayed, true);
  assert.equal(replay.admission.id, original.admission.id);
  assert.deepEqual(replay.decision, original.decision);
  assert.deepEqual(snapshot(), before);
  assert.equal(fx.store.getBinding(conversationId).state, 'active');
  assert.equal(fx.store.getSchedulerHealth(first.id).state, 'cooldown');
  assert.equal(fx.store.getSchedulerDecision(replay.admission.id).policy_version, replay.decision.policyVersion);
  assert.throws(
    () => fx.service.admit({ conversationId: conflictingConversation, requestKey: 'policy-replay-key', inputs: [] }),
    error => error.code === 'idempotency-conflict');
  assert.equal(fx.store.getBinding(conflictingConversation), null);
  assert.deepEqual(snapshot(), before);
  await fx.store.close();
});

test('complete decision envelope survives store and scheduler restart without truncation', async t => {
  const fx = await fixture(t, { accountCount: 3 });
  const selected = fx.accounts[1];
  const inputs = fx.accounts.map((account, index) => ({
    account: fx.store.getAccount(account.id),
    capabilities: index === 0 ? ['chat'] : ['chat', 'tools'],
    capacity: { capacityClass: 'available', quality: index === 2 ? 'estimated' : 'authoritative', freshness: 'fresh' },
    active: index,
    limit: 4,
    recoveryEligible: index !== 0,
  }));
  const request = { requiredCapabilities: ['tools', 'chat'], manualAccountId: selected.id, recovery: true, allowQueue: true };
  const expectedPolicy = new SchedulerPolicy({ seed: 'envelope-restart' });
  const expected = expectedPolicy.select(inputs, request);
  const service = new SchedulerService({ store: fx.store, policy: new SchedulerPolicy({ seed: 'envelope-restart' }), now: () => new Date(fx.clock.value) });
  const conversationId = fx.conversation();
  const first = service.admit({ conversationId, requestKey: 'complete-envelope-restart', inputs, requiredCapabilities: request.requiredCapabilities, manualAccountId: request.manualAccountId, recovery: request.recovery });

  assert.deepEqual(first.decision, expected);
  assert.deepEqual(first.decision.request, {
    manualAccountId: selected.id,
    requiredCapabilities: ['chat', 'tools'],
    recovery: true,
    allowQueue: true,
  });
  assert.equal(first.decision.selectedPriority, expected.selectedPriority);
  assert.equal(first.decision.selectedEffectiveWeight, expected.selectedEffectiveWeight);
  assert.equal(first.decision.serviceCount, 1);
  const firstEvaluations = [...first.decision.candidates, ...first.decision.exclusions];
  assert.deepEqual(firstEvaluations.map(item => ({ accountId: item.accountId, recoveryEligible: item.recoveryEligible, missingCapabilities: item.missingCapabilities })).sort((a, b) => a.accountId.localeCompare(b.accountId)), [
    { accountId: fx.accounts[0].id, recoveryEligible: false, missingCapabilities: ['tools'] },
    { accountId: fx.accounts[1].id, recoveryEligible: true, missingCapabilities: [] },
    { accountId: fx.accounts[2].id, recoveryEligible: true, missingCapabilities: [] },
  ].sort((a, b) => a.accountId.localeCompare(b.accountId)));
  const persisted = fx.store.getSchedulerDecision(first.admission.id);
  assert.equal(persisted.envelope_version, 1);
  assert.deepEqual(persisted.envelope, first.decision);

  await fx.store.close();
  const immutableDatabase = new DatabaseSync(path.join(fx.dataDir, 'phase2.sqlite'));
  assert.throws(() => immutableDatabase.exec("UPDATE scheduler_decision_envelopes SET envelope_json='{}'"), /scheduler-decision-envelope-immutable/);
  assert.throws(() => immutableDatabase.exec('DELETE FROM scheduler_decision_envelopes'), /scheduler-decision-envelope-immutable/);
  immutableDatabase.close();
  const reopenedStore = await Phase2Store.open({ dataDir: fx.dataDir, now: () => new Date(fx.clock.value) });
  const restartedService = new SchedulerService({ store: reopenedStore, policy: new SchedulerPolicy({ seed: 'different-runtime-seed' }), now: () => new Date(fx.clock.value) });
  const before = {
    binding: reopenedStore.getBinding(conversationId),
    health: reopenedStore.rawForVerification('SELECT * FROM scheduler_health ORDER BY account_id'),
    admissions: reopenedStore.rawForVerification('SELECT * FROM scheduler_admissions ORDER BY id'),
    serviceState: reopenedStore.listSchedulerServiceState(),
  };
  const replay = restartedService.admit({ conversationId, requestKey: 'complete-envelope-restart', inputs: [], requiredCapabilities: [], manualAccountId: null, recovery: false });
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.decision, expected);
  assert.deepEqual({
    binding: reopenedStore.getBinding(conversationId),
    health: reopenedStore.rawForVerification('SELECT * FROM scheduler_health ORDER BY account_id'),
    admissions: reopenedStore.rawForVerification('SELECT * FROM scheduler_admissions ORDER BY id'),
    serviceState: reopenedStore.listSchedulerServiceState(),
  }, before);
  await reopenedStore.close();
});

test('legacy v5 scheduler decisions without an envelope remain readable and replayable', async t => {
  const fx = await fixture(t, { accountCount: 1 });
  const conversationId = fx.conversation();
  const account = fx.accounts[0];
  const evaluation = {
    accountId: account.id, included: true, reasons: ['eligible'], priority: 0,
    configuredWeight: 1, effectiveWeight: 1, capacityClass: 'available',
    capacityQuality: 'authoritative', capacityFreshness: 'fresh',
    capacityTreatment: 'available-authoritative', active: 0, limit: 4,
  };
  const claimed = fx.store.claimSchedulerAdmission({
    requestKey: 'legacy-v5-replay', conversationId, selectedAccountId: account.id,
    perAccountLimit: 4, globalLimit: 32, maxQueued: 256,
    deadlineAt: new Date(fx.clock.value + 30000).toISOString(),
    decision: { policyVersion: 'grok-pool-scheduler-policy/v1', reasonCode: 'priority-weight-capacity-load', evaluations: [evaluation] },
    at: new Date(fx.clock.value).toISOString(),
  });
  assert.equal(fx.store.getSchedulerDecision(claimed.admission.id).envelope_version, null);
  await fx.store.close();

  // Simulate a pre-envelope current-v5 data directory. Opening it applies only
  // CREATE IF NOT EXISTS additions; no ALTER-based migration assumption is required.
  const legacyDatabase = new DatabaseSync(path.join(fx.dataDir, 'phase2.sqlite'));
  legacyDatabase.exec('DROP TRIGGER scheduler_decision_envelopes_no_delete; DROP TRIGGER scheduler_decision_envelopes_no_update; DROP TABLE scheduler_decision_envelopes;');
  legacyDatabase.close();

  const reopenedStore = await Phase2Store.open({ dataDir: fx.dataDir, now: () => new Date(fx.clock.value) });
  assert.equal(reopenedStore.rawForVerification("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name='scheduler_decision_envelopes'")[0].count, 1);
  const service = new SchedulerService({ store: reopenedStore, now: () => new Date(fx.clock.value) });
  const replay = service.admit({ conversationId, requestKey: 'legacy-v5-replay', inputs: [] });
  assert.equal(replay.replayed, true);
  assert.equal(replay.decision.policyVersion, 'grok-pool-scheduler-policy/v1');
  assert.equal(replay.decision.selectedAccountId, account.id);
  assert.deepEqual(replay.decision.candidates[0], evaluation);
  assert.equal(replay.decision.request, undefined);
  await reopenedStore.close();
});

test('SIGKILL during activation commits everything or nothing at each checkpoint', async t => {
  for (const baseline of [false, true]) {
    for (const phase of ['after-version', 'after-state', 'after-activation', 'after-audit']) {
      const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-policy-crash-'));
      t.after(() => fs.rm(root, { recursive: true, force: true }));
      const dataDir = path.join(root, 'data');
      const setup = await Phase2Store.open({ dataDir });
      let baselineId = null;
      if (baseline) {
        const service = new PoolPolicyService({ store: setup });
        baselineId = service.activate({ draft: { fairness: { seed: 'baseline' } }, expectedActivationSequence: 0, actor: 'test-operator', reason: 'baseline', idempotencyKey: key() }).version.policy_id;
      }
      await setup.close();
      const child = spawn(process.execPath, ['scripts/m04-policy-crash.mjs', dataDir, phase, baseline ? '1' : '0'], { cwd: path.resolve('.'), stdio: ['ignore', 'pipe', 'inherit'] });
      let output = '';
      child.stdout.on('data', chunk => { output += chunk; });
      await once(child, 'exit');
      assert.match(output, new RegExp(`checkpoint:${phase}`));
      assert.doesNotMatch(output, /committed/);
      await fs.unlink(path.join(dataDir, '.writer.lock'));

      const store = await Phase2Store.open({ dataDir });
      const policyService = new PoolPolicyService({ store });
      const expectedRows = baseline ? 1 : 0;
      assert.equal(store.rawForVerification('SELECT count(*) AS count FROM pool_policy_versions')[0].count, expectedRows, `${baseline}/${phase}`);
      assert.equal(store.rawForVerification('SELECT count(*) AS count FROM pool_policy_activations')[0].count, expectedRows, `${baseline}/${phase}`);
      assert.equal(store.rawForVerification('SELECT count(*) AS count FROM pool_policy_state')[0].count, expectedRows, `${baseline}/${phase}`);
      assert.equal(store.rawForVerification("SELECT count(*) AS count FROM audit_events WHERE action LIKE 'pool-policy.%'")[0].count, expectedRows, `${baseline}/${phase}`);
      assert.equal(policyService.active().policyId, baselineId, `${baseline}/${phase}`);
      const recovered = policyService.activate({ draft: { fairness: { seed: `after-${baseline}-${phase}` } }, expectedActivationSequence: expectedRows, actor: 'test-operator', reason: 'post-crash', idempotencyKey: key() });
      assert.equal(recovered.version.revision, expectedRows + 1, `${baseline}/${phase}`);
      await store.close();
    }
  }
});

// --- Scheduler integration under configured policy --------------------------------

test('configured concurrency and queue bounds drive admission, overload and timeout', async t => {
  const fx = await fixture(t, {
    accountCount: 2,
    config: { perAccountLimit: 4, globalLimit: 32, maxQueued: 256, queueTimeoutMs: 30000 },
    activate: { concurrency: { perAccountLimit: 1, globalLimit: 1, maxQueued: 1, queueTimeoutMs: 500 } },
  });
  const accountId = fx.accounts[0].id;
  const active = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'cfg-active', inputs: fx.inputs(), manualAccountId: accountId });
  assert.equal(active.admission.state, 'active');
  const queued = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'cfg-queued', inputs: fx.inputs(), manualAccountId: accountId });
  assert.equal(queued.admission.state, 'queued');
  assert.throws(() => fx.service.admit({ conversationId: fx.conversation(), requestKey: 'cfg-overload', inputs: fx.inputs(), manualAccountId: accountId }), error => error.code === 'scheduler-overloaded');
  fx.clock.value += 501;
  await assert.rejects(fx.service.awaitAdmission(queued.admission.id), error => error.code === 'admission-timeout');
  fx.service.release(active.admission.id);
  await fx.store.close();
});

test('per-account limit overrides govern actual admission queue and overload', async t => {
  const fx = await fixture(t, { accountCount: 2 });
  const [limited, normal] = fx.accounts;
  fx.policyService.activate({
    draft: {
      concurrency: { perAccountLimit: 4, globalLimit: 8, maxQueued: 1, queueTimeoutMs: 5000 },
      accountOverrides: { [limited.id]: { perAccountLimit: 1 } },
    },
    expectedActivationSequence: 0, actor: 'test-operator', reason: 'limit one account', idempotencyKey: key(),
  });
  const active = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'override-active', inputs: fx.inputs(), manualAccountId: limited.id });
  const queued = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'override-queued', inputs: fx.inputs(), manualAccountId: limited.id });
  assert.equal(active.admission.state, 'active');
  assert.equal(queued.admission.state, 'queued');
  assert.throws(
    () => fx.service.admit({ conversationId: fx.conversation(), requestKey: 'override-overload', inputs: fx.inputs(), manualAccountId: limited.id }),
    error => error.code === 'scheduler-overloaded');
  fx.policyService.activate({
    draft: { concurrency: { perAccountLimit: 4, globalLimit: 8, maxQueued: 1, queueTimeoutMs: 5000 } },
    expectedActivationSequence: 1, actor: 'test-operator', reason: 'remove account override', idempotencyKey: key(),
  });
  const newPolicyActive = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'override-new-policy', inputs: fx.inputs(), manualAccountId: limited.id });
  assert.equal(newPolicyActive.admission.state, 'active');
  fx.service.release(active.admission.id);
  assert.equal(fx.store.getSchedulerAdmission(queued.admission.id).state, 'queued', 'queued admission keeps revision-1 limit');
  fx.service.release(newPolicyActive.admission.id);
  assert.equal(fx.store.getSchedulerAdmission(queued.admission.id).state, 'active');
  const unaffected = [0, 1].map(index => fx.service.admit({ conversationId: fx.conversation(), requestKey: `override-normal-${index}`, inputs: fx.inputs(), manualAccountId: normal.id }));
  assert.ok(unaffected.every(result => result.admission.state === 'active'));
  fx.service.release(queued.admission.id);
  for (const result of unaffected) fx.service.release(result.admission.id);
  await fx.store.close();
});

test('weight and priority overrides steer selection inside accepted bounds', async t => {
  const fx = await fixture(t, { accountCount: 2 });
  const [first, second] = fx.accounts;
  fx.policyService.activate({
    draft: { accountOverrides: { [second.id]: { weight: 3 } } },
    expectedActivationSequence: 0, actor: 'test-operator', reason: 'weight override', idempotencyKey: key(),
  });
  const counts = { [first.id]: 0, [second.id]: 0 };
  for (let index = 0; index < 1000; index += 1) {
    const admitted = fx.service.admit({ conversationId: fx.conversation(), requestKey: `weight-${index}`, inputs: fx.inputs() });
    counts[admitted.decision.selectedAccountId] += 1;
    fx.service.release(admitted.admission.id);
  }
  assert.deepEqual(counts, { [first.id]: 250, [second.id]: 750 });

  fx.policyService.activate({
    draft: { accountOverrides: { [second.id]: { weight: 3 }, [first.id]: { priority: 5 } } },
    expectedActivationSequence: 1, actor: 'test-operator', reason: 'priority override', idempotencyKey: key(),
  });
  const prioritized = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'priority-check', inputs: fx.inputs() });
  assert.equal(prioritized.decision.selectedAccountId, first.id);
  const detail = fx.analytics.decisionDetail(prioritized.admission.id);
  const firstEvaluation = detail.evaluations.find(row => row.account_id === first.id);
  assert.equal(firstEvaluation.priority, 5);
  assert.equal(firstEvaluation.configured_weight, 1);
  fx.service.release(prioritized.admission.id);
  await fx.store.close();
});

test('capacity multipliers and explicit unknown-capacity exclusion follow the active policy', async t => {
  const fx = await fixture(t, { accountCount: 3 });
  fx.policyService.activate({
    draft: { capacity: { multipliers: { estimated: 0.5, unknown: 0.1 } } },
    expectedActivationSequence: 0, actor: 'test-operator', reason: 'capacity tuning', idempotencyKey: key(),
  });
  const inputs = fx.accounts.map(account => ({
    account: fx.store.getAccount(account.id), capabilities: [], recoveryEligible: true, active: 0, limit: 4,
    capacity: { capacityClass: 'available', quality: 'estimated', freshness: 'fresh' },
  }));
  const selected = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'capacity-multiplier', inputs });
  const detail = fx.analytics.decisionDetail(selected.admission.id);
  for (const evaluation of detail.evaluations) assert.equal(evaluation.effective_weight, 0.5);
  fx.service.release(selected.admission.id);

  fx.policyService.activate({
    draft: { capacity: { excludedClasses: [...ACCEPTED_EXCLUDED_CAPACITY_CLASSES, 'unknown'] } },
    expectedActivationSequence: 1, actor: 'test-operator', reason: 'exclude unknown capacity', idempotencyKey: key(),
  });
  const unknownInputs = fx.accounts.map(account => ({
    account: fx.store.getAccount(account.id), capabilities: [], recoveryEligible: true, active: 0, limit: 4,
    capacity: { capacityClass: 'unknown', quality: 'unknown', freshness: 'unknown' },
  }));
  assert.throws(
    () => fx.service.admit({ conversationId: fx.conversation(), requestKey: 'unknown-excluded', inputs: unknownInputs }),
    error => error.code === 'no-eligible-account' && error.details.exclusions.every(item => item.reasons.includes('capacity-unknown')));
  await fx.store.close();
});

test('cooldown, circuit and probe thresholds follow the active health policy', async t => {
  const fx = await fixture(t, {
    accountCount: 1,
    activate: { health: { circuitThreshold: 2, baseCooldownMs: 100, maxCooldownMs: 200 } },
  });
  const id = fx.accounts[0].id;
  assert.equal(fx.service.recordFailure(id, 'rate-limit').state, 'cooldown');
  const opened = fx.service.recordFailure(id, 'rate-limit');
  assert.equal(opened.state, 'circuit-open');
  assert.ok(Date.parse(opened.cooldown_until) - fx.clock.value <= 200);
  fx.clock.value = Date.parse(opened.cooldown_until);
  assert.equal(fx.service.acquireRecoveryProbe(id).acquired, true);
  const failed = fx.service.completeRecoveryProbe(id, { success: false });
  assert.equal(failed.state, 'circuit-open');
  assert.ok(Date.parse(failed.cooldown_until) - fx.clock.value <= 200);
  await fx.store.close();
});

test('policy changes never silently rebind sticky or draining bindings', async t => {
  const fx = await fixture(t, { accountCount: 2, config: { perAccountLimit: 4, globalLimit: 8 } });
  const [first, second] = fx.accounts;
  const conversationId = fx.conversation();
  const bound = fx.service.admit({ conversationId, requestKey: 'sticky-first', inputs: fx.inputs(), manualAccountId: first.id });
  fx.service.release(bound.admission.id);

  fx.policyService.activate({
    draft: { accountOverrides: { [second.id]: { weight: 100, priority: 100 } } },
    expectedActivationSequence: 0, actor: 'test-operator', reason: 'favor second account', idempotencyKey: key(),
  });
  const stillBound = fx.service.admit({ conversationId, requestKey: 'sticky-second', inputs: fx.inputs() });
  assert.equal(stillBound.decision.selectedAccountId, first.id);
  assert.equal(stillBound.decision.reasonCode, 'durable-affinity');
  fx.service.release(stillBound.admission.id);

  const account = fx.store.getAccount(first.id);
  fx.store.updateAccount(first.id, account.version, { administrativeState: 'draining' }, new Date(fx.clock.value).toISOString());
  const drainingBound = fx.service.admit({ conversationId, requestKey: 'sticky-draining', inputs: fx.inputs() });
  assert.equal(drainingBound.decision.selectedAccountId, first.id);
  fx.service.release(drainingBound.admission.id);
  const fresh = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'sticky-new', inputs: fx.inputs() });
  assert.equal(fresh.decision.selectedAccountId, second.id);
  fx.service.release(fresh.admission.id);
  await fx.store.close();
});

test('0/1/2/10/100/10000-account selection stays explainable under an activated policy', async t => {
  const empty = await fixture(t, { accountCount: 0 });
  assert.throws(
    () => empty.service.admit({ conversationId: empty.conversation(), requestKey: 'empty', inputs: [] }),
    error => error.code === 'no-eligible-account' && error.details.exclusions.length === 0);
  await empty.store.close();

  for (const [count, perAccount] of [[1, 400], [2, 400], [10, 200], [100, 30]]) {
    const fx = await fixture(t, { accountCount: count, activate: { fairness: { seed: `scale-${count}` } } });
    const totals = new Map(fx.accounts.map(account => [account.id, 0]));
    for (let index = 0; index < count * perAccount; index += 1) {
      const admitted = fx.service.admit({ conversationId: fx.conversation(), requestKey: `scale-${count}-${index}`, inputs: fx.inputs() });
      totals.set(admitted.decision.selectedAccountId, totals.get(admitted.decision.selectedAccountId) + 1);
      fx.service.release(admitted.admission.id);
    }
    for (const [accountId, selections] of totals) assert.equal(selections, perAccount, `${count} accounts: ${accountId}`);
    const distribution = fx.analytics.distribution();
    assert.equal(distribution.totals.selections, count * perAccount);
    for (const row of distribution.selectionsByAccount) assert.ok(Math.abs(row.share - 1 / count) <= 0.005);
    assert.equal(fx.analytics.reconcile().reconciled, true);
    await fx.store.close();
  }

  const large = await fixture(t, { accountCount: 10000, activate: { fairness: { seed: 'scale-10000' } } });
  const inputs = large.accounts.map(account => ({
    account: large.store.getAccount(account.id), capabilities: ['chat'],
    capacity: { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh' },
    active: 0, limit: 4, recoveryEligible: true,
  }));
  const selected = large.service.selectStateless({ inputs, requiredCapabilities: ['chat'] });
  assert.ok(large.accounts.some(account => account.id === selected.accountId));
  assert.equal(selected.decision.evaluatedCount, 10000);
  assert.equal(selected.decision.candidates.length, 10000);
  assert.match(selected.decision.policyVersion, /grok-pool-policy\/v1\/r1$/);
  await large.store.close();
});

// --- Decision analytics and reconciliation ----------------------------------------

test('analytics expose distribution, exclusions, load and migration decisions and reconcile exactly', async t => {
  const fx = await fixture(t, { accountCount: 3, config: { perAccountLimit: 4, globalLimit: 8 } });
  const [first, second] = fx.accounts;
  fx.policyService.activate({ draft: { fairness: { seed: 'analytics' } }, expectedActivationSequence: 0, actor: 'test-operator', reason: 'analytics fixture', idempotencyKey: key() });

  const capacity = id => (id === first.id
    ? { capacityClass: 'quota-exhausted', quality: 'authoritative', freshness: 'fresh' }
    : { capacityClass: 'available', quality: id === second.id ? 'estimated' : 'authoritative', freshness: 'fresh' });
  const admitted = [];
  for (let index = 0; index < 60; index += 1) {
    const inputs = fx.inputs({ capacity }).map(input => input.account.id === first.id
      ? { ...input, account: { ...input.account, administrative_state: 'disabled' } }
      : input);
    const result = fx.service.admit({ conversationId: fx.conversation(), requestKey: `analytics-${index}`, inputs });
    admitted.push(result);
    fx.service.release(result.admission.id);
  }
  // A cooldown migration decision: bind, cool the bound account, next request migrates.
  const conversationId = fx.conversation();
  const bound = fx.service.admit({ conversationId, requestKey: 'analytics-bind', inputs: fx.inputs() });
  fx.service.release(bound.admission.id);
  fx.service.recordFailure(bound.decision.selectedAccountId, 'rate-limit');
  const migrated = fx.service.admit({ conversationId, requestKey: 'analytics-migrate', inputs: fx.inputs() });
  assert.equal(migrated.decision.reasonCode, 'cooldown-migration');
  fx.service.release(migrated.admission.id);

  const distribution = fx.analytics.distribution();
  assert.equal(distribution.totals.decisions, 62);
  assert.equal(distribution.totals.migrationDecisions, 1);
  assert.equal(distribution.decisionsByReason['cooldown-migration'], 1);
  assert.ok(distribution.decisionsByReason['priority-weight-capacity-load'] >= 60);
  assert.equal(distribution.exclusionsByReason['capacity-quota-exhausted'], 60);
  assert.equal(distribution.exclusionsByReason['administrative-disabled'], 60);
  // The quota-exhausted account is evaluated with unknown-capacity treatment (its capacity
  // class is excluded before quality is considered); the other two carry their qualities.
  assert.equal(distribution.evaluationsByCapacityTreatment['conservative-unknown'], 60);
  assert.ok(distribution.evaluationsByCapacityTreatment['available-authoritative'] >= 60);
  assert.ok(distribution.evaluationsByCapacityTreatment['available-estimated'] >= 60);
  assert.equal(Object.values(distribution.decisionsByPolicyVersion).reduce((sum, count) => sum + count, 0), 62);
  assert.deepEqual(Object.keys(distribution.decisionsByPolicyVersion), [...new Set([...Object.keys(distribution.decisionsByPolicyVersion)])]);
  assert.ok(Object.keys(distribution.decisionsByPolicyVersion).every(version => version.includes('grok-pool-policy/v1/r1')));
  assert.equal(distribution.admissionsByState.released, 62);
  const shareTotal = distribution.selectionsByAccount.reduce((sum, row) => sum + row.share, 0);
  assert.ok(Math.abs(shareTotal - 1) < 1e-9);
  assert.equal(distribution.load.evaluations, 185);
  assert.equal(distribution.load.finiteLimitEvaluations, 185);
  assert.equal(distribution.load.atOrOverLimitEvaluations, 0);

  const recent = fx.analytics.recentDecisions({ limit: 10 });
  assert.equal(recent.decisions.length, 10);
  const tail = fx.analytics.recentDecisions({ limit: 100, afterCreatedAt: recent.decisions.at(-1).created_at, afterAdmissionId: recent.decisions.at(-1).admission_id });
  assert.ok(tail.decisions.every(row => !recent.decisions.some(seen => seen.admission_id === row.admission_id)));
  const detail = fx.analytics.decisionDetail(admitted[0].admission.id);
  assert.equal(detail.evaluations.length, 3);
  assert.ok(detail.evaluations.some(row => row.account_id === first.id && row.included === 0 && JSON.parse(row.reasons_json).includes('capacity-quota-exhausted')));

  const reconciliation = fx.analytics.reconcile();
  assert.equal(reconciliation.reconciled, true, JSON.stringify(reconciliation.checks));
  for (const check of reconciliation.checks) assert.equal(check.equal, true);

  // Independent oracle: recount from raw SQL without any analytics code path.
  const oracleDecisions = fx.store.rawForVerification('SELECT count(*) AS count FROM scheduler_decisions')[0].count;
  const oracleExcluded = fx.store.rawForVerification('SELECT count(*) AS count FROM scheduler_candidate_evaluations WHERE included=0')[0].count;
  const oracleExclusionReasons = fx.store.rawForVerification('SELECT count(*) AS count FROM scheduler_candidate_evaluations e JOIN json_each(e.reasons_json) reason WHERE e.included=0')[0].count;
  const oracleSelected = fx.store.rawForVerification('SELECT selected_account_id AS account, count(*) AS count FROM scheduler_decisions GROUP BY selected_account_id ORDER BY selected_account_id');
  assert.equal(oracleDecisions, distribution.totals.decisions);
  assert.equal(oracleExcluded, reconciliation.checks.find(check => check.name === 'excluded-evaluations').observed);
  assert.equal(oracleExclusionReasons, Object.values(distribution.exclusionsByReason).reduce((sum, count) => sum + count, 0));
  for (const row of oracleSelected) {
    assert.equal(distribution.selectionsByAccount.find(item => item.accountId === row.account).selections, row.count);
  }

  const firstCreatedAt = fx.store.getSchedulerDecision(admitted[0].admission.id).created_at;
  fx.clock.value += 1000;
  const later = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'analytics-window-later', inputs: fx.inputs() });
  fx.service.release(later.admission.id);
  const bounded = fx.analytics.distribution({ observedTo: new Date(fx.clock.value).toISOString() });
  assert.equal(bounded.totals.decisions, 62);
  assert.equal(Object.values(bounded.admissionsByState).reduce((sum, count) => sum + count, 0), 62);
  assert.equal(fx.analytics.reconcile({ observedFrom: firstCreatedAt, observedTo: new Date(fx.clock.value).toISOString() }).reconciled, true);
  await fx.store.close();
});

test('analytics output stays pseudonymous: no labels, upstream identities or credentials', async t => {
  const fx = await fixture(t, { accountCount: 2, config: { perAccountLimit: 4, globalLimit: 8 } });
  fx.policyService.activate({ draft: { fairness: { seed: 'redaction' } }, expectedActivationSequence: 0, actor: 'test-operator', reason: 'redaction fixture', idempotencyKey: key() });
  for (let index = 0; index < 5; index += 1) {
    const admitted = fx.service.admit({ conversationId: fx.conversation(), requestKey: `redaction-${index}`, inputs: fx.inputs() });
    fx.service.release(admitted.admission.id);
  }
  const surfaces = [
    fx.analytics.distribution(),
    fx.analytics.recentDecisions({ limit: 100 }),
    fx.analytics.reconcile(),
    fx.policyService.active(),
    fx.policyService.listVersions(),
  ];
  const serialized = JSON.stringify(surfaces);
  for (const account of fx.accounts) {
    assert.equal(serialized.includes(`operator-${fx.accounts.indexOf(account)}@example.com`), false, 'label leaked');
    assert.equal(serialized.includes(account.upstream_identity_hash), false, 'upstream identity leaked');
  }
  assert.doesNotMatch(serialized, /bearer\s+[a-z0-9._-]+|refresh[_-]?token/i);
  await fx.store.close();
});
