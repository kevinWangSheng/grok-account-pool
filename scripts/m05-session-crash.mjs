import fs from 'node:fs';
import { SessionService } from '../src/sessions/service.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const [dataDir, clientId, conversationId, turnId, phase] = process.argv.slice(2); if (!dataDir || !clientId || !conversationId || !turnId || !['after-conversation', 'after-mappings', 'after-turn', 'after-commit'].includes(phase)) process.exit(64);
const store = await Phase2Store.open({ dataDir }); const service = new SessionService({ store });
service.begin({ clientId, conversationId, turnId, operation: 'new', contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'unknown', upstreamIdentities: [{ namespace: 'upstream-session', value: `crash-${conversationId}`, source: 'fixture', quality: 'derived' }], faultInjector: point => { if (point === phase) { fs.writeSync(1, `checkpoint:${phase}\n`); process.kill(process.pid, 'SIGKILL'); } } });
fs.writeSync(1, `checkpoint:${phase}\n`); await new Promise(() => {});
