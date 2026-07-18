import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const JOURNAL = 'restore-journal.json';
const SAFE_FILE = /^\.?[a-z0-9][a-z0-9._-]{0,126}$/i;

export class RestoreRecoveryError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'RestoreRecoveryError';
    this.code = code;
  }
}

async function exists(file) {
  return fs.access(file).then(() => true, () => false);
}

async function syncDirectory(directory) {
  const handle = await fs.open(directory, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

function entryPath(dataDir, name) {
  if (name === null) return null;
  if (typeof name !== 'string' || !SAFE_FILE.test(name) || path.basename(name) !== name) throw new RestoreRecoveryError('restore-journal-invalid', 'restore journal is invalid');
  return path.join(dataDir, name);
}

export async function writeRestoreJournal(dataDir, journal) {
  const target = path.join(dataDir, JOURNAL);
  const temporary = path.join(dataDir, `.restore-journal-${crypto.randomUUID()}.tmp`);
  const handle = await fs.open(temporary, 'wx', 0o600);
  try { await handle.writeFile(`${JSON.stringify(journal)}\n`); await handle.sync(); } finally { await handle.close(); }
  await fs.rename(temporary, target);
  await fs.chmod(target, 0o600);
  await syncDirectory(dataDir);
}

export async function clearRestoreJournal(dataDir) {
  await fs.unlink(path.join(dataDir, JOURNAL)).catch(error => { if (error?.code !== 'ENOENT') throw error; });
  await syncDirectory(dataDir);
}

export async function recoverInterruptedRestore(dataDir) {
  const journalPath = path.join(dataDir, JOURNAL);
  let journal;
  try { journal = JSON.parse(await fs.readFile(journalPath, 'utf8')); }
  catch (error) {
    if (error?.code === 'ENOENT') return Object.freeze({ recovered: false });
    throw new RestoreRecoveryError('restore-journal-invalid', 'restore journal is invalid');
  }
  if (!journal || journal.contractVersion !== 'grok-pool-restore-journal/v1' || !['prepared', 'old-moved', 'new-installed', 'verified'].includes(journal.phase)) throw new RestoreRecoveryError('restore-journal-invalid', 'restore journal is invalid');
  const activeDatabase = path.join(dataDir, 'phase2.sqlite');
  const activeMarker = path.join(dataDir, 'schema.json');
  const stageDatabase = entryPath(dataDir, journal.stageDatabase);
  const stageMarker = entryPath(dataDir, journal.stageMarker);
  const rollbackDatabase = entryPath(dataDir, journal.rollbackDatabase);
  const rollbackMarker = entryPath(dataDir, journal.rollbackMarker);
  if ((stageDatabase === null) !== (stageMarker === null) || stageDatabase === null || (rollbackDatabase === null) !== (rollbackMarker === null)) throw new RestoreRecoveryError('restore-journal-invalid', 'restore journal is invalid');

  const removeStage = async () => {
    if (stageDatabase) await fs.unlink(stageDatabase).catch(() => {});
    if (stageMarker) await fs.unlink(stageMarker).catch(() => {});
  };
  const removeRollback = async () => {
    if (rollbackDatabase) await fs.unlink(rollbackDatabase).catch(() => {});
    if (rollbackMarker) await fs.unlink(rollbackMarker).catch(() => {});
  };
  const restoreOld = async () => {
    if (rollbackDatabase && (!(await exists(rollbackDatabase)) || !(await exists(rollbackMarker)))) throw new RestoreRecoveryError('restore-recovery-incomplete', 'restore rollback state is incomplete');
    await fs.unlink(activeDatabase).catch(() => {});
    await fs.unlink(activeMarker).catch(() => {});
    if (rollbackDatabase && await exists(rollbackDatabase)) await fs.rename(rollbackDatabase, activeDatabase);
    if (rollbackMarker && await exists(rollbackMarker)) await fs.rename(rollbackMarker, activeMarker);
    await removeStage();
  };

  if (journal.phase === 'prepared') await removeStage();
  else if (journal.phase === 'old-moved' || journal.phase === 'new-installed') await restoreOld();
  else if (journal.phase === 'verified') { await removeStage(); await removeRollback(); }
  await fs.unlink(journalPath);
  await syncDirectory(dataDir);
  return Object.freeze({ recovered: true, phase: journal.phase, outcome: journal.phase === 'verified' ? 'committed-cleanup' : 'rolled-back' });
}

export const restoreJournalFilename = JOURNAL;
