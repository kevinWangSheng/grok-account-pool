import fs from 'node:fs';

import { Phase2Store } from '../src/storage/store.mjs';

const [dataDir, conversationId, accountId, phase] = process.argv.slice(2); if (!dataDir || !conversationId || !accountId || !['after-binding', 'after-admission', 'after-service-state'].includes(phase)) process.exit(64);
const store = await Phase2Store.open({ dataDir });
store.claimSchedulerAdmission({ requestKey: `crash-${phase}`, conversationId, selectedAccountId: accountId, perAccountLimit: 1, globalLimit: 1, maxQueued: 1, deadlineAt: new Date(Date.now() + 30000).toISOString(), decision: { policyVersion: 'crash-fixture', reasonCode: 'fixture', evaluations: [{ accountId, included: true, reasons: ['eligible'], priority: 0, configuredWeight: 1, effectiveWeight: 1, capacityClass: 'available', capacityQuality: 'authoritative', capacityFreshness: 'fresh', capacityTreatment: 'available-authoritative', active: 0, limit: 1 }] }, faultInjector: point => { if (point === phase) { fs.writeSync(1, `checkpoint:${phase}\n`); process.kill(process.pid, 'SIGKILL'); } } });
