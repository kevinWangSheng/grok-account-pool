import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import { CredentialVault } from '../src/security/credential-vault.mjs';
import { FileMasterKeyProvider, InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const at = '2026-07-17T18:00:00.000Z';

async function fixture(t, { memoryKey = false, now = at, faultInjector = null } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-vault-'));
  const dataDir = path.join(root, 'data');
  const keyDir = path.join(root, 'keys');
  const clock = { value: now };
  const store = await Phase2Store.open({ dataDir, now: () => new Date(clock.value) });
  const keyProvider = memoryKey ? new InMemoryMasterKeyProvider() : new FileMasterKeyProvider({ keyDir });
  const vault = await CredentialVault.open({ store, keyProvider, now: () => new Date(clock.value), faultInjector });
  t.after(async () => { vault.close(); await store.close(); await fs.rm(root, { recursive: true, force: true }); });
  return { root, dataDir, keyDir, clock, store, keyProvider, vault };
}

function createAccount(store, index = 1) {
  const accountId = `90000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
  if (!store.getAccount(accountId)) store.createAccount({ id: accountId, upstreamIdentityHash: index.toString(16).padStart(64, '0'), at });
  return accountId;
}

const credentials = index => ({ accessToken: `synthetic-access-value-${index}`, refreshToken: `synthetic-refresh-value-${index}`, expiresAt: '2026-07-17T20:00:00.000Z', tokenType: 'bearer' });

test('credential vault creates separate private keys and stores no plaintext in SQLite', async t => {
  const { dataDir, keyDir, store, vault } = await fixture(t);
  const accountId = createAccount(store);
  await vault.put({ accountId, expectedGeneration: 0, credentials: credentials(1) });
  assert.equal(fsSync.statSync(keyDir).mode & 0o777, 0o700);
  assert.equal(fsSync.statSync(path.join(keyDir, 'master-v1.key')).mode & 0o777, 0o600);
  const databaseBytes = await fs.readFile(path.join(dataDir, 'phase2.sqlite'));
  assert.equal(databaseBytes.includes(Buffer.from(credentials(1).accessToken)), false);
  assert.equal(databaseBytes.includes(Buffer.from(credentials(1).refreshToken)), false);
  const row = store.getCredentialEnvelope(accountId);
  assert.deepEqual(Object.keys(row).sort(), ['account_id', 'auth_tag', 'ciphertext', 'generation', 'key_version', 'nonce', 'updated_at']);
  assert.equal(row.ciphertext.includes(Buffer.from('synthetic-')), false);
});

test('vault decrypts only through scoped callback and exposes content-free metadata', async t => {
  const { store, vault } = await fixture(t);
  const accountId = createAccount(store);
  const committed = await vault.put({ accountId, expectedGeneration: 0, credentials: credentials(1) });
  assert.equal(committed.generation, 1);
  const observed = await vault.withCredential(accountId, value => ({ access: value.accessToken, refresh: value.refreshToken, expiry: value.expiresAt }));
  assert.deepEqual(observed, { access: credentials(1).accessToken, refresh: credentials(1).refreshToken, expiry: credentials(1).expiresAt });
  assert.deepEqual(vault.metadata(accountId), { accountId, generation: 1, keyVersion: 1, updatedAt: at });
  assert.deepEqual(vault.diagnostics(), { contractVersion: 'grok-pool-credential-envelope/v1', activeKeyVersion: 1, cacheEntries: 0, encryptedEnvelopeCount: 1 });
});

test('omitted rotated refresh credential preserves prior generation while an explicit replacement wins', async t => {
  const { store, vault } = await fixture(t);
  const accountId = createAccount(store);
  await vault.put({ accountId, expectedGeneration: 0, credentials: credentials(1) });
  await vault.put({ accountId, expectedGeneration: 1, credentials: { accessToken: 'synthetic-access-value-2', expiresAt: '2026-07-17T21:00:00.000Z' } });
  assert.equal(await vault.withCredential(accountId, value => value.refreshToken), credentials(1).refreshToken);
  await vault.put({ accountId, expectedGeneration: 2, credentials: credentials(3) });
  assert.equal(await vault.withCredential(accountId, value => value.refreshToken), credentials(3).refreshToken);
  assert.equal(vault.metadata(accountId).generation, 3);
});

test('credential generation CAS gives one concurrent refresh winner and preserves coherent reference', async t => {
  const { store, vault } = await fixture(t);
  const accountId = createAccount(store);
  await vault.put({ accountId, expectedGeneration: 0, credentials: credentials(1) });
  const outcomes = await Promise.allSettled([2, 3].map(index => new Promise(resolve => setImmediate(() => resolve(vault.put({ accountId, expectedGeneration: 1, credentials: credentials(index) }))))));
  assert.equal(outcomes.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(item => item.status === 'rejected' && item.reason.code === 'compare-and-set-conflict').length, 1);
  assert.equal(vault.metadata(accountId).generation, 2);
  assert.equal(store.rawForVerification('SELECT generation FROM credential_references WHERE account_id=?', accountId)[0].generation, 2);
});

test('access cache is bounded by expiry and invalidated on credential rotation', async t => {
  const { store, vault } = await fixture(t);
  const accountId = createAccount(store);
  await vault.put({ accountId, expectedGeneration: 0, credentials: credentials(1) });
  assert.equal(await vault.withAccessToken(accountId, value => value), credentials(1).accessToken);
  assert.equal(vault.diagnostics().cacheEntries, 1);
  await vault.put({ accountId, expectedGeneration: 1, credentials: credentials(2) });
  assert.equal(vault.diagnostics().cacheEntries, 0);
  assert.equal(await vault.withAccessToken(accountId, value => value), credentials(2).accessToken);
});

test('wrong key and ciphertext tamper fail authentication without changing durable generation', async t => {
  const { dataDir, store, keyProvider, vault } = await fixture(t, { memoryKey: true });
  const accountId = createAccount(store);
  await vault.put({ accountId, expectedGeneration: 0, credentials: credentials(1) });
  const originalKey = await keyProvider.load(1);
  keyProvider.replace(1, crypto.randomBytes(32));
  await assert.rejects(vault.withCredential(accountId, () => null), error => error.code === 'credential-decryption-failed' && !error.message.includes(credentials(1).refreshToken));
  keyProvider.replace(1, originalKey); originalKey.fill(0);
  assert.equal(vault.metadata(accountId).generation, 1);
  vault.close(); await store.close();
  const database = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'));
  const tampered = Buffer.from(database.prepare('SELECT ciphertext FROM credential_envelopes WHERE account_id=?').get(accountId).ciphertext);
  tampered[0] ^= 0xff;
  database.prepare('UPDATE credential_envelopes SET ciphertext=? WHERE account_id=?').run(tampered, accountId);
  database.close();
  const reopenedStore = await Phase2Store.open({ dataDir });
  const reopenedVault = await CredentialVault.open({ store: reopenedStore, keyProvider });
  t.after(async () => { reopenedVault.close(); await reopenedStore.close(); });
  await assert.rejects(reopenedVault.withCredential(accountId, () => null), error => error.code === 'credential-decryption-failed');
  assert.equal(reopenedVault.metadata(accountId).generation, 1);
});

test('master-key rotation is all-record atomic and recovers before and after the commit boundary', async t => {
  const state = { phase: 'after-key-created' };
  const { store, keyProvider, vault } = await fixture(t, { memoryKey: true, faultInjector: phase => { if (phase === state.phase) throw new Error(`injected-${phase}`); } });
  for (let index = 1; index <= 10; index += 1) await vault.put({ accountId: createAccount(store, index), expectedGeneration: 0, credentials: credentials(index) });
  await assert.rejects(vault.rotateMasterKey(), /injected-after-key-created/);
  assert.equal(vault.diagnostics().activeKeyVersion, 1);
  state.phase = 'before-database-commit';
  await assert.rejects(vault.rotateMasterKey(), /injected-before-database-commit/);
  assert.equal(vault.diagnostics().activeKeyVersion, 1);
  assert.equal(store.rawForVerification('SELECT count(*) AS count FROM credential_envelopes WHERE key_version=1')[0].count, 10);
  state.phase = null;
  const rotated = await vault.rotateMasterKey();
  assert.deepEqual(rotated, { previousKeyVersion: 1, keyVersion: 2, rotatedCount: 10, rotatedOAuthTransactionCount: 0 });
  assert.equal(await vault.withCredential(createAccount(store, 7), value => value.refreshToken), credentials(7).refreshToken);
  state.phase = 'after-database-commit';
  await assert.rejects(vault.rotateMasterKey(), /injected-after-database-commit/);
  assert.equal(vault.diagnostics().activeKeyVersion, 3);
  assert.equal(await vault.withCredential(createAccount(store, 7), value => value.accessToken), credentials(7).accessToken);
  assert.equal((await keyProvider.load(3)).length, 32);
});

test('logical credential deletion removes envelope reference and cache without claiming SSD erasure', async t => {
  const { store, vault } = await fixture(t);
  const accountId = createAccount(store);
  await vault.put({ accountId, expectedGeneration: 0, credentials: credentials(1) });
  await vault.withAccessToken(accountId, value => value.length);
  const deleted = vault.delete({ accountId, expectedGeneration: 1 });
  assert.deepEqual(deleted, { accountId, deletedGeneration: 1, ciphertextRemoved: true, cacheEffect: 'caller-must-invalidate', physicalErasure: 'not-claimed', cacheInvalidated: true });
  assert.equal(vault.metadata(accountId), null);
  assert.equal(vault.diagnostics().cacheEntries, 0);
  assert.equal(store.rawForVerification('SELECT count(*) AS count FROM credential_references WHERE account_id=?', accountId)[0].count, 0);
});

test('vault supports exact 0 1 2 10 and 100 account cardinalities without generic secret exposure', async t => {
  const { store, vault } = await fixture(t, { memoryKey: true });
  assert.equal(vault.diagnostics().encryptedEnvelopeCount, 0);
  for (let index = 1; index <= 100; index += 1) {
    await vault.put({ accountId: createAccount(store, index), expectedGeneration: 0, credentials: credentials(index) });
    if ([1, 2, 10, 100].includes(index)) assert.equal(vault.diagnostics().encryptedEnvelopeCount, index);
  }
  assert.equal(store.listAccounts({ limit: 1000 }).every(row => !Object.keys(row).some(key => /token|secret|credential/i.test(key))), true);
});

test('missing or weakly protected master key fails closed and retains ciphertext', async t => {
  const { keyDir, store, keyProvider, vault } = await fixture(t);
  const accountId = createAccount(store);
  await vault.put({ accountId, expectedGeneration: 0, credentials: credentials(1) });
  const rowBefore = Buffer.from(store.getCredentialEnvelope(accountId).ciphertext);
  vault.close();
  await fs.chmod(path.join(keyDir, 'master-v1.key'), 0o644);
  await assert.rejects(CredentialVault.open({ store, keyProvider }), error => error.code === 'key-protection-invalid');
  assert.deepEqual(Buffer.from(store.getCredentialEnvelope(accountId).ciphertext), rowBefore);
  await fs.chmod(path.join(keyDir, 'master-v1.key'), 0o600);
  await fs.unlink(path.join(keyDir, 'master-v1.key'));
  await assert.rejects(CredentialVault.open({ store, keyProvider }), error => error.code === 'key-missing');
  assert.deepEqual(Buffer.from(store.getCredentialEnvelope(accountId).ciphertext), rowBefore);
});

test('retirement rejects an active key and removes only an unreferenced prior key', async t => {
  const { keyDir, store, vault } = await fixture(t);
  const accountId = createAccount(store);
  await vault.put({ accountId, expectedGeneration: 0, credentials: credentials(1) });
  await assert.rejects(vault.retireMasterKey(1), error => error.code === 'key-still-required');
  await vault.rotateMasterKey();
  const result = await vault.retireMasterKey(1);
  assert.deepEqual(result, { retiredVersion: 1, physicalErasure: 'not-claimed' });
  await assert.rejects(fs.access(path.join(keyDir, 'master-v1.key')));
  assert.equal(await vault.withCredential(accountId, value => value.accessToken), credentials(1).accessToken);
});
