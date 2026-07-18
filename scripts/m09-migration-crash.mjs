import fs from 'node:fs';

import { FileMasterKeyProvider } from '../src/security/key-provider.mjs';
import { migrateStore } from '../src/storage/maintenance.mjs';

const [dataDir, keyDir, backupRoot, crashPhase] = process.argv.slice(2);
if (!dataDir || !keyDir || !backupRoot || !crashPhase) process.exit(64);

await migrateStore({
  dataDir, keyProvider: new FileMasterKeyProvider({ keyDir }), backupRoot,
  faultInjector: phase => {
    if (phase !== crashPhase) return;
    fs.writeSync(1, `checkpoint:${phase}\n`);
    if (phase === 'after-schema-before-commit') process.kill(process.pid, 'SIGKILL');
    return new Promise(() => {});
  },
});
