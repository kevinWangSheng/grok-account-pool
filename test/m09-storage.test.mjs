import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { DataDirectoryLease, writeSchemaFixture } from '../src/runtime/data-directory.mjs';
import { currentSchemaVersion, domainSchemaContractVersion } from '../src/storage/schema.mjs';
import { assertContentFree, Phase2Store } from '../src/storage/store.mjs';

const ids = {
  accountA: '00000000-0000-4000-8000-000000000101',
  accountB: '00000000-0000-4000-8000-000000000102',
  client: '00000000-0000-4000-8000-000000000103',
  conversation: '00000000-0000-4000-8000-000000000104',
  fork: '00000000-0000-4000-8000-000000000105',
  turn: '00000000-0000-4000-8000-000000000106',
  request: '00000000-0000-4000-8000-000000000107',
  attempt: '00000000-0000-4000-8000-000000000108',
  event: '00000000-0000-4000-8000-000000000109',
  audit: '00000000-0000-4000-8000-00000000010a',
  quota: '00000000-0000-4000-8000-00000000010b',
  usage: '00000000-0000-4000-8000-00000000010c',
  decision: '00000000-0000-4000-8000-00000000010d',
  migration: '00000000-0000-4000-8000-00000000010e',
};
const at = '2026-07-17T12:00:00.000Z';

async function temporaryStore(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m09-'));
  const store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  t.after(async () => { await store.close(); await fs.rm(dataDir, { recursive: true, force: true }); });
  return { store, dataDir };
}

function createAccount(store, id = ids.accountA, hash = 'a'.repeat(64)) {
  return store.createAccount({ id, upstreamIdentityHash: hash, at });
}

function createRequestGraph(store) {
  createAccount(store);
  store.createConversation({ id: ids.conversation, clientId: ids.client, contextQuality: 'complete-cumulative-text-no-compaction', at });
  store.bindConversation({ conversationId: ids.conversation, accountId: ids.accountA, at });
  store.createTurn({ id: ids.turn, conversationId: ids.conversation, operation: 'new', contextQuality: 'complete-cumulative-text-no-compaction', at });
  store.createRequest({ id: ids.request, turnId: ids.turn, routeClass: 'model', at });
  store.createAttempt({ id: ids.attempt, requestId: ids.request, accountId: ids.accountA, ordinal: 1, outputBoundary: 'no-output', sideEffectState: 'none', at });
}

test('M09 store initializes the complete versioned schema with private files and one writer', async t => {
  const { store, dataDir } = await temporaryStore(t);
  assert.equal(fsSync.statSync(dataDir).mode & 0o777, 0o700);
  assert.equal(fsSync.statSync(path.join(dataDir, 'phase2.sqlite')).mode & 0o777, 0o600);
  const marker = JSON.parse(await fs.readFile(path.join(dataDir, 'schema.json'), 'utf8'));
  assert.equal(marker.schemaVersion, currentSchemaVersion);
  const migration = store.rawForVerification('SELECT * FROM schema_migrations');
  assert.deepEqual(migration.map(row => [row.version, row.contract_version]), [[currentSchemaVersion, domainSchemaContractVersion]]);
  const tables = new Set(store.rawForVerification("SELECT name FROM sqlite_master WHERE type='table'").map(row => row.name));
  for (const name of ['accounts', 'credential_references', 'credential_envelopes', 'conversations', 'bindings', 'turns', 'requests', 'attempts', 'quota_observations', 'usage_observations', 'decisions', 'migrations', 'events', 'audit_events', 'settings', 'idempotency_records', 'entity_leases']) assert.equal(tables.has(name), true, name);
  await assert.rejects(Phase2Store.open({ dataDir }), error => error.code === 'writer-conflict');
});

test('schema preflight rejects partial, old, and forward state without replacing it', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m09-preflight-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, 'phase2.sqlite'), 'not-a-database', { mode: 0o600 });
  await assert.rejects(Phase2Store.open({ dataDir: root }), error => error.code === 'storage-partial-state');
  await fs.rm(path.join(root, 'phase2.sqlite'));
  await writeSchemaFixture(root, currentSchemaVersion - 1);
  await fs.writeFile(path.join(root, 'phase2.sqlite'), 'retained-old-state', { mode: 0o600 });
  await assert.rejects(Phase2Store.open({ dataDir: root }), error => error.code === 'schema-too-old');
  assert.equal(await fs.readFile(path.join(root, 'phase2.sqlite'), 'utf8'), 'retained-old-state');
  await fs.rm(path.join(root, 'phase2.sqlite'));
  await fs.rm(path.join(root, 'schema.json'));
  await writeSchemaFixture(root, currentSchemaVersion + 1);
  await fs.writeFile(path.join(root, 'phase2.sqlite'), 'retained-forward-state', { mode: 0o600 });
  await assert.rejects(Phase2Store.open({ dataDir: root }), error => error.code === 'schema-too-new');
  assert.equal(await fs.readFile(path.join(root, 'phase2.sqlite'), 'utf8'), 'retained-forward-state');
});

test('account repository supports 0 1 2 10 and 100 rows without fixed slots and enforces bounds', async t => {
  const { store } = await temporaryStore(t);
  assert.deepEqual(store.listAccounts(), []);
  for (let index = 1; index <= 100; index += 1) {
    const suffix = index.toString(16).padStart(12, '0');
    store.createAccount({ id: `00000000-0000-4000-8000-${suffix}`, upstreamIdentityHash: index.toString(16).padStart(64, '0'), label: `synthetic-${index}`, at });
    if ([1, 2, 10, 100].includes(index)) assert.equal(store.listAccounts({ limit: 1000 }).length, index);
  }
  assert.equal(store.listAccounts({ limit: 7 }).length, 7);
  assert.throws(() => store.listAccounts({ limit: 1001 }), error => error.code === 'invalid-limit');
});

test('transactions rollback every relation on injected failure and reject async ambiguity', async t => {
  const { store } = await temporaryStore(t);
  assert.throws(() => store.transaction(current => {
    createAccount(current);
    current.createConversation({ id: ids.conversation, clientId: ids.client, at });
    throw new Error('injected-after-conversation');
  }), error => error.code === 'storage-operation-failed');
  assert.equal(store.rawForVerification('SELECT count(*) AS count FROM accounts')[0].count, 0);
  assert.equal(store.rawForVerification('SELECT count(*) AS count FROM conversations')[0].count, 0);
  assert.throws(() => store.transaction(async () => {}), error => error.code === 'async-transaction-forbidden');
});

test('transaction rollback is complete at every request-graph checkpoint', async t => {
  const { store } = await temporaryStore(t);
  const steps = [
    current => createAccount(current),
    current => current.createConversation({ id: ids.conversation, clientId: ids.client, at }),
    current => current.bindConversation({ conversationId: ids.conversation, accountId: ids.accountA, at }),
    current => current.createTurn({ id: ids.turn, conversationId: ids.conversation, operation: 'new', at }),
    current => current.createRequest({ id: ids.request, turnId: ids.turn, routeClass: 'model', at }),
    current => current.createAttempt({ id: ids.attempt, requestId: ids.request, accountId: ids.accountA, ordinal: 1, at }),
  ];
  const tables = ['accounts', 'conversations', 'bindings', 'turns', 'requests', 'attempts'];
  for (let checkpoint = 0; checkpoint < steps.length; checkpoint += 1) {
    assert.throws(() => store.transaction(current => {
      for (let index = 0; index <= checkpoint; index += 1) steps[index](current);
      throw new Error(`injected-checkpoint-${checkpoint}`);
    }), error => error.code === 'storage-operation-failed');
    for (const table of tables) assert.equal(store.rawForVerification(`SELECT count(*) AS count FROM ${table}`)[0].count, 0, `${table}@${checkpoint}`);
  }
  store.transaction(current => steps.forEach(step => step(current)));
  for (const table of tables) assert.equal(store.rawForVerification(`SELECT count(*) AS count FROM ${table}`)[0].count, 1, table);
});

test('authoritative writer exclusion holds across real store processes', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m09-process-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const child = spawn(process.execPath, ['scripts/m09-store-holder.mjs', dataDir], { cwd: path.resolve('.'), stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });
  const [chunk] = await once(child.stdout, 'data');
  assert.equal(chunk.toString(), 'store-ready\n');
  await assert.rejects(Phase2Store.open({ dataDir }), error => error.code === 'writer-conflict');
  child.kill('SIGTERM');
  await once(child, 'exit');
  const reopened = await Phase2Store.open({ dataDir });
  await reopened.close();
});

test('SIGKILL at every request-graph transaction checkpoint recovers with no invented partial state', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m09-crash-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const tables = ['accounts', 'conversations', 'bindings', 'turns', 'requests', 'attempts'];
  for (let checkpoint = 0; checkpoint < tables.length; checkpoint += 1) {
    const child = spawn(process.execPath, ['scripts/m09-crash-writer.mjs', dataDir, String(checkpoint)], { cwd: path.resolve('.'), stdio: ['ignore', 'pipe', 'pipe'] });
    const [chunk] = await once(child.stdout, 'data');
    assert.equal(chunk.toString(), `checkpoint:${checkpoint}\n`);
    child.kill('SIGKILL');
    await once(child, 'exit');
    await fs.unlink(path.join(dataDir, '.writer.lock'));
    const recovered = await Phase2Store.open({ dataDir });
    try {
      for (const table of tables) assert.equal(recovered.rawForVerification(`SELECT count(*) AS count FROM ${table}`)[0].count, 0, `${table}@${checkpoint}`);
    } finally { await recovered.close(); }
  }
});

test('constraints and compare-and-set reject duplicates references and stale writers', async t => {
  const { store } = await temporaryStore(t);
  const account = createAccount(store);
  assert.throws(() => store.createAccount({ id: ids.accountB, upstreamIdentityHash: 'a'.repeat(64), at }), error => error.code === 'storage-conflict');
  assert.throws(() => store.createConversation({ id: ids.fork, clientId: ids.client, parentConversationId: ids.conversation, at }), error => error.code === 'storage-reference-missing');
  const changed = store.updateAccount(ids.accountA, account.version, { administrativeState: 'disabled', priority: 4 }, at);
  assert.equal(changed.version, 2);
  assert.throws(() => store.updateAccount(ids.accountA, account.version, { weight: 2 }, at), error => error.code === 'compare-and-set-conflict');
  assert.throws(() => store.updateAccount(ids.accountA, changed.version, { weight: 0 }, at), error => error.code === 'storage-constraint');
});

test('conversation binding fork request attempt and migration invariants are durable and CAS protected', async t => {
  const { store } = await temporaryStore(t);
  createRequestGraph(store);
  createAccount(store, ids.accountB, 'b'.repeat(64));
  store.createConversation({ id: ids.fork, clientId: ids.client, parentConversationId: ids.conversation, at });
  assert.throws(() => store.bindConversation({ conversationId: ids.conversation, accountId: ids.accountB, at }), error => error.code === 'storage-conflict');
  const binding = store.bindConversation({ conversationId: ids.conversation, accountId: ids.accountB, expectedVersion: 1, state: 'migration-pending', at });
  assert.equal(binding.version, 2);
  assert.throws(() => store.bindConversation({ conversationId: ids.conversation, accountId: ids.accountA, expectedVersion: 1, at }), error => error.code === 'compare-and-set-conflict');
  assert.throws(() => store.createAttempt({ id: crypto.randomUUID(), requestId: ids.request, accountId: ids.accountA, ordinal: 1, at }), error => error.code === 'storage-conflict');
  const migration = store.createMigration({ id: ids.migration, conversationId: ids.conversation, turnId: ids.turn, sourceAccountId: ids.accountA, targetAccountId: ids.accountB, reasonCode: 'synthetic', at });
  assert.equal(store.updateMigration(ids.migration, migration.version, { state: 'manual-action', attemptCount: 1 }, at).version, 2);
  assert.throws(() => store.updateMigration(ids.migration, migration.version, { state: 'committed' }, at), error => error.code === 'compare-and-set-conflict');
});

test('turn request and attempt transitions are one-way conditional updates', async t => {
  const { store } = await temporaryStore(t);
  createRequestGraph(store);
  assert.equal(store.transitionTurn(ids.turn, 'admitted', 'running', at).state, 'running');
  assert.throws(() => store.transitionTurn(ids.turn, 'admitted', 'completed', at), error => error.code === 'transition-conflict');
  assert.equal(store.transitionRequest(ids.request, 'admitted', 'running', at).state, 'running');
  assert.equal(store.transitionRequest(ids.request, 'running', 'completed', at).completed_at, at);
  const attempt = store.completeAttempt(ids.attempt, { state: 'completed', outputBoundary: 'complete', sideEffectState: 'none', at });
  assert.equal(attempt.state, 'completed');
  assert.throws(() => store.completeAttempt(ids.attempt, { state: 'failed', outputBoundary: 'partial-output', sideEffectState: 'possible', at }), error => error.code === 'transition-conflict');
});

test('quota and usage retain source quality unknowns and idempotent observations', async t => {
  const { store } = await temporaryStore(t);
  createRequestGraph(store);
  const quota = { id: ids.quota, sourceObservationId: 'quota-source-1', accountId: ids.accountA, metric: 'remaining_tokens', numericValue: null, unit: 'tokens', source: 'response-header', quality: 'unknown', observedAt: at };
  assert.equal(store.recordQuotaObservation(quota).inserted, true);
  assert.equal(store.recordQuotaObservation({ ...quota, id: crypto.randomUUID() }).inserted, false);
  assert.throws(() => store.recordQuotaObservation({ ...quota, id: crypto.randomUUID(), sourceObservationId: 'quota-source-2', numericValue: 10 }), error => error.code === 'unknown-value-conflict');
  assert.throws(() => store.recordQuotaObservation({ ...quota, id: crypto.randomUUID(), numericValue: null, metric: 'different' }), error => error.code === 'idempotency-conflict');
  const usage = { id: ids.usage, sourceObservationId: 'usage-source-1', attemptId: ids.attempt, category: 'input', tokenCount: 12, source: 'protocol-event', quality: 'authoritative', observedAt: at };
  assert.equal(store.recordUsageObservation(usage).inserted, true);
  assert.equal(store.recordUsageObservation({ ...usage, id: crypto.randomUUID() }).inserted, false);
  assert.throws(() => store.recordUsageObservation({ ...usage, id: crypto.randomUUID(), sourceObservationId: 'usage-source-2', category: 'output', tokenCount: 0, quality: 'unknown' }), error => error.code === 'unknown-value-conflict');
  assert.throws(() => store.recordUsageObservation({ ...usage, id: crypto.randomUUID(), tokenCount: 13 }), error => error.code === 'idempotency-conflict');
});

test('events are content-free idempotent causally ordered and bounded', async t => {
  const { store } = await temporaryStore(t);
  createRequestGraph(store);
  const event = { eventId: ids.event, eventType: 'protocol.attempt.started', requestId: ids.request, turnId: ids.turn, attemptId: ids.attempt, conversationId: ids.conversation, sequence: 0, observedAt: at, payload: { reasonCode: 'synthetic', quality: 'known' } };
  assert.equal(store.ingestEvent(event).inserted, true);
  assert.equal(store.ingestEvent(event).inserted, false);
  assert.throws(() => store.ingestEvent({ ...event, payload: { reasonCode: 'different' } }), error => error.code === 'idempotency-conflict');
  assert.throws(() => store.ingestEvent({ ...event, eventId: crypto.randomUUID() }), error => error.code === 'storage-conflict');
  assert.equal(store.listEvents({ requestId: ids.request, limit: 1 }).length, 1);
  assert.throws(() => store.ingestEvent({ ...event, eventId: crypto.randomUUID(), sequence: 1, payload: { refreshToken: 'canary' } }), error => error.code === 'forbidden-field');
  assert.throws(() => store.ingestEvent({ ...event, eventId: crypto.randomUUID(), sequence: 1, payload: { value: 'Bearer canary-value' } }), error => error.code === 'forbidden-value');
  // A standalone xai credential value is still rejected...
  assert.throws(() => store.ingestEvent({ ...event, eventId: crypto.randomUUID(), sequence: 1, payload: { value: 'xai-realcredential0value' } }), error => error.code === 'forbidden-value');
  // ...but a stripped-header NAME (metadata, not a secret) that merely contains the xai- token as
  // a substring is allowed — grok 0.2.103 sends x-xai-token-auth, which the adapter lists by name.
  assert.equal(store.ingestEvent({ ...event, eventId: crypto.randomUUID(), sequence: 1, payload: { removedHeaders: ['authorization', 'x-xai-token-auth', 'x-grok-user-id'] } }).inserted, true);
  assert.throws(() => store.listEvents({ requestId: ids.request, limit: 0 }), error => error.code === 'invalid-limit');
});

test('audit records are immutable and generic settings reject secret/content surfaces', async t => {
  const { store, dataDir } = await temporaryStore(t);
  store.appendAudit({ auditId: ids.audit, actorType: 'system', action: 'account.disabled', targetType: 'account', targetPseudonym: 'acct-001', observedAt: at, payload: { reasonCode: 'operator' } });
  assert.equal(store.listAudit({ targetType: 'account', targetPseudonym: 'acct-001' }).length, 1);
  const verifier = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'));
  try {
    assert.throws(() => verifier.exec(`UPDATE audit_events SET action='changed' WHERE audit_id='${ids.audit}'`), /audit-immutable/);
    assert.throws(() => verifier.exec(`DELETE FROM audit_events WHERE audit_id='${ids.audit}'`), /audit-immutable/);
  } finally { verifier.close(); }
  const setting = store.setSetting('scheduler.policy', { version: 'v1', mode: 'balanced' }, { at });
  assert.equal(store.setSetting('scheduler.policy', { version: 'v2' }, { expectedVersion: setting.version, at }).version, 2);
  assert.throws(() => store.setSetting('oauth.refresh_token', { value: 'canary' }, { at }), error => error.code === 'invalid-setting-key');
  assert.throws(() => assertContentFree({ nested: { toolResult: 'canary' } }), error => error.code === 'forbidden-field');
});

test('idempotency entity leases and credential references are generation and CAS safe', async t => {
  const { store } = await temporaryStore(t);
  createAccount(store);
  assert.equal(store.recordIdempotency({ operationKey: 'op-1', operationType: 'account-create', resultReference: ids.accountA, at }).inserted, true);
  assert.equal(store.recordIdempotency({ operationKey: 'op-1', operationType: 'account-create', resultReference: ids.accountA, at }).inserted, false);
  assert.throws(() => store.recordIdempotency({ operationKey: 'op-1', operationType: 'account-remove', resultReference: ids.accountA, at }), error => error.code === 'idempotency-conflict');
  const lease = store.acquireEntityLease({ entityType: 'conversation', entityId: ids.conversation, ownerId: 'worker-a', expiresAt: at });
  assert.equal(store.acquireEntityLease({ entityType: 'conversation', entityId: ids.conversation, ownerId: 'worker-b', expiresAt: at, expectedVersion: lease.version }).version, 2);
  assert.throws(() => store.acquireEntityLease({ entityType: 'conversation', entityId: ids.conversation, ownerId: 'worker-c', expiresAt: at, expectedVersion: lease.version }), error => error.code === 'compare-and-set-conflict');
  assert.equal(store.setCredentialReference({ accountId: ids.accountA, generation: 1, vaultReference: 'vault:account-a/generation-1', at }).generation, 1);
  assert.equal(store.setCredentialReference({ accountId: ids.accountA, generation: 2, vaultReference: 'vault:account-a/generation-2', at }).generation, 2);
  assert.equal(store.setCredentialReference({ accountId: ids.accountA, generation: 1, vaultReference: 'vault:account-a/stale', at }).generation, 2);
});

test('restart preserves committed state and writer lease loss blocks all later mutations', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m09-restart-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  let store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  createAccount(store);
  await store.close();
  store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  assert.equal(store.getAccount(ids.accountA).id, ids.accountA);
  await fs.unlink(path.join(dataDir, '.writer.lock'));
  assert.throws(() => store.createAccount({ id: ids.accountB, upstreamIdentityHash: 'b'.repeat(64), at }), error => error.code === 'writer-lease-lost');
  await store.close();
});
