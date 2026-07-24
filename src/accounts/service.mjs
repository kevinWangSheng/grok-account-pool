import crypto from 'node:crypto';

import { StorageError } from '../storage/store.mjs';

export const accountControlContractVersion = 'grok-pool-account-controls/v1';
const OPERATIONS = new Set(['enable', 'disable', 'drain', 'remove', 'set-label', 'set-priority', 'set-weight']);

export class AccountControlError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'AccountControlError';
    this.code = code;
    this.details = Object.freeze({ ...details });
    Object.defineProperty(this, 'transactionSafe', { value: true });
  }
}

function stableUuid(value) {
  const bytes = crypto.createHash('sha256').update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function validReason(reasonCode) {
  if (typeof reasonCode !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,127}$/.test(reasonCode)) throw new AccountControlError('invalid-reason', 'reason code is invalid');
  return reasonCode;
}

function mapStorageError(error) {
  if (error instanceof AccountControlError) return error;
  if (error instanceof StorageError) return new AccountControlError(error.code, error.message, error.details);
  return new AccountControlError('account-control-failed', 'account control failed');
}

export class AccountService {
  constructor({ store, pseudonymKey, now = () => new Date() } = {}) {
    if (!store) throw new AccountControlError('store-required', 'account store is required');
    if ((typeof pseudonymKey !== 'string' && !Buffer.isBuffer(pseudonymKey)) || pseudonymKey.length < 16) throw new AccountControlError('pseudonym-key-invalid', 'pseudonym key must contain at least 16 bytes');
    this.store = store;
    this.pseudonymKey = pseudonymKey;
    this.now = now;
  }

  pseudonym(accountId) {
    return `acct-${crypto.createHmac('sha256', this.pseudonymKey).update(accountId).digest('hex').slice(0, 16)}`;
  }

  list(options) {
    return this.store.listAccounts(options);
  }

  readSnapshot(operation) {
    if (typeof operation !== 'function') throw new AccountControlError('snapshot-operation-invalid', 'account snapshot operation is invalid');
    return this.store.readSnapshot(operation);
  }

  register({ id, upstreamIdentityHash, label = null, authorizationState = 'unknown', idempotencyKey, actorType = 'system', reasonCode = 'account.registered' }) {
    validReason(reasonCode);
    return this.#mutate({ idempotencyKey, operationType: 'account.register', accountId: id, execute: () => {
      const at = this.now().toISOString();
      const account = this.store.createAccount({ id, upstreamIdentityHash, label, authorizationState, at });
      return this.#auditResult({ account, operation: 'register', actorType, reasonCode, previous: null, at });
    } });
  }

  control({ accountId, operation, expectedVersion, idempotencyKey, actorType = 'operator', reasonCode, value }) {
    if (!OPERATIONS.has(operation)) throw new AccountControlError('unsupported-operation', 'account operation is unsupported');
    validReason(reasonCode);
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new AccountControlError('invalid-version', 'expected version is invalid');
    return this.#mutate({ idempotencyKey, operationType: `account.${operation}`, accountId, execute: () => {
      const previous = this.store.getAccount(accountId);
      if (!previous) throw new AccountControlError('account-not-found', 'account does not exist');
      if (previous.version !== expectedVersion) throw new AccountControlError('compare-and-set-conflict', 'account version changed');
      const changes = this.#changes(previous, operation, value);
      if (operation === 'remove' && this.store.countUnreleasedBindings(accountId) > 0) throw new AccountControlError('account-has-bindings', 'account cannot be removed while bindings remain');
      const at = this.now().toISOString();
      const account = this.store.updateAccount(accountId, expectedVersion, changes, at);
      return this.#auditResult({ account, operation, actorType, reasonCode, previous, at });
    } });
  }

  removeWithCleanup({ accountId, expectedVersion, idempotencyKey, actorType = 'operator', reasonCode, cleanup }) {
    if (typeof cleanup !== 'function') throw new AccountControlError('invalid-cleanup', 'account removal cleanup is required');
    const existing = this.store.getIdempotency(idempotencyKey);
    if (existing) return this.control({ accountId, operation: 'remove', expectedVersion, idempotencyKey, actorType, reasonCode });
    const account = this.store.getAccount(accountId);
    if (!account) throw new AccountControlError('account-not-found', 'account does not exist');
    if (account.version !== expectedVersion) throw new AccountControlError('compare-and-set-conflict', 'account version changed');
    this.#changes(account, 'remove');
    if (this.store.countUnreleasedBindings(accountId) > 0) throw new AccountControlError('account-has-bindings', 'account cannot be removed while bindings remain');
    cleanup({ account, at: this.now().toISOString() });
    return this.control({ accountId, operation: 'remove', expectedVersion, idempotencyKey, actorType, reasonCode });
  }

  #mutate({ idempotencyKey, operationType, accountId, execute }) {
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 8 || idempotencyKey.length > 256) throw new AccountControlError('idempotency-key-invalid', 'idempotency key is invalid');
    try {
      return this.store.transaction(() => {
        const existing = this.store.getIdempotency(idempotencyKey);
        if (existing) {
          if (existing.operation_type !== operationType) throw new AccountControlError('idempotency-conflict', 'idempotency key was used for another operation');
          const audit = this.store.getAudit(existing.result_reference);
          if (!audit) throw new AccountControlError('idempotency-result-missing', 'idempotency result is missing');
          return Object.freeze({ replayed: true, accountId, auditId: audit.audit_id, result: Object.freeze(JSON.parse(audit.payload_json)) });
        }
        const outcome = execute();
        this.store.recordIdempotency({ operationKey: idempotencyKey, operationType, resultReference: outcome.auditId, at: outcome.result.observedAt });
        return Object.freeze({ replayed: false, accountId, ...outcome });
      });
    } catch (error) { throw mapStorageError(error); }
  }

  #changes(previous, operation, value) {
    if (previous.administrative_state === 'removed') throw new AccountControlError('account-removed', 'removed account is terminal');
    if (operation === 'enable') {
      if (!['disabled', 'draining'].includes(previous.administrative_state)) throw new AccountControlError('invalid-transition', 'account cannot be enabled from current state');
      return { administrativeState: 'enabled' };
    }
    if (operation === 'disable') {
      if (!['enabled', 'draining'].includes(previous.administrative_state)) throw new AccountControlError('invalid-transition', 'account cannot be disabled from current state');
      return { administrativeState: 'disabled' };
    }
    if (operation === 'drain') {
      if (previous.administrative_state !== 'enabled') throw new AccountControlError('invalid-transition', 'account can drain only from enabled');
      return { administrativeState: 'draining' };
    }
    if (operation === 'remove') {
      if (previous.administrative_state !== 'disabled') throw new AccountControlError('invalid-transition', 'account must be disabled before removal');
      return { administrativeState: 'removed' };
    }
    if (operation === 'set-label') {
      if (value !== null && (typeof value !== 'string' || value.length > 200)) throw new AccountControlError('invalid-label', 'label is invalid');
      return { label: value };
    }
    if (operation === 'set-priority') {
      if (!Number.isSafeInteger(value) || value < -1000 || value > 1000) throw new AccountControlError('invalid-priority', 'priority must be an integer between -1000 and 1000');
      return { priority: value };
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.01 || value > 1000) throw new AccountControlError('invalid-weight', 'weight must be between 0.01 and 1000');
    return { weight: value };
  }

  #auditResult({ account, operation, actorType, reasonCode, previous, at }) {
    const targetPseudonym = this.pseudonym(account.id);
    const auditId = stableUuid(`${targetPseudonym}:${operation}:${account.version}`);
    const schedulerAdmission = account.administrative_state === 'enabled' ? 'administratively-allowed' : 'blocked';
    const bindingEffect = operation === 'drain' ? 'preserve-existing-block-new'
      : operation === 'disable' ? 'preserve-existing-manual-block-new'
        : operation === 'remove' ? 'none-removal-required-zero-bindings' : 'unchanged';
    const vaultCleanupEffect = operation === 'remove' ? 'delete-required-by-m03-t02-m09-t02' : 'unchanged';
    const result = Object.freeze({
      contractVersion: accountControlContractVersion,
      operation,
      observedAt: at,
      reasonCode,
      previousVersion: previous?.version ?? null,
      newVersion: account.version,
      previousAdministrativeState: previous?.administrative_state ?? null,
      newAdministrativeState: account.administrative_state,
      schedulerAdmission,
      bindingEffect,
      vaultCleanupEffect,
      metadataChanged: operation.startsWith('set-'),
    });
    this.store.appendAudit({ auditId, actorType, action: `account.${operation}`, targetType: 'account', targetPseudonym, observedAt: at, payload: result });
    return Object.freeze({ auditId, result, account });
  }
}
