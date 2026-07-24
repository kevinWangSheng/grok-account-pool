import fs from 'node:fs';

import { PoolPolicyService } from '../src/scheduling/pool-policy-service.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

// Crash fixture for M04-T03: activates a pool policy version and SIGKILLs the process at
// a named transaction checkpoint. The parent test reopens the store and asserts that the
// version row, active pointer, activation record, audit event and idempotency record are
// either all present or all absent (activation atomicity).
const [dataDir, phase, expectedSequence = '0'] = process.argv.slice(2);
if (!dataDir || !['after-version', 'after-state', 'after-activation', 'after-audit'].includes(phase) || !/^[0-9]+$/.test(expectedSequence)) process.exit(64);
const store = await Phase2Store.open({ dataDir });
const service = new PoolPolicyService({ store });
await service.activate({
  draft: { concurrency: { perAccountLimit: 2, globalLimit: 8 } },
  expectedActivationSequence: Number(expectedSequence),
  actor: 'crash-fixture', reason: `crash-${phase}`, idempotencyKey: `crash-fixture-${phase}-00000000`,
  faultInjector: point => { if (point === phase) { fs.writeSync(1, `checkpoint:${phase}\n`); process.kill(process.pid, 'SIGKILL'); } },
});
fs.writeSync(1, 'committed\n');
await store.close();
