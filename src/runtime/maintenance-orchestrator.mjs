import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { restoreBackup } from '../storage/maintenance.mjs';

export const maintenanceHandoffContractVersion = 'grok-pool-maintenance-handoff/v1';

export class MaintenanceOrchestratorError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'MaintenanceOrchestratorError'; this.code = code; this.details = Object.freeze({ ...details }); }
}

async function exists(file) { return fs.access(file).then(() => true, () => false); }

function safeStatus(journal) {
  if (!journal) return null;
  return Object.freeze({
    contractVersion: journal.contractVersion, handoffId: journal.handoffId, restoreId: journal.restoreId,
    backupId: journal.backupId, effect: journal.effect, phase: journal.phase,
    preparedAt: journal.preparedAt, updatedAt: journal.updatedAt,
    responseAcknowledged: journal.responseAcknowledged,
    recovered: journal.recovered === true,
    ...(journal.reasonCode ? { reasonCode: journal.reasonCode } : {}),
  });
}

export class MaintenanceRestoreOrchestrator {
  constructor({
    dataDir, keyProvider, getApplication, setApplication, startApplication,
    restore = restoreBackup, now = () => new Date(), journalName = '.maintenance-restore-handoff.json',
  } = {}) {
    if (typeof dataDir !== 'string' || !dataDir || !keyProvider || typeof getApplication !== 'function' || typeof setApplication !== 'function' || typeof startApplication !== 'function' || typeof restore !== 'function') throw new MaintenanceOrchestratorError('handoff-dependency-missing', 'maintenance handoff dependencies are required');
    this.dataDir = path.resolve(dataDir); this.journalPath = path.join(this.dataDir, journalName);
    this.keyProvider = keyProvider; this.getApplication = getApplication; this.setApplication = setApplication;
    this.startApplication = startApplication; this.restore = restore; this.now = now; this.running = null;
  }

  async #read() {
    if (!await exists(this.journalPath)) return null;
    let journal;
    try { journal = JSON.parse(await fs.readFile(this.journalPath, 'utf8')); } catch { throw new MaintenanceOrchestratorError('handoff-journal-invalid', 'maintenance handoff journal is invalid'); }
    if (journal.contractVersion !== maintenanceHandoffContractVersion || typeof journal.handoffId !== 'string' || typeof journal.bundleDir !== 'string') throw new MaintenanceOrchestratorError('handoff-journal-invalid', 'maintenance handoff journal is invalid');
    return journal;
  }

  async #write(journal) {
    await fs.mkdir(this.dataDir, { recursive: true, mode: 0o700 });
    const temporary = `${this.journalPath}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(temporary, `${JSON.stringify(journal, null, 2)}\n`, { mode: 0o600 });
    const handle = await fs.open(temporary, 'r'); try { await handle.sync(); } finally { await handle.close(); }
    await fs.rename(temporary, this.journalPath); await fs.chmod(this.journalPath, 0o600);
    const directory = await fs.open(this.dataDir, 'r'); try { await directory.sync(); } finally { await directory.close(); }
    return journal;
  }

  async status() { return safeStatus(await this.#read()); }

  async prepareRestore({ bundleDir, backupId, restoreId, effect } = {}) {
    for (const [name, value] of Object.entries({ bundleDir, backupId, restoreId, effect })) if (typeof value !== 'string' || !value) throw new MaintenanceOrchestratorError('handoff-input-invalid', 'maintenance handoff input is invalid', { field: name });
    const current = await this.#read();
    if (current && !['completed', 'failed', 'restart-failed'].includes(current.phase)) throw new MaintenanceOrchestratorError('handoff-conflict', 'another maintenance handoff is active', { handoffId: current.handoffId });
    const at = this.now().toISOString();
    const journal = {
      contractVersion: maintenanceHandoffContractVersion, handoffId: crypto.randomUUID(), restoreId,
      backupId, effect, bundleDir: path.resolve(bundleDir), phase: 'pending-response',
      responseAcknowledged: false, preparedAt: at, updatedAt: at, recovered: false,
    };
    await this.#write(journal);
    return Object.freeze({ pending: true, ...safeStatus(journal) });
  }

  restoreExecutor = input => this.prepareRestore(input);

  async acknowledgeResponse(handoffId) {
    const journal = await this.#read();
    if (!journal || journal.handoffId !== handoffId) throw new MaintenanceOrchestratorError('handoff-not-found', 'maintenance handoff does not exist');
    if (journal.phase !== 'pending-response') return safeStatus(journal);
    journal.phase = 'ready-for-coordinator'; journal.responseAcknowledged = true; journal.updatedAt = this.now().toISOString();
    await this.#write(journal); return safeStatus(journal);
  }

  executePending() {
    if (!this.running) this.running = this.#execute().finally(() => { this.running = null; });
    return this.running;
  }

  async #startReplacement(journal) {
    journal.phase = 'restarting'; journal.updatedAt = this.now().toISOString(); await this.#write(journal);
    const replacement = await this.startApplication();
    if (!replacement || replacement.runtime?.status?.().ready !== true) {
      try { await replacement?.shutdown?.(); } catch {}
      throw new MaintenanceOrchestratorError('replacement-not-ready', 'replacement application is not ready');
    }
    this.setApplication(replacement);
    return replacement;
  }

  async #execute() {
    const journal = await this.#read();
    if (!journal) throw new MaintenanceOrchestratorError('handoff-not-found', 'maintenance handoff does not exist');
    if (journal.phase === 'completed') return safeStatus(journal);
    if (!journal.responseAcknowledged || journal.phase === 'pending-response') throw new MaintenanceOrchestratorError('response-ack-required', 'restore cannot start before the confirmation response finishes');
    // Once the restore is durably marked complete, resume must only rebuild the
    // application. Replaying the destructive restore is neither necessary nor safe.
    if (journal.phase === 'restored' || journal.phase === 'restarting' || journal.phase === 'restart-failed') {
      try {
        await this.#startReplacement(journal); journal.phase = 'completed'; journal.updatedAt = this.now().toISOString(); await this.#write(journal); return safeStatus(journal);
      } catch (error) { journal.phase = 'restart-failed'; journal.reasonCode = error.code ?? 'replacement-start-failed'; journal.updatedAt = this.now().toISOString(); await this.#write(journal); throw error; }
    }
    const application = this.getApplication();
    try {
      journal.phase = 'draining'; journal.updatedAt = this.now().toISOString(); await this.#write(journal);
      if (application) await application.shutdown();
      if (application && application.runtime?.status?.().state !== 'stopped') throw new MaintenanceOrchestratorError('application-not-stopped', 'application did not release the maintenance window');
      this.setApplication(null);
      journal.phase = 'stopped'; journal.updatedAt = this.now().toISOString(); await this.#write(journal);
      journal.phase = 'restoring'; journal.updatedAt = this.now().toISOString(); await this.#write(journal);
      const restored = await this.restore({ bundleDir: journal.bundleDir, dataDir: this.dataDir, keyProvider: this.keyProvider });
      journal.recovered = restored?.recovered === true; journal.phase = 'restored'; journal.updatedAt = this.now().toISOString(); await this.#write(journal);
      await this.#startReplacement(journal);
      journal.phase = 'completed'; journal.reasonCode = null; journal.updatedAt = this.now().toISOString(); await this.#write(journal);
      return safeStatus(journal);
    } catch (error) {
      journal.reasonCode = error?.code ?? 'maintenance-handoff-failed';
      if (['restored', 'restarting'].includes(journal.phase)) journal.phase = 'restart-failed'; else journal.phase = 'failed';
      journal.updatedAt = this.now().toISOString(); await this.#write(journal);
      const current = this.getApplication();
      if (current && current.runtime?.status?.().ready !== true) this.setApplication(null);
      if (!this.getApplication()) {
        try { await this.#startReplacement(journal); journal.phase = 'failed'; journal.recovered = true; journal.updatedAt = this.now().toISOString(); await this.#write(journal); }
        catch (restartError) { journal.phase = 'restart-failed'; journal.reasonCode = restartError.code ?? journal.reasonCode; journal.updatedAt = this.now().toISOString(); await this.#write(journal); }
      }
      throw new MaintenanceOrchestratorError('maintenance-handoff-failed', 'maintenance handoff failed', { handoffId: journal.handoffId, phase: journal.phase, reasonCode: journal.reasonCode });
    }
  }

  async resume() {
    const journal = await this.#read();
    if (!journal) return null;
    if (journal.phase === 'pending-response') return safeStatus(journal);
    if (journal.phase === 'completed') return safeStatus(journal);
    // A failed restore that successfully restarted the application is terminal.
    // Retrying the destructive restore requires a new explicit confirmation.
    if (journal.phase === 'failed' && journal.recovered === true) return safeStatus(journal);
    return this.executePending();
  }
}

export function acknowledgeRestoreAfterResponse(response, orchestrator, handoffId, { onError = () => {} } = {}) {
  let acknowledged = false;
  response.once('finish', () => {
    if (acknowledged) return; acknowledged = true;
    void orchestrator.acknowledgeResponse(handoffId).then(() => orchestrator.executePending()).catch(onError);
  });
}
