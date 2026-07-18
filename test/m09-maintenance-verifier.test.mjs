import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { CredentialVault } from '../src/security/credential-vault.mjs';
import { FileMasterKeyProvider, InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';
import { createConsistentBackup, restoreBackup, validateBackup } from '../src/storage/maintenance.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const at = '2026-07-17T20:00:00.000Z';
const accountId = 'b0000000-0000-4000-8000-000000000001';

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-maintenance-verifier-'));
  const dataDir = path.join(root, 'source');
  const keyDir = path.join(root, 'keys');
  const store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  store.createAccount({ id: accountId, upstreamIdentityHash: 'e'.repeat(64), at });
  const keyProvider = new FileMasterKeyProvider({ keyDir });
  const vault = await CredentialVault.open({ store, keyProvider, now: () => new Date(at) });
  await vault.put({ accountId, expectedGeneration: 0, credentials: { accessToken: 'verifier-access-canary', refreshToken: 'verifier-refresh-canary', expiresAt: '2026-07-17T22:00:00.000Z' } });
  t.after(async () => { vault.close(); await store.close(); await fs.rm(root, { recursive: true, force: true }); });
  return { root, dataDir, keyDir, store, vault, keyProvider };
}

function canonicalDatabase(databasePath) {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row => row.name);
    return Object.fromEntries(tables.map(table => {
      const columns = database.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
      const rows = database.prepare(`SELECT * FROM ${table}`).all().map(row => Object.fromEntries(columns.map(column => {
        const value = row[column];
        return [column, value instanceof Uint8Array ? `hex:${Buffer.from(value).toString('hex')}` : value];
      }))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
      return [table, rows];
    }));
  } finally { database.close(); }
}

test('M09-V02 independently authenticates backup bytes and matches every restored logical row', async t => {
  const fixture = await setup(t);
  const bundleDir = path.join(fixture.root, 'snapshot');
  await createConsistentBackup({ store: fixture.store, destination: bundleDir, keyProvider: fixture.keyProvider, now: () => new Date(at) });
  const manifest = JSON.parse(await fs.readFile(path.join(bundleDir, 'manifest.json')));
  const databaseBytes = await fs.readFile(path.join(bundleDir, 'database.sqlite'));
  assert.equal(crypto.createHash('sha256').update(databaseBytes).digest('hex'), manifest.databaseSha256);
  const { authentication, ...unsigned } = manifest;
  const key = await fixture.keyProvider.load(manifest.authenticationKeyVersion);
  const independentMac = crypto.createHmac('sha256', key).update(JSON.stringify(unsigned)).digest('hex'); key.fill(0);
  assert.equal(independentMac, authentication);
  assert.equal(databaseBytes.includes(Buffer.from('verifier-access-canary')), false);
  assert.equal(databaseBytes.includes(Buffer.from('verifier-refresh-canary')), false);
  const oracle = canonicalDatabase(path.join(bundleDir, 'database.sqlite'));
  fixture.vault.close(); await fixture.store.close();
  const restoredDir = path.join(fixture.root, 'restored');
  await restoreBackup({ bundleDir, dataDir: restoredDir, keyProvider: fixture.keyProvider });
  const restored = canonicalDatabase(path.join(restoredDir, 'phase2.sqlite'));
  assert.deepEqual(restored, oracle);
  const restoredStore = await Phase2Store.open({ dataDir: restoredDir });
  const restoredVault = await CredentialVault.open({ store: restoredStore, keyProvider: fixture.keyProvider });
  assert.equal((await restoredVault.verifyAll()).verified, 1);
  restoredVault.close(); await restoredStore.close();
});

test('M09-V02 independent rejection oracle preserves active target for manifest key and database failures', async t => {
  const fixture = await setup(t);
  const bundleDir = path.join(fixture.root, 'snapshot');
  await createConsistentBackup({ store: fixture.store, destination: bundleDir, keyProvider: fixture.keyProvider });
  fixture.vault.close(); await fixture.store.close();
  const targetDir = path.join(fixture.root, 'target');
  const target = await Phase2Store.open({ dataDir: targetDir });
  const targetId = 'b0000000-0000-4000-8000-000000000002';
  target.createAccount({ id: targetId, upstreamIdentityHash: 'f'.repeat(64), at });
  await target.close();
  const targetOracle = canonicalDatabase(path.join(targetDir, 'phase2.sqlite'));

  await assert.rejects(validateBackup({ bundleDir, keyProvider: new InMemoryMasterKeyProvider() }), error => error.code === 'key-missing');
  assert.deepEqual(canonicalDatabase(path.join(targetDir, 'phase2.sqlite')), targetOracle);
  const databasePath = path.join(bundleDir, 'database.sqlite');
  const bytes = await fs.readFile(databasePath); bytes[Math.floor(bytes.length / 2)] ^= 0xff; await fs.writeFile(databasePath, bytes, { mode: 0o600 });
  await assert.rejects(restoreBackup({ bundleDir, dataDir: targetDir, keyProvider: fixture.keyProvider }), error => ['backup-hash-mismatch', 'database-corrupt'].includes(error.code));
  assert.deepEqual(canonicalDatabase(path.join(targetDir, 'phase2.sqlite')), targetOracle);
});
