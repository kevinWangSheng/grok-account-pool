import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { CredentialVault } from '../src/security/credential-vault.mjs';
import { FileMasterKeyProvider } from '../src/security/key-provider.mjs';
import { createConsistentBackup, restoreBackup, validateBackup } from '../src/storage/maintenance.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m09-measure-'));
const dataDir = path.join(root, 'source');
const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(root, 'keys') });
let store;
let vault;
try {
  store = await Phase2Store.open({ dataDir });
  vault = await CredentialVault.open({ store, keyProvider });
  for (let index = 1; index <= 100; index += 1) {
    const accountId = `c0000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
    store.createAccount({ id: accountId, upstreamIdentityHash: index.toString(16).padStart(64, '0') });
    await vault.put({ accountId, expectedGeneration: 0, credentials: { accessToken: `measurement-access-${index}`, refreshToken: `measurement-refresh-${index}`, expiresAt: '2030-01-01T00:00:00.000Z' } });
  }
  const bundleDir = path.join(root, 'snapshot');
  const backupStart = performance.now();
  await createConsistentBackup({ store, destination: bundleDir, keyProvider });
  const backupMs = performance.now() - backupStart;
  const validationStart = performance.now();
  await validateBackup({ bundleDir, keyProvider });
  const validationMs = performance.now() - validationStart;
  vault.close(); vault = null; await store.close(); store = null;
  const restoreStart = performance.now();
  const restored = await restoreBackup({ bundleDir, dataDir: path.join(root, 'restored'), keyProvider });
  const restoreMs = performance.now() - restoreStart;
  const [database, backupDatabase, manifest] = await Promise.all([
    fs.stat(path.join(dataDir, 'phase2.sqlite')), fs.stat(path.join(bundleDir, 'database.sqlite')), fs.stat(path.join(bundleDir, 'manifest.json')),
  ]);
  console.log(JSON.stringify({ accountCount: 100, credentialCount: restored.credentialCount, databaseBytes: database.size, backupDatabaseBytes: backupDatabase.size, manifestBytes: manifest.size, backupMs, validationMs, restoreMs }, null, 2));
} finally {
  vault?.close(); await store?.close().catch(() => {});
  await fs.rm(root, { recursive: true, force: true });
}
