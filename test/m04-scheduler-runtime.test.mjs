import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

import { SchedulerPolicy } from '../src/scheduling/policy.mjs';
import { SchedulerService } from '../src/scheduling/service.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

async function fixture(t, { accountCount = 3, clock = { value: Date.parse('2026-07-17T20:00:00.000Z') }, config = {} } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-scheduler-')); t.after(() => fs.rm(root, { recursive: true, force: true })); const dataDir = path.join(root, 'data'); const store = await Phase2Store.open({ dataDir, now: () => new Date(clock.value) });
  const accounts = Array.from({ length: accountCount }, (_, index) => store.createAccount({ id: crypto.randomUUID(), upstreamIdentityHash: crypto.createHash('sha256').update(`account-${index}`).digest('hex'), authorizationState: 'authorized', healthState: 'healthy', weight: index + 1, at: new Date(clock.value).toISOString() }));
  const inputs = () => accounts.map(account => ({ account: store.getAccount(account.id), capabilities: ['chat', 'tools'], capacity: { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh' }, active: store.rawForVerification("SELECT count(*) AS count FROM scheduler_admissions WHERE state='active' AND account_id=?", account.id)[0].count, limit: config.perAccountLimit ?? 1, recoveryEligible: true }));
  const conversation = () => { const id = crypto.randomUUID(); store.createConversation({ id, clientId: crypto.randomUUID(), at: new Date(clock.value).toISOString() }); return id; };
  const service = new SchedulerService({ store, policy: new SchedulerPolicy({ seed: 'runtime' }), perAccountLimit: 1, globalLimit: 2, maxQueued: 2, queueTimeoutMs: 1000, pollIntervalMs: 1, circuitThreshold: 3, baseCooldownMs: 100, maxCooldownMs: 1000, now: () => new Date(clock.value), ...config });
  return { root, dataDir, store, accounts, inputs, conversation, service, clock };
}

test('simultaneous first-turn claims converge on one durable affinity and idempotent admission', async t => {
  const fx = await fixture(t); const conversationId = fx.conversation(); const first = fx.service.admit({ conversationId, requestKey: 'first-request', inputs: fx.inputs() }); const second = fx.service.admit({ conversationId, requestKey: 'second-request', inputs: fx.inputs() });
  assert.equal(first.admission.account_id, second.admission.account_id); assert.equal(first.bindingCreated, true); assert.equal(second.bindingCreated, false); assert.equal(second.decision.reasonCode, 'durable-affinity'); assert.equal(fx.store.getBinding(conversationId).account_id, first.admission.account_id);
  assert.equal(fx.store.getSchedulerDecision(first.admission.id).selected_account_id, first.admission.account_id); assert.equal(fx.store.getSchedulerDecision(first.admission.id).evaluations.length, 3); assert.deepEqual(fx.store.getSchedulerDecision(second.admission.id).evaluations[0].reasons, ['durable-affinity']);
  const replay = fx.service.admit({ conversationId, requestKey: 'first-request', inputs: fx.inputs() }); assert.equal(replay.replayed, true); assert.equal(replay.admission.id, first.admission.id); assert.equal(fx.store.listSchedulerServiceState().reduce((sum, row) => sum + row.service_count, 0), 1); await fx.store.close();
});

test('global and per-account limits queue FIFO, promote on release, timeout, cancel, and reject overload', async t => {
  const fx = await fixture(t, { accountCount: 2, config: { globalLimit: 1, perAccountLimit: 1, maxQueued: 1 } }); const accountId = fx.accounts[0].id;
  const active = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'active-request', inputs: fx.inputs(), manualAccountId: accountId }); assert.equal(active.admission.state, 'active');
  const queued = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'queued-request', inputs: fx.inputs(), manualAccountId: accountId }); assert.equal(queued.admission.state, 'queued');
  assert.throws(() => fx.service.admit({ conversationId: fx.conversation(), requestKey: 'overload-request', inputs: fx.inputs(), manualAccountId: accountId }), error => error.code === 'scheduler-overloaded');
  fx.service.release(active.admission.id); assert.equal(fx.store.getSchedulerAdmission(queued.admission.id).state, 'active'); fx.service.release(queued.admission.id);
  const timeout = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'timeout-active', inputs: fx.inputs(), manualAccountId: accountId }); const waiting = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'timeout-wait', inputs: fx.inputs(), manualAccountId: accountId }); fx.clock.value += 1001; await assert.rejects(fx.service.awaitAdmission(waiting.admission.id), error => error.code === 'admission-timeout'); fx.service.release(timeout.admission.id);
  const blocker = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'cancel-active', inputs: fx.inputs(), manualAccountId: accountId }); const cancelled = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'cancel-wait', inputs: fx.inputs(), manualAccountId: accountId }); const controller = new AbortController(); controller.abort(); await assert.rejects(fx.service.awaitAdmission(cancelled.admission.id, { signal: controller.signal }), error => error.code === 'admission-cancelled'); assert.equal(fx.store.getSchedulerAdmission(cancelled.admission.id).state, 'cancelled'); fx.service.release(blocker.admission.id); await fx.store.close();
});

test('drain preserves existing affinity while disable blocks it and new work never selects either', async t => {
  const fx = await fixture(t, { accountCount: 2 }); const drainingId = fx.accounts[0].id; const conversationId = fx.conversation(); const first = fx.service.admit({ conversationId, requestKey: 'drain-first', inputs: fx.inputs(), manualAccountId: drainingId }); fx.service.release(first.admission.id);
  let account = fx.store.getAccount(drainingId); fx.store.updateAccount(drainingId, account.version, { administrativeState: 'draining' }, new Date(fx.clock.value).toISOString()); const bound = fx.service.admit({ conversationId, requestKey: 'drain-bound', inputs: fx.inputs() }); assert.equal(bound.admission.account_id, drainingId); fx.service.release(bound.admission.id);
  const newConversation = fx.conversation(); const selected = fx.service.admit({ conversationId: newConversation, requestKey: 'drain-new', inputs: fx.inputs() }); assert.notEqual(selected.admission.account_id, drainingId); fx.service.release(selected.admission.id);
  account = fx.store.getAccount(drainingId); fx.store.updateAccount(drainingId, account.version, { administrativeState: 'disabled' }, new Date(fx.clock.value).toISOString()); assert.throws(() => fx.service.admit({ conversationId, requestKey: 'disabled-bound', inputs: fx.inputs() }), error => error.code === 'scheduler-account-ineligible'); await fx.store.close();
});

test('cooldown, exponential circuit, single half-open probe, success, and failed probe are durable', async t => {
  const fx = await fixture(t, { accountCount: 1 }); const id = fx.accounts[0].id;
  assert.equal(fx.service.recordFailure(id, 'rate-limit').state, 'cooldown'); assert.equal(fx.service.recordFailure(id, 'rate-limit').state, 'cooldown'); const opened = fx.service.recordFailure(id, 'rate-limit'); assert.equal(opened.state, 'circuit-open');
  assert.equal(fx.service.acquireRecoveryProbe(id).acquired, false); fx.clock.value = Date.parse(opened.cooldown_until); assert.equal(fx.service.acquireRecoveryProbe(id).acquired, true); assert.equal(fx.service.acquireRecoveryProbe(id).acquired, false); assert.equal(fx.service.completeRecoveryProbe(id, { success: true }).state, 'healthy');
  const reopened = fx.service.recordFailure(id, 'overload'); fx.clock.value = Date.parse(reopened.cooldown_until); assert.equal(fx.service.acquireRecoveryProbe(id).acquired, true); const failed = fx.service.completeRecoveryProbe(id, { success: false }); assert.equal(failed.state, 'circuit-open'); assert.equal(failed.probe_in_flight, 0); await fx.store.close();
});

test('bindings, active admissions, queue order, health, and fairness counters survive restart', async t => {
  const fx = await fixture(t, { accountCount: 2, config: { globalLimit: 1 } }); const conversationId = fx.conversation(); const active = fx.service.admit({ conversationId, requestKey: 'restart-active', inputs: fx.inputs() }); const waiting = fx.service.admit({ conversationId: fx.conversation(), requestKey: 'restart-queued', inputs: fx.inputs(), manualAccountId: active.admission.account_id }); fx.service.recordFailure(fx.accounts[1].id, 'fixture'); const stateBefore = fx.store.listSchedulerServiceState(); await fx.store.close();
  const store = await Phase2Store.open({ dataDir: fx.dataDir, now: () => new Date(fx.clock.value) }); const service = new SchedulerService({ store, policy: new SchedulerPolicy({ seed: 'runtime' }), perAccountLimit: 1, globalLimit: 1, maxQueued: 2, queueTimeoutMs: 1000, now: () => new Date(fx.clock.value) }); assert.equal(store.getBinding(conversationId).account_id, active.admission.account_id); assert.equal(store.getSchedulerAdmission(active.admission.id).state, 'active'); assert.equal(store.getSchedulerAdmission(waiting.admission.id).state, 'queued'); assert.equal(store.getSchedulerHealth(fx.accounts[1].id).state, 'cooldown'); assert.deepEqual(store.listSchedulerServiceState(), stateBefore); service.release(active.admission.id); assert.equal(store.getSchedulerAdmission(waiting.admission.id).state, 'active'); await store.close();
});

test('a bound conversation migrates off a cooled account and leaves a released tombstone', async t => {
  const fx = await fixture(t, { accountCount: 2, config: { perAccountLimit: 4, globalLimit: 8 } });
  const conversationId = fx.conversation();
  const first = fx.service.admit({ conversationId, requestKey: 'cool-first', inputs: fx.inputs() }); fx.service.release(first.admission.id);
  const boundAccount = first.admission.account_id;
  assert.equal(fx.store.getBinding(conversationId).state, 'active');
  // A 429 cools the bound account.
  assert.equal(fx.service.recordFailure(boundAccount, 'rate-limit').state, 'cooldown');
  // The next request on the same conversation migrates to the healthy account.
  const migrated = fx.service.admit({ conversationId, requestKey: 'cool-migrate', inputs: fx.inputs() });
  assert.notEqual(migrated.admission.account_id, boundAccount);
  assert.equal(migrated.decision.reasonCode, 'cooldown-migration');
  // The tombstone remains on the cooled account, released (not moved).
  const tombstone = fx.store.getBinding(conversationId);
  assert.equal(tombstone.account_id, boundAccount);
  assert.equal(tombstone.state, 'released');
  fx.service.release(migrated.admission.id);
  await fx.store.close();
});

test('a pinned session owner survives the cooldown migration that moved the binding away', async t => {
  const fx = await fixture(t, { accountCount: 2, config: { perAccountLimit: 4, globalLimit: 8 } });
  const conversationId = fx.conversation();
  const first = fx.service.admit({ conversationId, requestKey: 'owner-first', inputs: fx.inputs() }); fx.service.release(first.admission.id);
  const owner = first.admission.account_id;
  // A failure cools the owner, so the conversation migrates off it and the binding is released.
  fx.service.recordFailure(owner, 'network');
  const migrated = fx.service.admit({ conversationId, requestKey: 'owner-migrate', inputs: fx.inputs() }); fx.service.release(migrated.admission.id);
  assert.notEqual(migrated.admission.account_id, owner);
  // The owner's cooldown elapses. A session-scoped request must go back to the owner — upstream
  // authorizes /sessions/{id} against it alone — even though the binding now names the other one.
  fx.clock.value = Date.parse(fx.store.getSchedulerHealth(owner).cooldown_until) + 1;
  const pinned = fx.service.admit({ conversationId, requestKey: 'owner-pinned', inputs: fx.inputs(), pinnedAccountId: owner });
  assert.equal(pinned.admission.account_id, owner);
  assert.equal(pinned.decision.reasonCode, 'session-owner-affinity');
  assert.equal(fx.store.getSchedulerDecision(pinned.admission.id).selected_account_id, owner);
  fx.service.release(pinned.admission.id);
  await fx.store.close();
});

test('a pinned request fails fast instead of migrating when its session owner cannot serve', async t => {
  const fx = await fixture(t, { accountCount: 2, config: { perAccountLimit: 4, globalLimit: 8 } });
  const conversationId = fx.conversation();
  const first = fx.service.admit({ conversationId, requestKey: 'pin-first', inputs: fx.inputs() }); fx.service.release(first.admission.id);
  const owner = first.admission.account_id;
  fx.service.recordFailure(owner, 'rate-limit');
  assert.throws(() => fx.service.admit({ conversationId, requestKey: 'pin-cooled', inputs: fx.inputs(), pinnedAccountId: owner }), error => error.code === 'session-owner-unavailable');
  // An owner that is no longer in the pool at all fails the same way rather than silently
  // falling through to another account.
  const absent = crypto.randomUUID();
  assert.throws(() => fx.service.admit({ conversationId, requestKey: 'pin-absent', inputs: fx.inputs(), pinnedAccountId: absent }), error => error.code === 'session-owner-unavailable');
  // The binding is untouched by a rejected pin: no tombstone, no migration.
  assert.equal(fx.store.getBinding(conversationId).account_id, owner);
  assert.equal(fx.store.getBinding(conversationId).state, 'active');
  await fx.store.close();
});

test('elapsed scheduler cooldowns auto-recover to healthy while live ones keep cooling', async t => {
  const fx = await fixture(t, { accountCount: 2 });
  const [a, b] = fx.accounts.map(account => account.id);
  const cooledA = fx.service.recordFailure(a, 'rate-limit');
  fx.clock.value = Date.parse(cooledA.cooldown_until) + 1; // a's cooldown window has elapsed
  fx.service.recordFailure(b, 'rate-limit'); // b cools with a fresh (still-live) window
  const recovered = fx.store.recoverElapsedSchedulerCooldowns(new Date(fx.clock.value).toISOString());
  assert.equal(recovered, 1);
  assert.equal(fx.store.getSchedulerHealth(a).state, 'healthy');
  assert.equal(fx.store.getSchedulerHealth(a).cooldown_until, null);
  assert.equal(fx.store.getSchedulerHealth(b).state, 'cooldown');
  await fx.store.close();
});

test('cooldown recovery can exclude one account and a fresh authorization clears its cooldown outright', async t => {
  const fx = await fixture(t, { accountCount: 2 });
  const [a, b] = fx.accounts.map(account => account.id);
  const cooledA = fx.service.recordFailure(a, 'rate-limit');
  const cooledB = fx.service.recordFailure(b, 'rate-limit');
  fx.clock.value = Math.max(Date.parse(cooledA.cooldown_until), Date.parse(cooledB.cooldown_until)) + 1; // both elapsed
  // Excluding an account leaves it cooling even though its window elapsed.
  assert.equal(fx.store.recoverElapsedSchedulerCooldowns(new Date(fx.clock.value).toISOString(), a), 1);
  assert.equal(fx.store.getSchedulerHealth(a).state, 'cooldown');
  assert.equal(fx.store.getSchedulerHealth(b).state, 'healthy');
  // A fresh authorization clears a live (not-yet-elapsed) cooldown immediately.
  const relive = fx.service.recordFailure(a, 'rate-limit'); assert.equal(relive.state, 'cooldown');
  assert.equal(fx.store.clearSchedulerCooldown(a, new Date(fx.clock.value).toISOString()), 1);
  assert.equal(fx.store.getSchedulerHealth(a).state, 'healthy');
  assert.equal(fx.store.getSchedulerHealth(a).cooldown_until, null);
  await fx.store.close();
});

test('100-account admission load never exceeds global or per-account limits and drains every queue row', async t => {
  const fx = await fixture(t, { accountCount: 100, config: { perAccountLimit: 4, globalLimit: 32, maxQueued: 200 } }); const admissions = [];
  for (let index = 0; index < 100; index += 1) admissions.push(fx.service.admit({ conversationId: fx.conversation(), requestKey: `load-request-${index}`, inputs: fx.inputs() }).admission);
  assert.equal(admissions.filter(row => row.state === 'active').length, 32); assert.equal(admissions.filter(row => row.state === 'queued').length, 68); assert.ok(fx.store.rawForVerification("SELECT max(count) AS maximum FROM (SELECT count(*) AS count FROM scheduler_admissions WHERE state='active' GROUP BY account_id)")[0].maximum <= 4);
  while (fx.store.rawForVerification("SELECT count(*) AS count FROM scheduler_admissions WHERE state IN ('active','queued')")[0].count) { const active = fx.store.rawForVerification("SELECT id FROM scheduler_admissions WHERE state='active' ORDER BY id"); for (const row of active) fx.service.release(row.id); }
  assert.equal(fx.store.rawForVerification("SELECT count(*) AS count FROM scheduler_admissions WHERE state='released'")[0].count, 100); await fx.store.close();
});

test('SIGKILL at every scheduler assignment write rolls back binding admission and fairness state', async t => {
  const fx = await fixture(t, { accountCount: 1 }); const accountId = fx.accounts[0].id; await fx.store.close();
  for (const phase of ['after-binding', 'after-admission', 'after-service-state']) {
    let store = await Phase2Store.open({ dataDir: fx.dataDir, now: () => new Date(fx.clock.value) }); const conversationId = crypto.randomUUID(); store.createConversation({ id: conversationId, clientId: crypto.randomUUID(), at: new Date(fx.clock.value).toISOString() }); await store.close();
    const child = spawn(process.execPath, ['scripts/m04-admission-crash.mjs', fx.dataDir, conversationId, accountId, phase], { cwd: path.resolve('.'), stdio: ['ignore', 'pipe', 'pipe'] }); const exited = once(child, 'exit'); const [chunk] = await once(child.stdout, 'data'); assert.equal(chunk.toString(), `checkpoint:${phase}\n`); await exited; await fs.unlink(path.join(fx.dataDir, '.writer.lock'));
    store = await Phase2Store.open({ dataDir: fx.dataDir, now: () => new Date(fx.clock.value) }); assert.equal(store.getBinding(conversationId), null); assert.equal(store.rawForVerification('SELECT count(*) AS count FROM scheduler_admissions WHERE conversation_id=?', conversationId)[0].count, 0); assert.equal(store.rawForVerification('SELECT count(*) AS count FROM scheduler_decisions')[0].count, 0); assert.equal(store.listSchedulerServiceState().length, 0); await store.close();
  }
});
