import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { createConsistentBackup, validateBackup } from './maintenance.mjs';

export const managementMaintenanceContractVersion = 'grok-pool-management-maintenance/v1';

export class MaintenanceServiceError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'MaintenanceServiceError'; this.code = code; this.details = Object.freeze({ ...details }); Object.defineProperty(this, 'transactionSafe', { value: true }); }
}

function sign(payload, key) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', key).update(body).digest('base64url')}`;
}

function verify(token, key) {
  const [body, signature, extra] = String(token).split('.');
  if (!body || !signature || extra) throw new MaintenanceServiceError('restore-confirmation-invalid', 'restore confirmation is invalid');
  const expected = crypto.createHmac('sha256', key).update(body).digest(); const actual = Buffer.from(signature, 'base64url');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) throw new MaintenanceServiceError('restore-confirmation-invalid', 'restore confirmation is invalid');
  try { return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { throw new MaintenanceServiceError('restore-confirmation-invalid', 'restore confirmation is invalid'); }
}

export class ManagementMaintenanceService {
  #usedConfirmations = new Set();
  constructor({ store, keyProvider, backupRoot, confirmationKey, restoreExecutor = null, now = () => new Date() } = {}) {
    if (!store || !keyProvider || typeof backupRoot !== 'string' || !backupRoot || ((!Buffer.isBuffer(confirmationKey) && typeof confirmationKey !== 'string') || confirmationKey.length < 32)) throw new MaintenanceServiceError('maintenance-dependency-missing', 'maintenance dependencies are required');
    this.store = store; this.keyProvider = keyProvider; this.backupRoot = path.resolve(backupRoot); this.confirmationKey = confirmationKey; this.restoreExecutor = restoreExecutor; this.now = now;
  }

  #catalog() { const row = this.store.getSetting('maintenance-catalog'); return row ? { row, value: JSON.parse(row.value_json) } : { row: null, value: { backups: {}, restores: {} } }; }
  #save(catalog, at) { return this.store.setSetting('maintenance-catalog', catalog.value, { expectedVersion: catalog.row?.version ?? null, at }); }
  #audit({ action, target, actor, payload, at }) { const auditId = crypto.randomUUID(); this.store.appendAudit({ auditId, actorType: actor, action, targetType: 'maintenance', targetPseudonym: target, observedAt: at, payload }); return auditId; }

  listBackups() { return Object.freeze(Object.values(this.#catalog().value.backups).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(value => Object.freeze({ ...value }))); }
  status(id) { const catalog = this.#catalog().value; const value = catalog.backups[id] ?? catalog.restores[id]; return value ? Object.freeze({ ...value }) : null; }

  async createBackup({ actor = 'local-operator', purpose = 'operator-backup' } = {}) {
    await fs.mkdir(this.backupRoot, { recursive: true, mode: 0o700 });
    const backupId = crypto.randomUUID(); const destination = path.join(this.backupRoot, backupId); const at = this.now().toISOString();
    const result = await createConsistentBackup({ store: this.store, destination, keyProvider: this.keyProvider, now: this.now, purpose });
    const catalog = this.#catalog();
    const dto = { kind: 'backup', backupId, status: 'succeeded', createdAt: at, schemaVersion: result.manifest.schemaVersion, bytes: result.manifest.databaseBytes, protectedRecordCount: result.manifest.credentialCount, download: { available: true, mediaType: 'application/x-directory', filename: `grok-pool-backup-${backupId}.bundle` } };
    catalog.value.backups[backupId] = dto; this.#save(catalog, at);
    const auditId = this.#audit({ action: 'backup.create', target: backupId, actor, payload: { status: dto.status, schemaVersion: dto.schemaVersion, bytes: dto.bytes }, at });
    return Object.freeze({ ...dto, auditId });
  }

  async preflightRestore({ backupId, effect = 'replace-active-state', actor = 'local-operator', ttlMs = 60_000 } = {}) {
    const catalog = this.#catalog(); const backup = catalog.value.backups[backupId];
    if (!backup) throw new MaintenanceServiceError('backup-not-found', 'backup is not available');
    const validated = await validateBackup({ bundleDir: path.join(this.backupRoot, backupId), keyProvider: this.keyProvider });
    const at = this.now(); const restoreId = crypto.randomUUID(); const nonce = crypto.randomUUID(); const expiresAt = new Date(at.getTime() + ttlMs).toISOString();
    const payload = { version: 1, restoreId, backupId, effect, schemaVersion: validated.manifest.schemaVersion, expiresAt, nonce };
    const dto = { kind: 'restore', restoreId, backupId, status: 'preflight-passed', effect, schemaVersion: validated.manifest.schemaVersion, createdAt: at.toISOString(), expiresAt };
    catalog.value.restores[restoreId] = dto; this.#save(catalog, at.toISOString());
    const auditId = this.#audit({ action: 'restore.preflight', target: restoreId, actor, payload: { backupId, effect, schemaVersion: dto.schemaVersion, status: dto.status }, at: at.toISOString() });
    return Object.freeze({ ...dto, confirmation: sign(payload, this.confirmationKey), auditId });
  }

  async confirmRestore({ confirmation, actor = 'local-operator', idempotencyKey } = {}) {
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 16) throw new MaintenanceServiceError('idempotency-key-invalid', 'idempotency key is invalid');
    const payload = verify(confirmation, this.confirmationKey);
    const operationType = `restore.confirm:${payload.restoreId}`;
    const existing = this.store.getIdempotency(idempotencyKey);
    if (existing) {
      if (existing.operation_type !== operationType) throw new MaintenanceServiceError('idempotency-conflict', 'idempotency key was used for another restore');
      return Object.freeze({ replayed: true, ...this.status(existing.result_reference) });
    }
    if (Date.parse(payload.expiresAt) <= this.now().getTime()) throw new MaintenanceServiceError('restore-confirmation-expired', 'restore confirmation expired');
    if (this.#usedConfirmations.has(payload.nonce)) throw new MaintenanceServiceError('restore-confirmation-replayed', 'restore confirmation was already used');
    const catalog = this.#catalog(); const current = catalog.value.restores[payload.restoreId];
    if (!current || current.backupId !== payload.backupId || current.effect !== payload.effect || current.expiresAt !== payload.expiresAt) throw new MaintenanceServiceError('restore-preflight-stale', 'restore preflight no longer matches');
    this.#usedConfirmations.add(payload.nonce); const at = this.now().toISOString();
    if (!this.restoreExecutor) {
      const blocked = { ...current, status: 'blocked', reasonCode: 'runtime-restart-orchestrator-required', updatedAt: at };
      catalog.value.restores[payload.restoreId] = blocked; this.#save(catalog, at);
      const auditId = this.#audit({ action: 'restore.blocked', target: payload.restoreId, actor, payload: { backupId: payload.backupId, effect: payload.effect, status: 'blocked', reasonCode: blocked.reasonCode }, at });
      this.store.recordIdempotency({ operationKey: idempotencyKey, operationType, resultReference: payload.restoreId, at });
      return Object.freeze({ replayed: false, ...blocked, auditId });
    }
    current.status = 'running'; current.updatedAt = at; this.#save(catalog, at);
    try {
      const result = await this.restoreExecutor({ bundleDir: path.join(this.backupRoot, payload.backupId), backupId: payload.backupId, restoreId: payload.restoreId, effect: payload.effect });
      if (result?.pending === true && typeof result.handoffId === 'string') {
        const nextCatalog = this.#catalog(); const accepted = { ...nextCatalog.value.restores[payload.restoreId], status: 'accepted', phase: result.phase ?? 'pending-response', handoffId: result.handoffId, updatedAt: this.now().toISOString() };
        nextCatalog.value.restores[payload.restoreId] = accepted; this.#save(nextCatalog, accepted.updatedAt);
        const auditId = this.#audit({ action: 'restore.accepted', target: payload.restoreId, actor, payload: { backupId: payload.backupId, effect: payload.effect, status: 'accepted', phase: accepted.phase }, at: accepted.updatedAt });
        this.store.recordIdempotency({ operationKey: idempotencyKey, operationType, resultReference: payload.restoreId, at: accepted.updatedAt });
        return Object.freeze({ replayed: false, pending: true, ...accepted, auditId });
      }
      const nextCatalog = this.#catalog(); const completed = { ...nextCatalog.value.restores[payload.restoreId], status: 'succeeded', updatedAt: this.now().toISOString(), recovered: result?.recovered === true };
      nextCatalog.value.restores[payload.restoreId] = completed; this.#save(nextCatalog, completed.updatedAt);
      const auditId = this.#audit({ action: 'restore.succeeded', target: payload.restoreId, actor, payload: { backupId: payload.backupId, effect: payload.effect, status: 'succeeded', recovered: completed.recovered }, at: completed.updatedAt });
      this.store.recordIdempotency({ operationKey: idempotencyKey, operationType, resultReference: payload.restoreId, at: completed.updatedAt });
      return Object.freeze({ replayed: false, ...completed, auditId });
    } catch (error) {
      const nextCatalog = this.#catalog(); const failed = { ...nextCatalog.value.restores[payload.restoreId], status: 'failed', reasonCode: error?.code ?? 'restore-executor-failed', updatedAt: this.now().toISOString() };
      nextCatalog.value.restores[payload.restoreId] = failed; this.#save(nextCatalog, failed.updatedAt);
      this.#audit({ action: 'restore.failed', target: payload.restoreId, actor, payload: { backupId: payload.backupId, effect: payload.effect, status: 'failed', reasonCode: failed.reasonCode }, at: failed.updatedAt });
      throw new MaintenanceServiceError('restore-failed', 'restore orchestration failed', { restoreId: payload.restoreId });
    }
  }
}
