import fs from 'node:fs';

import { CredentialVault } from '../src/security/credential-vault.mjs';
import { FileMasterKeyProvider } from '../src/security/key-provider.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const [dataDir, keyDir, accountId, phase] = process.argv.slice(2);
if (!dataDir || !keyDir || !accountId || !['after-refresh-begin', 'after-credential-commit'].includes(phase)) process.exit(64);
const store = await Phase2Store.open({ dataDir }); const vault = await CredentialVault.open({ store, keyProvider: new FileMasterKeyProvider({ keyDir }) });
const account = store.getAccount(accountId); const generation = vault.metadata(accountId).generation;
store.beginAccountRefresh({ accountId, expectedAccountVersion: account.version, baseGeneration: generation });
if (phase === 'after-credential-commit') await vault.put({ accountId, expectedGeneration: generation, credentials: { accessToken: 'crash-access', refreshToken: 'crash-refresh', expiresAt: new Date(Date.now() + 3600000).toISOString() } });
fs.writeSync(1, `checkpoint:${phase}\n`);
await new Promise(() => {});
