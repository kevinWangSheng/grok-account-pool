import fs from 'node:fs';
import { Phase2Store } from '../src/storage/store.mjs';

const [dataDir, migrationId, phase] = process.argv.slice(2); if (!dataDir || !migrationId || !['after-binding', 'after-migration', 'after-history', 'after-commit'].includes(phase)) process.exit(64);
const store = await Phase2Store.open({ dataDir }); const migration = store.getMigration(migrationId); const binding = store.getBinding(migration.conversation_id);
store.commitMigrationBinding({ migrationId, expectedMigrationVersion: migration.version, expectedBindingVersion: binding.version, faultInjector: point => { if (point === phase) { fs.writeSync(1, `checkpoint:${phase}\n`); process.kill(process.pid, 'SIGKILL'); } } });
fs.writeSync(1, `checkpoint:${phase}\n`); process.kill(process.pid, 'SIGKILL');
