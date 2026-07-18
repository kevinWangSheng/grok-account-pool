import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

import { SessionService } from '../src/sessions/service.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

async function fixture(t) { const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-session-')); t.after(() => fs.rm(root, { recursive: true, force: true })); const dataDir = path.join(root, 'data'); const store = await Phase2Store.open({ dataDir }); const service = new SessionService({ store, now: () => new Date('2026-07-17T20:00:00.000Z') }); return { root, dataDir, store, service }; }
const identity = (overrides = {}) => ({ clientId: crypto.randomUUID(), conversationId: crypto.randomUUID(), turnId: crypto.randomUUID(), operation: 'new', contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'unknown', ...overrides });

test('new continue resume fork and completion preserve stable identity and truthful classifications', async t => {
  const fx = await fixture(t); const source = identity({ upstreamIdentities: [{ namespace: 'upstream-session', value: 'raw-session-canary', source: 'protocol', quality: 'authoritative' }] }); const created = fx.service.begin(source); assert.equal(created.createdConversation, true); fx.service.complete({ turnId: source.turnId });
  const continued = identity({ clientId: source.clientId, conversationId: source.conversationId, operation: 'continue', contextQuality: source.contextQuality, ownershipQuality: source.ownershipQuality }); fx.service.begin(continued); fx.service.complete({ turnId: continued.turnId });
  const resumed = identity({ clientId: source.clientId, conversationId: source.conversationId, operation: 'resume', contextQuality: 'incomplete', ownershipQuality: 'unknown' }); fx.service.begin(resumed); fx.service.complete({ turnId: resumed.turnId });
  const fork = identity({ clientId: source.clientId, parentConversationId: source.conversationId, operation: 'fork', contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'unknown' }); fx.service.begin(fork); fx.service.complete({ turnId: fork.turnId, completeConversation: true });
  const sourceHistory = fx.service.history(source.conversationId); const forkHistory = fx.service.history(fork.conversationId); assert.equal(sourceHistory.turns.length, 3); assert.equal(sourceHistory.conversation.context_quality, 'incomplete'); assert.equal(forkHistory.conversation.parent_conversation_id, source.conversationId); assert.equal(forkHistory.conversation.lifecycle_state, 'completed');
  const bytes = await fs.readFile(path.join(fx.dataDir, 'phase2.sqlite')); assert.equal(bytes.includes(Buffer.from('raw-session-canary')), false); assert.equal(sourceHistory.mappings[0].identity_hash.length, 64); await fx.store.close();
});

test('duplicate turn is idempotent while overlap, client, mapping, and identity collision conflicts fail closed', async t => {
  const fx = await fixture(t); const source = identity({ upstreamIdentities: [{ namespace: 'upstream-session', value: 'session-one', source: 'protocol', quality: 'authoritative' }] }); const first = fx.service.begin(source); const replay = fx.service.begin(source); assert.equal(replay.replayed, true); assert.equal(replay.turn.id, first.turn.id);
  assert.throws(() => fx.service.begin(identity({ clientId: source.clientId, conversationId: source.conversationId, operation: 'continue' })), error => error.code === 'conversation-turn-active'); fx.service.complete({ turnId: source.turnId });
  assert.throws(() => fx.service.begin(identity({ conversationId: source.conversationId, operation: 'continue' })), error => error.code === 'conversation-client-conflict');
  assert.throws(() => fx.service.begin(identity({ clientId: source.clientId, conversationId: source.conversationId, operation: 'continue', upstreamIdentities: [{ namespace: 'upstream-session', value: 'changed', source: 'protocol', quality: 'authoritative' }] })), error => error.code === 'conversation-mapping-conflict');
  const unrelated = identity({ upstreamIdentities: [{ namespace: 'upstream-session', value: 'session-one', source: 'protocol', quality: 'authoritative' }] }); assert.throws(() => fx.service.begin(unrelated), error => error.code === 'conversation-mapping-collision'); assert.equal(fx.store.listInterruptedTurns().length, 0); await fx.store.close();
});

test('unrelated conversations never merge and account affinity remains owned by M04 binding state', async t => {
  const fx = await fixture(t); const flows = Array.from({ length: 100 }, () => identity()); for (const flow of flows) fx.service.begin(flow); assert.equal(fx.store.rawForVerification('SELECT count(*) AS count FROM conversations')[0].count, 100); assert.equal(fx.store.rawForVerification("SELECT count(*) AS count FROM turns WHERE state='running'")[0].count, 100);
  for (const flow of flows) fx.service.complete({ turnId: flow.turnId }); const account = fx.store.createAccount({ upstreamIdentityHash: 'a'.repeat(64), authorizationState: 'authorized' }); fx.store.bindConversation({ conversationId: flows[0].conversationId, accountId: account.id }); const next = identity({ clientId: flows[0].clientId, conversationId: flows[0].conversationId, operation: 'continue' }); fx.service.begin(next); assert.equal(fx.service.history(flows[0].conversationId).binding.account_id, account.id); fx.service.complete({ turnId: next.turnId }); await fx.store.close();
});

test('late transaction faults rollback conversation mappings and turns at every write boundary', async t => {
  const fx = await fixture(t);
  for (const point of ['after-conversation', 'after-mappings', 'after-turn']) { const flow = identity({ upstreamIdentities: [{ namespace: 'upstream-session', value: `value-${point}`, source: 'fixture', quality: 'derived' }] }); assert.throws(() => fx.service.begin({ ...flow, faultInjector: observed => { if (observed === point) throw new Error(point); } })); assert.equal(fx.service.history(flow.conversationId), null); assert.equal(fx.store.rawForVerification('SELECT count(*) AS count FROM turns WHERE id=?', flow.turnId)[0].count, 0); }
  await fx.store.close();
});

test('restart recovery fails interrupted turns without inventing completion and is idempotent', async t => {
  const fx = await fixture(t); const completed = identity(); fx.service.begin(completed); fx.service.complete({ turnId: completed.turnId }); const interrupted = identity(); fx.service.begin(interrupted); await fx.store.close();
  const store = await Phase2Store.open({ dataDir: fx.dataDir }); const service = new SessionService({ store, now: () => new Date('2026-07-17T20:05:00.000Z') }); assert.deepEqual(service.recover(), { recoveredTurnIds: [interrupted.turnId], recoveredCount: 1 }); assert.deepEqual(service.recover(), { recoveredTurnIds: [], recoveredCount: 0 }); assert.equal(service.history(completed.conversationId).turns[0].state, 'completed'); assert.equal(service.history(interrupted.conversationId).turns[0].state, 'failed'); assert.equal(service.history(interrupted.conversationId).recoveries[0].reason_code, 'process-interrupted'); await store.close();
});

test('SIGKILL before commit leaves no session state and after commit recovers running as failed', async t => {
  const fx = await fixture(t); await fx.store.close();
  for (const phase of ['after-conversation', 'after-mappings', 'after-turn', 'after-commit']) {
    const ids = { client: crypto.randomUUID(), conversation: crypto.randomUUID(), turn: crypto.randomUUID() }; const child = spawn(process.execPath, ['scripts/m05-session-crash.mjs', fx.dataDir, ids.client, ids.conversation, ids.turn, phase], { cwd: path.resolve('.'), stdio: ['ignore', 'pipe', 'pipe'] }); const exited = once(child, 'exit'); const [chunk] = await once(child.stdout, 'data'); assert.equal(chunk.toString(), `checkpoint:${phase}\n`); if (child.exitCode === null) child.kill('SIGKILL'); await exited; await fs.unlink(path.join(fx.dataDir, '.writer.lock'));
    const store = await Phase2Store.open({ dataDir: fx.dataDir }); const service = new SessionService({ store });
    if (phase === 'after-commit') { assert.equal(service.history(ids.conversation).turns[0].state, 'running'); assert.equal(service.recover().recoveredCount, 1); assert.equal(service.history(ids.conversation).turns[0].state, 'failed'); }
    else { assert.equal(service.history(ids.conversation), null); assert.equal(store.rawForVerification('SELECT count(*) AS count FROM turns WHERE id=?', ids.turn)[0].count, 0); }
    await store.close();
  }
});

test('usage and migration links are validated idempotent and cleanup preserves structural history', async t => {
  const fx = await fixture(t); const flow = identity(); fx.service.begin(flow); fx.service.complete({ turnId: flow.turnId }); const accountA = fx.store.createAccount({ upstreamIdentityHash: 'a'.repeat(64) }); const accountB = fx.store.createAccount({ upstreamIdentityHash: 'b'.repeat(64) }); fx.store.bindConversation({ conversationId: flow.conversationId, accountId: accountA.id });
  const requestId = crypto.randomUUID(); const attemptId = crypto.randomUUID(); fx.store.createRequest({ id: requestId, turnId: flow.turnId, routeClass: 'model' }); fx.store.createAttempt({ id: attemptId, requestId, accountId: accountA.id, ordinal: 1 }); const usageId = crypto.randomUUID(); fx.store.recordUsageObservation({ id: usageId, sourceObservationId: 'session-usage', attemptId, category: 'total', tokenCount: 5, source: 'fixture', quality: 'authoritative', freshnessState: 'fresh', observedAt: '2026-07-17T20:00:00.000Z' }); const migrationId = crypto.randomUUID(); fx.store.createMigration({ id: migrationId, conversationId: flow.conversationId, turnId: flow.turnId, sourceAccountId: accountA.id, targetAccountId: accountB.id, reasonCode: 'fixture' });
  assert.equal(fx.service.linkUsage({ conversationId: flow.conversationId, usageObservationId: usageId }).usage_observation_id, usageId); assert.equal(fx.service.linkUsage({ conversationId: flow.conversationId, usageObservationId: usageId }).usage_observation_id, usageId); assert.equal(fx.service.linkMigration({ conversationId: flow.conversationId, migrationId }).migration_id, migrationId);
  assert.throws(() => fx.service.cleanup(flow.conversationId), error => error.code === 'conversation-active-binding'); const binding = fx.store.getBinding(flow.conversationId); fx.store.bindConversation({ conversationId: flow.conversationId, accountId: accountA.id, expectedVersion: binding.version, state: 'released' }); const removed = fx.service.cleanup(flow.conversationId); assert.equal(removed.lifecycle_state, 'removed'); const history = fx.service.history(flow.conversationId); assert.equal(history.usageLinks.length, 1); assert.equal(history.migrationLinks.length, 1); await fx.store.close();
});
