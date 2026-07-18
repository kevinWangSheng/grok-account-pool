import fs from 'node:fs';

import { FileMasterKeyProvider } from '../src/security/key-provider.mjs';
import { restoreBackup } from '../src/storage/maintenance.mjs';

const [bundleDir, dataDir, keyDir, crashPhase] = process.argv.slice(2);
if (!bundleDir || !dataDir || !keyDir || !crashPhase) process.exit(64);

await restoreBackup({
  bundleDir, dataDir, keyProvider: new FileMasterKeyProvider({ keyDir }),
  faultInjector: phase => {
    if (phase !== crashPhase) return;
    fs.writeSync(1, `checkpoint:${phase}\n`);
    return new Promise(() => {});
  },
});
