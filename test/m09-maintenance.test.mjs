import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { CredentialVault } from '../src/security/credential-vault.mjs';
import { FileMasterKeyProvider, InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';
import { sealOAuthTransaction } from '../src/security/oauth-transaction-envelope.mjs';
import { SessionService } from '../src/sessions/service.mjs';
import { createConsistentBackup, migrateStore, restoreBackup, validateBackup } from '../src/storage/maintenance.mjs';
import { recoverInterruptedRestore } from '../src/storage/recovery.mjs';
import { currentSchemaVersion } from '../src/storage/schema.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const at = '2026-07-17T19:00:00.000Z';
const dropDashboardAnalyticsSql = `
DROP TABLE request_operational_facts;
DROP TABLE session_operational_facts;
DROP INDEX requests_received_idx;
DROP INDEX usage_request_idx;
DROP INDEX attempts_request_idx;`;
const ids = {
  account: 'a0000000-0000-4000-8000-000000000001', accountLater: 'a0000000-0000-4000-8000-000000000002',
  accountB: 'a0000000-0000-4000-8000-000000000008',
  client: 'a0000000-0000-4000-8000-000000000003', conversation: 'a0000000-0000-4000-8000-000000000004',
  turn: 'a0000000-0000-4000-8000-000000000005', request: 'a0000000-0000-4000-8000-000000000006',
  attempt: 'a0000000-0000-4000-8000-000000000007',
  decision: 'a0000000-0000-4000-8000-000000000009', migration: 'a0000000-0000-4000-8000-00000000000a',
  event: 'a0000000-0000-4000-8000-00000000000b', audit: 'a0000000-0000-4000-8000-00000000000c',
  snapshot: 'a0000000-0000-4000-8000-00000000000d', retention: 'a0000000-0000-4000-8000-00000000000e',
};

async function rootFixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-maintenance-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

function createGraph(store) {
  store.createAccount({ id: ids.account, upstreamIdentityHash: 'a'.repeat(64), at });
  store.createConversation({ id: ids.conversation, clientId: ids.client, at });
  store.bindConversation({ conversationId: ids.conversation, accountId: ids.account, at });
  store.createTurn({ id: ids.turn, conversationId: ids.conversation, operation: 'new', at });
  store.createRequest({ id: ids.request, turnId: ids.turn, routeClass: 'model', at });
  store.createAttempt({ id: ids.attempt, requestId: ids.request, accountId: ids.account, ordinal: 1, at });
}

async function populatedSource(root) {
  const dataDir = path.join(root, 'source');
  const keyDir = path.join(root, 'keys');
  const store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  createGraph(store);
  store.transitionTurn(ids.turn, 'admitted', 'running', at); store.transitionTurn(ids.turn, 'running', 'completed', at);
  store.createAccount({ id: ids.accountB, upstreamIdentityHash: 'c'.repeat(64), at });
  const keyProvider = new FileMasterKeyProvider({ keyDir });
  const vault = await CredentialVault.open({ store, keyProvider, now: () => new Date(at) });
  await vault.put({ accountId: ids.account, expectedGeneration: 0, credentials: { accessToken: 'maintenance-access-canary', refreshToken: 'maintenance-refresh-canary', expiresAt: '2026-07-17T21:00:00.000Z' } });
  const oauthId = crypto.randomUUID(); const oauthKey = await keyProvider.load(1);
  try { store.createOAuthTransaction({ id: oauthId, stateHash: 'e'.repeat(64), redirectUriHash: 'f'.repeat(64), keyVersion: 1, ...sealOAuthTransaction({ verifier: 'maintenance-verifier-canary', oidcNonce: 'maintenance-nonce-canary' }, { id: oauthId, keyVersion: 1, key: oauthKey }), createdAt: at, expiresAt: '2026-07-17T20:05:00.000Z' }); } finally { oauthKey.fill(0); }
  const refresh = store.beginAccountRefresh({ accountId: ids.account, expectedAccountVersion: store.getAccount(ids.account).version, baseGeneration: 1, at });
  store.finalizeAccountRefresh({ id: refresh.operation.id, expectedVersion: refresh.operation.version, expectedAccountVersion: refresh.account.version, status: 'failed', authorizationState: 'invalid', healthState: 'unavailable', errorClass: 'fixture', at });
  let schedulable = store.getAccount(ids.account); store.updateAccount(ids.account, schedulable.version, { authorizationState: 'authorized', healthState: 'healthy' }, at); store.setSchedulerHealth({ accountId: ids.account, state: 'healthy', at });
  const schedulerConversation = crypto.randomUUID(); store.createConversation({ id: schedulerConversation, clientId: crypto.randomUUID(), at });
  store.claimSchedulerAdmission({ requestKey: 'maintenance-scheduler', conversationId: schedulerConversation, selectedAccountId: ids.account, perAccountLimit: 1, globalLimit: 1, maxQueued: 1, deadlineAt: '2026-07-17T20:30:00.000Z', decision: { policyVersion: 'fixture-v1', reasonCode: 'fixture', evaluations: [{ accountId: ids.account, included: true, reasons: ['eligible'], priority: 0, configuredWeight: 1, effectiveWeight: 1, capacityClass: 'available', capacityQuality: 'authoritative', capacityFreshness: 'fresh', capacityTreatment: 'available-authoritative', active: 0, limit: 1 }] }, at });
  store.recordQuotaObservation({ id: crypto.randomUUID(), sourceObservationId: 'maintenance-quota', accountId: ids.account, metric: 'requests.remaining', numericValue: 9, unit: 'requests', source: 'synthetic', quality: 'authoritative', freshnessState: 'fresh', capacityClass: 'available', observedAt: at });
  const usageId = crypto.randomUUID(); store.recordUsageObservation({ id: usageId, sourceObservationId: 'maintenance-usage', attemptId: ids.attempt, category: 'total', tokenCount: 5, source: 'synthetic', quality: 'authoritative', freshnessState: 'fresh', observedAt: at });
  store.recordDecision({ id: ids.decision, requestId: ids.request, turnId: ids.turn, decisionType: 'synthetic', policyVersion: 'v1', outcome: 'continue', reasonCode: 'fixture', inputQuality: 'known', at });
  const migration = store.proposeMigration({ id: ids.migration, conversationId: ids.conversation, turnId: ids.turn, sourceAccountId: ids.account, targetAccountId: ids.accountB, reasonCode: 'fixture', at }); store.transitionMigration({ migrationId: migration.id, expectedVersion: migration.version, fromState: 'proposed', toState: 'eligible', reasonCode: 'fixture-eligible', at });
  const sessions = new SessionService({ store, now: () => new Date(at) }); const interruptedConversation = crypto.randomUUID(); sessions.begin({ clientId: crypto.randomUUID(), conversationId: interruptedConversation, turnId: crypto.randomUUID(), operation: 'new', upstreamIdentities: [{ namespace: 'upstream-session', value: 'maintenance-session-canary', source: 'fixture', quality: 'derived' }] }); sessions.recover(); sessions.linkUsage({ conversationId: ids.conversation, usageObservationId: usageId });
  store.ingestEvent({ eventId: ids.event, eventType: 'runtime.request.admitted', requestId: ids.request, turnId: ids.turn, attemptId: ids.attempt, conversationId: ids.conversation, sequence: 0, observedAt: at, payload: { status: 'synthetic' } });
  store.appendAudit({ auditId: ids.audit, actorType: 'fixture', action: 'fixture.created', targetType: 'account', targetPseudonym: 'acct-0123456789abcdef', observedAt: at, payload: { reasonCode: 'fixture', previousVersion: 0, newVersion: 1 } });
  store.setSetting('runtime.mode', { value: 'fixture' }, { at });
  store.recordIdempotency({ operationKey: 'maintenance-fixture', operationType: 'fixture', resultReference: ids.request, at });
  store.acquireEntityLease({ entityType: 'conversation', entityId: ids.conversation, ownerId: 'maintenance-owner', expiresAt: '2026-07-17T20:00:00.000Z' });
  store.createQuerySnapshot({ snapshotId: ids.snapshot, filtersHash: 'd'.repeat(64), createdAt: at, expiresAt: '2026-07-17T20:00:00.000Z' });
  store.runEventRetention({ runId: ids.retention, cutoffAt: '2026-07-17T19:00:01.000Z', executedAt: '2026-07-17T19:00:02.000Z' });
  return { dataDir, keyDir, store, keyProvider, vault };
}

async function closeSource(source) { source.vault.close(); await source.store.close(); }

async function createV2Fixture(root) {
  const dataDir = path.join(root, `v2-${crypto.randomUUID()}`);
  const store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  store.createAccount({ id: ids.account, upstreamIdentityHash: 'a'.repeat(64), at });
  await store.close();
  const database = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'));
  database.exec(`${dropDashboardAnalyticsSql} DROP TRIGGER pool_policy_activations_no_delete; DROP TRIGGER pool_policy_activations_no_update; DROP TRIGGER pool_policy_versions_no_delete; DROP TRIGGER pool_policy_versions_no_update; DROP TABLE pool_policy_state; DROP TABLE pool_policy_activations; DROP TABLE pool_policy_versions; DROP INDEX migration_transitions_history_idx; DROP TABLE migration_transitions; DROP TABLE session_migration_links; DROP TABLE session_usage_links; DROP TABLE turn_recovery_records; DROP TABLE conversation_identity_mappings; DROP INDEX turns_one_active_conversation_idx; DROP TABLE scheduler_service_state; DROP TRIGGER scheduler_decision_envelopes_no_delete; DROP TRIGGER scheduler_decision_envelopes_no_update; DROP TABLE scheduler_decision_envelopes; DROP TABLE scheduler_candidate_evaluations; DROP TABLE scheduler_decisions; DROP INDEX scheduler_admissions_queue_idx; DROP INDEX scheduler_admissions_active_idx; DROP TABLE scheduler_admissions; DROP TABLE scheduler_health; DROP INDEX authorization_metadata_freshness_idx; DROP TABLE account_authorization_metadata; DROP INDEX oauth_transactions_key_idx; DROP INDEX oauth_transactions_expiry_idx; DROP TABLE oauth_transactions; DROP INDEX credential_envelopes_key_idx; DROP TABLE credential_envelopes; DELETE FROM schema_migrations WHERE version>=3;`);
  database.prepare('INSERT INTO schema_migrations(version,contract_version,applied_at) VALUES (2,?,?)').run('grok-pool-domain-schema/v2', at);
  database.close();
  await fs.writeFile(path.join(dataDir, 'schema.json'), `${JSON.stringify({ contractVersion: 'grok-pool-writer-schema/v1', schemaVersion: 2 })}\n`, { mode: 0o600 });
  return dataDir;
}

async function createV3Fixture(root) {
  const dataDir = path.join(root, `v3-${crypto.randomUUID()}`); const store = await Phase2Store.open({ dataDir, now: () => new Date(at) }); store.createAccount({ id: ids.account, upstreamIdentityHash: 'a'.repeat(64), at }); await store.close();
  const database = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'));
  database.exec(`${dropDashboardAnalyticsSql} DROP TRIGGER pool_policy_activations_no_delete; DROP TRIGGER pool_policy_activations_no_update; DROP TRIGGER pool_policy_versions_no_delete; DROP TRIGGER pool_policy_versions_no_update; DROP TABLE pool_policy_state; DROP TABLE pool_policy_activations; DROP TABLE pool_policy_versions; DROP INDEX migration_transitions_history_idx; DROP TABLE migration_transitions; DROP TABLE session_migration_links; DROP TABLE session_usage_links; DROP TABLE turn_recovery_records; DROP TABLE conversation_identity_mappings; DROP INDEX turns_one_active_conversation_idx; DROP TABLE scheduler_service_state; DROP TRIGGER scheduler_decision_envelopes_no_delete; DROP TRIGGER scheduler_decision_envelopes_no_update; DROP TABLE scheduler_decision_envelopes; DROP TABLE scheduler_candidate_evaluations; DROP TABLE scheduler_decisions; DROP INDEX scheduler_admissions_queue_idx; DROP INDEX scheduler_admissions_active_idx; DROP TABLE scheduler_admissions; DROP TABLE scheduler_health; DROP INDEX account_refresh_status_idx; DROP INDEX account_refresh_one_active_idx; DROP TABLE account_refresh_operations; DROP INDEX authorization_metadata_freshness_idx; DROP TABLE account_authorization_metadata; DROP INDEX oauth_transactions_key_idx; DROP INDEX oauth_transactions_expiry_idx; DROP TABLE oauth_transactions; DELETE FROM schema_migrations WHERE version>=4;`);
  database.prepare('INSERT INTO schema_migrations(version,contract_version,applied_at) VALUES (3,?,?)').run('grok-pool-domain-schema/v3', at);
  database.close(); await fs.writeFile(path.join(dataDir, 'schema.json'), `${JSON.stringify({ contractVersion: 'grok-pool-writer-schema/v1', schemaVersion: 3 })}\n`, { mode: 0o600 }); return dataDir;
}

async function createV4Fixture(root) {
  const dataDir = path.join(root, `v4-${crypto.randomUUID()}`);
  const store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  createGraph(store);
  const completedAt = '2026-07-17T19:00:01.000Z';
  store.completeAttempt(ids.attempt, { state: 'failed', failureClass: 'timeout', outputBoundary: 'no-output', sideEffectState: 'none', at: completedAt });
  store.transitionRequest(ids.request, 'admitted', 'failed', completedAt);
  store.recordUsageObservation({ id: crypto.randomUUID(), sourceObservationId: 'v4-usage-input', attemptId: ids.attempt, category: 'input', tokenCount: 7, source: 'v4-fixture', quality: 'authoritative', freshnessState: 'fresh', observedAt: completedAt });
  await store.close();
  const database = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'));
  database.exec(`${dropDashboardAnalyticsSql} DROP TRIGGER pool_policy_activations_no_delete; DROP TRIGGER pool_policy_activations_no_update; DROP TRIGGER pool_policy_versions_no_delete; DROP TRIGGER pool_policy_versions_no_update; DROP TABLE pool_policy_state; DROP TABLE pool_policy_activations; DROP TABLE pool_policy_versions; DELETE FROM schema_migrations WHERE version>=5;`);
  database.prepare('INSERT INTO schema_migrations(version,contract_version,applied_at) VALUES (4,?,?)').run('grok-pool-domain-schema/v4', at);
  database.close();
  await fs.writeFile(path.join(dataDir, 'schema.json'), `${JSON.stringify({ contractVersion: 'grok-pool-writer-schema/v1', schemaVersion: 4 })}\n`, { mode: 0o600 });
  return dataDir;
}

test('consistent backup has authenticated manifest private files and no plaintext credential bytes', async t => {
  const root = await rootFixture(t);
  const source = await populatedSource(root);
  const destination = path.join(root, 'backups', 'snapshot');
  const result = await createConsistentBackup({ store: source.store, destination, keyProvider: source.keyProvider, now: () => new Date(at) });
  assert.equal(result.manifest.schemaVersion, currentSchemaVersion);
  assert.equal(result.manifest.credentialCount, 1);
  assert.equal(result.manifest.oauthTransactionCount, 1);
  assert.equal(fsSync.statSync(destination).mode & 0o777, 0o700);
  for (const file of ['database.sqlite', 'schema.json', 'manifest.json']) assert.equal(fsSync.statSync(path.join(destination, file)).mode & 0o777, 0o600);
  const bytes = await fs.readFile(path.join(destination, 'database.sqlite'));
  assert.equal(bytes.includes(Buffer.from('maintenance-access-canary')), false);
  assert.equal(bytes.includes(Buffer.from('maintenance-refresh-canary')), false);
  assert.equal(bytes.includes(Buffer.from('maintenance-verifier-canary')), false);
  assert.equal(bytes.includes(Buffer.from('maintenance-session-canary')), false);
  assert.equal(await fs.access(path.join(destination, 'master-v1.key')).then(() => true, () => false), false);
  assert.equal((await validateBackup({ bundleDir: destination, keyProvider: source.keyProvider })).integrity, 'ok');
  await closeSource(source);
});

test('restore validates then reproduces the backup snapshot instead of later source writes', async t => {
  const root = await rootFixture(t);
  const source = await populatedSource(root);
  const destination = path.join(root, 'snapshot');
  await createConsistentBackup({ store: source.store, destination, keyProvider: source.keyProvider, now: () => new Date(at) });
  source.store.createAccount({ id: ids.accountLater, upstreamIdentityHash: 'b'.repeat(64), at });
  await closeSource(source);
  const restoredDir = path.join(root, 'restored');
  const result = await restoreBackup({ bundleDir: destination, dataDir: restoredDir, keyProvider: source.keyProvider });
  assert.equal(result.restored, true); assert.equal(typeof result.backupId, 'string'); assert.equal(result.credentialCount, 1); assert.equal(result.schemaVersion, currentSchemaVersion);
  assert.equal(result.oauthTransactionCount, 1);
  const restoredStore = await Phase2Store.open({ dataDir: restoredDir });
  const restoredVault = await CredentialVault.open({ store: restoredStore, keyProvider: source.keyProvider });
  assert.notEqual(restoredStore.getAccount(ids.account), null);
  assert.equal(restoredStore.getAccount(ids.accountLater), null);
  assert.equal(await restoredVault.withCredential(ids.account, value => value.refreshToken), 'maintenance-refresh-canary');
  assert.equal(restoredStore.rawForVerification('SELECT count(*) AS count FROM usage_observations')[0].count, 1);
  assert.equal(restoredStore.rawForVerification('SELECT count(*) AS count FROM account_refresh_operations')[0].count, 1);
  for (const table of ['scheduler_health', 'scheduler_admissions', 'scheduler_decisions', 'scheduler_candidate_evaluations', 'scheduler_service_state']) assert.equal(restoredStore.rawForVerification(`SELECT count(*) AS count FROM ${table}`)[0].count, 1, table);
  for (const table of ['conversation_identity_mappings', 'turn_recovery_records', 'session_usage_links', 'session_migration_links']) assert.equal(restoredStore.rawForVerification(`SELECT count(*) AS count FROM ${table}`)[0].count, 1, table); assert.equal(restoredStore.rawForVerification('SELECT count(*) AS count FROM migration_transitions')[0].count, 2);
  restoredVault.close(); await restoredStore.close();
});

test('backup snapshot under an adjacent transaction contains either the complete graph or none of it', async t => {
  const root = await rootFixture(t);
  const dataDir = path.join(root, 'source');
  const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(root, 'keys') });
  const store = await Phase2Store.open({ dataDir });
  const vault = await CredentialVault.open({ store, keyProvider });
  const destination = path.join(root, 'snapshot');
  const backupPromise = createConsistentBackup({ store, destination, keyProvider });
  store.transaction(() => createGraph(store));
  await backupPromise;
  const backupDb = new DatabaseSync(path.join(destination, 'database.sqlite'), { readOnly: true });
  const counts = ['accounts', 'conversations', 'bindings', 'turns', 'requests', 'attempts'].map(table => backupDb.prepare(`SELECT count(*) AS count FROM ${table}`).get().count);
  backupDb.close();
  assert.equal(counts.every(value => value === 0) || counts.every(value => value === 1), true);
  vault.close(); await store.close();
});

test('hash manifest wrong key truncation and corruption fail before replacing active state', async t => {
  const root = await rootFixture(t);
  const source = await populatedSource(root);
  const destination = path.join(root, 'snapshot');
  await createConsistentBackup({ store: source.store, destination, keyProvider: source.keyProvider });
  await closeSource(source);
  const targetDir = path.join(root, 'target');
  const target = await Phase2Store.open({ dataDir: targetDir });
  target.createAccount({ id: ids.accountLater, upstreamIdentityHash: 'b'.repeat(64), at });
  await target.close();
  const manifestPath = path.join(destination, 'manifest.json');
  const originalManifest = await fs.readFile(manifestPath);
  const manifest = JSON.parse(originalManifest);
  manifest.databaseBytes += 1;
  await fs.writeFile(manifestPath, JSON.stringify(manifest), { mode: 0o600 });
  await assert.rejects(restoreBackup({ bundleDir: destination, dataDir: targetDir, keyProvider: source.keyProvider }), error => error.code === 'backup-hash-mismatch');
  await fs.writeFile(manifestPath, originalManifest, { mode: 0o600 });
  await assert.rejects(validateBackup({ bundleDir: destination, keyProvider: new InMemoryMasterKeyProvider() }), error => error.code === 'key-missing');
  const databasePath = path.join(destination, 'database.sqlite');
  const originalDatabase = await fs.readFile(databasePath);
  await fs.writeFile(databasePath, originalDatabase.subarray(0, Math.floor(originalDatabase.length / 2)), { mode: 0o600 });
  await assert.rejects(restoreBackup({ bundleDir: destination, dataDir: targetDir, keyProvider: source.keyProvider }), error => ['backup-hash-mismatch', 'database-corrupt'].includes(error.code));
  const unchanged = await Phase2Store.open({ dataDir: targetDir });
  assert.notEqual(unchanged.getAccount(ids.accountLater), null);
  assert.equal(unchanged.getAccount(ids.account), null);
  await unchanged.close();
});

test('restore interruption rolls back before verification and commits after verified journal', async t => {
  const root = await rootFixture(t);
  const source = await populatedSource(root);
  const destination = path.join(root, 'snapshot');
  await createConsistentBackup({ store: source.store, destination, keyProvider: source.keyProvider });
  await closeSource(source);
  for (const phase of ['after-prepared', 'after-old-moved', 'after-new-installed', 'after-verified']) {
    const targetDir = path.join(root, `target-${phase}`);
    const target = await Phase2Store.open({ dataDir: targetDir });
    target.createAccount({ id: ids.accountLater, upstreamIdentityHash: 'b'.repeat(64), at });
    await target.close();
    await assert.rejects(restoreBackup({ bundleDir: destination, dataDir: targetDir, keyProvider: source.keyProvider, faultInjector: point => { if (point === phase) throw new Error(`injected-${phase}`); } }));
    assert.equal(await fs.access(path.join(targetDir, 'phase2.sqlite')).then(() => true, () => false), true, `${phase}:database`);
    assert.equal(await fs.access(path.join(targetDir, 'schema.json')).then(() => true, () => false), true, `${phase}:marker`);
    assert.equal(await fs.access(path.join(targetDir, '.writer.lock')).then(() => true, () => false), false, `${phase}:lock`);
    let recovered;
    try { recovered = await Phase2Store.open({ dataDir: targetDir }); }
    catch (error) { assert.fail(`${phase}:open:${error.code}:${error.details?.stage}:${error.details?.causeClass}`); }
    if (phase === 'after-verified') { assert.notEqual(recovered.getAccount(ids.account), null); assert.equal(recovered.getAccount(ids.accountLater), null); }
    else { assert.equal(recovered.getAccount(ids.account), null); assert.notEqual(recovered.getAccount(ids.accountLater), null); }
    assert.equal(await fs.access(path.join(targetDir, 'restore-journal.json')).then(() => true, () => false), false);
    await recovered.close();
  }
});

test('supported v2 through current migration backs up and preserves authoritative rows', async t => {
  const root = await rootFixture(t);
  const dataDir = await createV2Fixture(root);
  const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(root, 'keys') });
  const result = await migrateStore({ dataDir, keyProvider, backupRoot: path.join(root, 'migration-backups'), now: () => new Date(at) });
  assert.equal(result.migrated, true); assert.equal(result.fromVersion, 2); assert.equal(result.toVersion, currentSchemaVersion);
  assert.equal((await validateBackup({ bundleDir: result.backup, keyProvider, acceptedSchemaVersions: [2] })).manifest.purpose, 'migration-rollback');
  const migrated = await Phase2Store.open({ dataDir });
  assert.notEqual(migrated.getAccount(ids.account), null);
  assert.equal(migrated.rawForVerification("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name='credential_envelopes'")[0].count, 1);
  assert.equal(migrated.rawForVerification("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name='oauth_transactions'")[0].count, 1);
  await migrated.close();
});

test('supported v3 to current migration adds OAuth lifecycle state without changing retained accounts', async t => {
  const root = await rootFixture(t); const dataDir = await createV3Fixture(root); const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(root, 'keys-v3') });
  const result = await migrateStore({ dataDir, keyProvider, backupRoot: path.join(root, 'migration-backups-v3'), now: () => new Date(at) }); assert.equal(result.fromVersion, 3); assert.equal(result.toVersion, currentSchemaVersion);
  assert.equal((await validateBackup({ bundleDir: result.backup, keyProvider, acceptedSchemaVersions: [3] })).manifest.schemaVersion, 3);
  const migrated = await Phase2Store.open({ dataDir }); assert.notEqual(migrated.getAccount(ids.account), null); for (const table of ['oauth_transactions', 'account_authorization_metadata', 'account_refresh_operations', 'scheduler_health', 'scheduler_admissions', 'scheduler_decisions', 'scheduler_candidate_evaluations', 'scheduler_decision_envelopes', 'scheduler_service_state', 'conversation_identity_mappings', 'turn_recovery_records', 'session_usage_links', 'session_migration_links', 'migration_transitions', 'pool_policy_versions', 'pool_policy_activations', 'pool_policy_state']) assert.equal(migrated.rawForVerification("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name=?", table)[0].count, 1); await migrated.close();
});

test('supported v4 to current migration backfills dashboard facts and creates production analytics indexes', async t => {
  const root = await rootFixture(t); const dataDir = await createV4Fixture(root);
  const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(root, 'keys-v4') });
  const result = await migrateStore({ dataDir, keyProvider, backupRoot: path.join(root, 'migration-backups-v4'), now: () => new Date(at) });
  assert.equal(result.fromVersion, 4); assert.equal(result.toVersion, currentSchemaVersion);
  const migrated = await Phase2Store.open({ dataDir });
  const indexes = new Set(migrated.rawForVerification("SELECT name FROM sqlite_master WHERE type='index'").map(row => row.name));
  for (const name of ['requests_received_idx', 'usage_request_idx', 'attempts_request_idx', 'request_operational_received_idx', 'request_operational_rollup_idx', 'request_operational_duration_idx', 'request_operational_failure_idx']) assert.equal(indexes.has(name), true, name);
  assert.deepEqual(migrated.rawForVerification('SELECT request_id,state,duration_ms,attempt_count,failure_class,input_total,input_known,input_rows FROM request_operational_facts'), [{ request_id: ids.request, state: 'failed', duration_ms: 1000, attempt_count: 1, failure_class: 'timeout', input_total: 7, input_known: 1, input_rows: 1 }]);
  const verification = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'), { readOnly: true });
  try {
    const aggregatePlan = verification.prepare(`EXPLAIN QUERY PLAN SELECT substr(received_at,1,10),count(*),sum(attempt_count),sum(input_total)
      FROM request_operational_facts WHERE received_at>=? AND received_at<? GROUP BY substr(received_at,1,10)`).all('2026-07-17T00:00:00.000Z', '2026-07-18T00:00:00.000Z').map(row => row.detail);
    assert.ok(aggregatePlan.some(detail => detail.includes('request_operational_rollup_idx')), aggregatePlan.join('; '));
    const ledgerPlan = verification.prepare(`EXPLAIN QUERY PLAN SELECT u.category,sum(u.token_count) FROM requests r JOIN usage_observations u ON u.request_id=r.id
      WHERE r.received_at>=? AND r.received_at<? GROUP BY u.category`).all('2026-07-17T00:00:00.000Z', '2026-07-18T00:00:00.000Z').map(row => row.detail);
    assert.ok(ledgerPlan.some(detail => detail.includes('requests_received_idx')), ledgerPlan.join('; '));
    assert.ok(ledgerPlan.some(detail => detail.includes('usage_request_idx')), ledgerPlan.join('; '));
  } finally { verification.close(); }
  await migrated.close();
});

test('migration rollback and committed-marker recovery are restart safe at both database boundaries', async t => {
  const root = await rootFixture(t);
  const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(root, 'keys') });
  const beforeCommit = await createV2Fixture(root);
  await assert.rejects(migrateStore({ dataDir: beforeCommit, keyProvider, backupRoot: path.join(root, 'backups-a'), faultInjector: phase => { if (phase === 'after-schema-before-commit') throw new Error('before-commit'); } }), error => error.code === 'maintenance-fault-injected' && error.details.phase === 'after-schema-before-commit');
  const dbA = new DatabaseSync(path.join(beforeCommit, 'phase2.sqlite'), { readOnly: true });
  assert.equal(dbA.prepare('SELECT max(version) AS version FROM schema_migrations').get().version, 2); dbA.close();
  assert.equal(JSON.parse(await fs.readFile(path.join(beforeCommit, 'schema.json'))).schemaVersion, 2);
  assert.equal((await migrateStore({ dataDir: beforeCommit, keyProvider, backupRoot: path.join(root, 'backups-b') })).toVersion, currentSchemaVersion);

  const afterCommit = await createV2Fixture(root);
  await assert.rejects(migrateStore({ dataDir: afterCommit, keyProvider, backupRoot: path.join(root, 'backups-c'), faultInjector: phase => { if (phase === 'after-database-commit') throw new Error('after-commit'); } }), error => error.code === 'maintenance-fault-injected' && error.details.phase === 'after-database-commit');
  assert.equal(JSON.parse(await fs.readFile(path.join(afterCommit, 'schema.json'))).schemaVersion, 2);
  const recovered = await migrateStore({ dataDir: afterCommit, keyProvider, backupRoot: path.join(root, 'backups-d') });
  assert.equal(recovered.recoveredMarker, true);
  assert.equal(JSON.parse(await fs.readFile(path.join(afterCommit, 'schema.json'))).schemaVersion, currentSchemaVersion);
});

test('unsupported old forward and byte-corrupt schema states are rejected without replacement', async t => {
  const root = await rootFixture(t);
  const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(root, 'keys') });
  for (const version of [1, currentSchemaVersion + 1]) {
    const dataDir = await createV2Fixture(root);
    await fs.writeFile(path.join(dataDir, 'schema.json'), `${JSON.stringify({ contractVersion: 'grok-pool-writer-schema/v1', schemaVersion: version })}\n`, { mode: 0o600 });
    await assert.rejects(migrateStore({ dataDir, keyProvider, backupRoot: path.join(root, `backup-${version}`) }), error => error.code === (version === 1 ? 'schema-too-old' : 'schema-too-new'));
    const db = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'), { readOnly: true });
    assert.equal(db.prepare('SELECT max(version) AS version FROM schema_migrations').get().version, 2); db.close();
  }
  const corruptDir = await createV2Fixture(root);
  const databasePath = path.join(corruptDir, 'phase2.sqlite');
  const bytes = await fs.readFile(databasePath);
  await fs.writeFile(databasePath, bytes.subarray(0, 512), { mode: 0o600 });
  await assert.rejects(migrateStore({ dataDir: corruptDir, keyProvider, backupRoot: path.join(root, 'backup-corrupt') }), error => error.code === 'database-corrupt');
  assert.equal(JSON.parse(await fs.readFile(path.join(corruptDir, 'schema.json'))).schemaVersion, 2);
});

test('SIGKILL restore checkpoints recover old state before verification and new state after verification', async t => {
  const root = await rootFixture(t);
  const source = await populatedSource(root);
  const destination = path.join(root, 'snapshot');
  await createConsistentBackup({ store: source.store, destination, keyProvider: source.keyProvider });
  await closeSource(source);
  for (const phase of ['after-prepared', 'after-old-moved', 'after-new-installed', 'after-verified']) {
    const targetDir = path.join(root, `crash-target-${phase}`);
    const target = await Phase2Store.open({ dataDir: targetDir });
    target.createAccount({ id: ids.accountLater, upstreamIdentityHash: 'b'.repeat(64), at });
    await target.close();
    const child = spawn(process.execPath, ['scripts/m09-restore-crash.mjs', destination, targetDir, source.keyDir, phase], { cwd: path.resolve('.'), stdio: ['ignore', 'pipe', 'pipe'] });
    const [chunk] = await once(child.stdout, 'data');
    assert.equal(chunk.toString(), `checkpoint:${phase}\n`);
    const exitPromise = once(child, 'exit'); child.kill('SIGKILL'); await exitPromise;
    await fs.unlink(path.join(targetDir, '.writer.lock'));
    const recovered = await Phase2Store.open({ dataDir: targetDir });
    if (phase === 'after-verified') { assert.notEqual(recovered.getAccount(ids.account), null); assert.equal(recovered.getAccount(ids.accountLater), null); }
    else { assert.equal(recovered.getAccount(ids.account), null); assert.notEqual(recovered.getAccount(ids.accountLater), null); }
    await recovered.close();
  }
});

test('SIGKILL migration checkpoints rollback transactions or reconcile the committed marker', async t => {
  const root = await rootFixture(t);
  const keyDir = path.join(root, 'keys');
  const keyProvider = new FileMasterKeyProvider({ keyDir });
  for (const phase of ['after-schema-before-commit', 'after-database-commit', 'after-marker-write']) {
    const dataDir = await createV2Fixture(root);
    const backupRoot = path.join(root, `crash-backups-${phase}`);
    const child = spawn(process.execPath, ['scripts/m09-migration-crash.mjs', dataDir, keyDir, backupRoot, phase], { cwd: path.resolve('.'), stdio: ['ignore', 'pipe', 'pipe'] });
    const [chunk] = await once(child.stdout, 'data');
    assert.equal(chunk.toString(), `checkpoint:${phase}\n`);
    if (child.exitCode === null) { const exitPromise = once(child, 'exit'); child.kill('SIGKILL'); await exitPromise; }
    await fs.unlink(path.join(dataDir, '.writer.lock'));
    const markerVersion = JSON.parse(await fs.readFile(path.join(dataDir, 'schema.json'))).schemaVersion;
    if (phase === 'after-schema-before-commit') assert.equal(markerVersion, 2);
    if (phase === 'after-database-commit') assert.equal(markerVersion, 2);
    if (phase === 'after-marker-write') assert.equal(markerVersion, currentSchemaVersion);
    const result = await migrateStore({ dataDir, keyProvider, backupRoot: path.join(root, `recovery-${phase}`) });
    assert.equal(result.toVersion, currentSchemaVersion);
    const reopened = await Phase2Store.open({ dataDir });
    assert.notEqual(reopened.getAccount(ids.account), null);
    await reopened.close();
  }
});

test('maintenance rejects symlink partial and incomplete recovery targets without deleting active bytes', async t => {
  const root = await rootFixture(t);
  const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(root, 'keys') });
  const realTarget = path.join(root, 'real-target'); await fs.mkdir(realTarget, { mode: 0o700 });
  const linkedTarget = path.join(root, 'linked-target'); await fs.symlink(realTarget, linkedTarget);
  await assert.rejects(migrateStore({ dataDir: linkedTarget, keyProvider, backupRoot: path.join(root, 'backups') }), error => error.code === 'data-directory-protection-invalid');

  const incomplete = path.join(root, 'incomplete'); await fs.mkdir(incomplete, { mode: 0o700 });
  const activeBytes = Buffer.from('active-new-bytes');
  await fs.writeFile(path.join(incomplete, 'phase2.sqlite'), activeBytes, { mode: 0o600 });
  await fs.writeFile(path.join(incomplete, 'schema.json'), '{}\n', { mode: 0o600 });
  await fs.writeFile(path.join(incomplete, 'restore-journal.json'), `${JSON.stringify({
    contractVersion: 'grok-pool-restore-journal/v1', phase: 'new-installed',
    stageDatabase: '.restore-stage-test.sqlite', stageMarker: '.restore-stage-test.json',
    rollbackDatabase: '.restore-rollback-test.sqlite', rollbackMarker: '.restore-rollback-test.json',
  })}\n`, { mode: 0o600 });
  await assert.rejects(recoverInterruptedRestore(incomplete), error => error.code === 'restore-recovery-incomplete');
  assert.deepEqual(await fs.readFile(path.join(incomplete, 'phase2.sqlite')), activeBytes);
  assert.equal(await fs.access(path.join(incomplete, 'restore-journal.json')).then(() => true, () => false), true);
});
