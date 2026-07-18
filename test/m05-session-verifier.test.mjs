import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { SessionService } from '../src/sessions/service.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

test('M05 verifier independently models lifecycle history and fork parent separation', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'm05-verifier-')); t.after(() => fs.rm(root, { recursive: true, force: true })); const store = await Phase2Store.open({ dataDir: root }); const service = new SessionService({ store }); const clientId = crypto.randomUUID(); const conversationId = crypto.randomUUID(); const expected = [];
  for (const [operation, outcome, contextQuality] of [['new', 'completed', 'complete-cumulative-text-no-compaction'], ['continue', 'failed', 'incomplete'], ['resume', 'completed', 'compacted']]) { const turnId = crypto.randomUUID(); service.begin({ clientId, conversationId, turnId, operation, contextQuality, ownershipQuality: 'unknown' }); service.complete({ turnId, outcome }); expected.push({ operation, outcome, contextQuality }); }
  const forkId = crypto.randomUUID(); const forkTurn = crypto.randomUUID(); service.begin({ clientId, conversationId: forkId, turnId: forkTurn, operation: 'fork', parentConversationId: conversationId, contextQuality: 'upstream-only', ownershipQuality: 'non-portable' }); service.complete({ turnId: forkTurn, outcome: 'cancelled' });
  const history = service.history(conversationId); assert.deepEqual(history.turns.map(row => ({ operation: row.operation, outcome: row.state, contextQuality: row.context_quality })), expected); assert.equal(service.history(forkId).conversation.parent_conversation_id, conversationId); assert.equal(service.history(forkId).conversation.ownership_quality, 'non-portable'); assert.equal(history.turns.some(row => row.conversation_id === forkId), false); await store.close();
});

test('M05 verifier rejects a mutated global fallback, reused mapping, overlap, and invented recovery completion', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'm05-verifier-negative-')); t.after(() => fs.rm(root, { recursive: true, force: true })); const store = await Phase2Store.open({ dataDir: root }); const service = new SessionService({ store }); const clientId = crypto.randomUUID();
  assert.throws(() => service.begin({ clientId, conversationId: 'default', turnId: crypto.randomUUID(), operation: 'new' }), error => error.code === 'invalid-identity');
  const first = { clientId, conversationId: crypto.randomUUID(), turnId: crypto.randomUUID(), operation: 'new', upstreamIdentities: [{ namespace: 'upstream-session', value: 'same', source: 'fixture', quality: 'derived' }] }; service.begin(first);
  assert.throws(() => service.begin({ clientId, conversationId: first.conversationId, turnId: crypto.randomUUID(), operation: 'continue' }), error => error.code === 'conversation-turn-active');
  assert.throws(() => service.begin({ clientId, conversationId: crypto.randomUUID(), turnId: crypto.randomUUID(), operation: 'new', upstreamIdentities: first.upstreamIdentities }), error => error.code === 'conversation-mapping-collision');
  assert.equal(service.recover().recoveredCount, 1); assert.equal(service.history(first.conversationId).turns[0].state, 'failed'); assert.notEqual(service.history(first.conversationId).turns[0].state, 'completed'); await store.close();
});
