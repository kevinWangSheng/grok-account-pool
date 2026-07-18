import crypto from 'node:crypto';

export const managementSettingsContractVersion = 'grok-pool-management-settings/v1';

export class SettingsServiceError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'SettingsServiceError'; this.code = code; this.details = Object.freeze({ ...details }); Object.defineProperty(this, 'transactionSafe', { value: true }); }
}

export const managementSettingDefinitions = Object.freeze({
  'management.pageSize': Object.freeze({ type: 'integer', minimum: 1, maximum: 200, default: 50, restartRequired: false, secret: false }),
  'management.rateLimit': Object.freeze({ type: 'integer', minimum: 1, maximum: 10000, default: 600, restartRequired: false, secret: false }),
  'runtime.requestTimeoutMs': Object.freeze({ type: 'integer', minimum: 1000, maximum: 600000, default: 120000, restartRequired: true, secret: false }),
  'oauth.clientSecret': Object.freeze({ type: 'string', minLength: 16, maxLength: 4096, default: null, restartRequired: true, secret: true, writeOnly: true }),
});

function validate(name, value) {
  const definition = managementSettingDefinitions[name];
  if (!definition) throw new SettingsServiceError('setting-unknown', 'setting is not supported', { name });
  if (definition.type === 'integer' && (!Number.isSafeInteger(value) || value < definition.minimum || value > definition.maximum)) throw new SettingsServiceError('setting-invalid', 'setting value is invalid', { name });
  if (definition.type === 'string' && (typeof value !== 'string' || value.length < definition.minLength || value.length > definition.maxLength)) throw new SettingsServiceError('setting-invalid', 'setting value is invalid', { name });
  return definition;
}

export class ManagementSettingsService {
  #updates = Promise.resolve();
  constructor({ store, secretWriter, secretConfigured = () => false, now = () => new Date() } = {}) {
    if (!store || typeof secretWriter !== 'function') throw new SettingsServiceError('settings-dependency-missing', 'settings dependencies are required');
    this.store = store; this.secretWriter = secretWriter; this.secretConfigured = secretConfigured; this.now = now;
  }

  read() {
    const row = this.store.getSetting('management-settings');
    const stored = row ? JSON.parse(row.value_json) : {};
    const items = Object.entries(managementSettingDefinitions).map(([name, definition]) => Object.freeze({
      name, type: definition.type, source: Object.hasOwn(stored, name) ? 'stored' : 'default', restartRequired: definition.restartRequired,
      writeOnly: definition.secret === true,
      ...(definition.secret ? { configured: Boolean(this.secretConfigured()) } : { value: stored[name] ?? definition.default }),
    }));
    return Object.freeze({ contractVersion: managementSettingsContractVersion, revision: row?.version ?? 0, items: Object.freeze(items) });
  }

  update(input) {
    const run = this.#updates.then(() => this.#update(input));
    this.#updates = run.catch(() => {});
    return run;
  }

  async #update({ changes, expectedRevision, idempotencyKey, actor = 'local-operator' }) {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length) throw new SettingsServiceError('settings-change-invalid', 'settings changes are required');
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new SettingsServiceError('settings-revision-invalid', 'settings revision is invalid');
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 16) throw new SettingsServiceError('idempotency-key-invalid', 'idempotency key is invalid');
    const operationType = `settings.update:${crypto.createHash('sha256').update(JSON.stringify({ changes, expectedRevision })).digest('hex')}`;
    const existing = this.store.getIdempotency(idempotencyKey);
    if (existing) {
      if (existing.operation_type !== operationType) throw new SettingsServiceError('idempotency-conflict', 'idempotency key was used for different settings changes');
      return Object.freeze({ replayed: true, ...this.read() });
    }
    const definitions = Object.entries(changes).map(([name, value]) => [name, value, validate(name, value)]);
    if ((this.store.getSetting('management-settings')?.version ?? 0) !== expectedRevision) throw new SettingsServiceError('compare-and-set-conflict', 'settings revision changed');
    const secret = definitions.find(([, , definition]) => definition.secret);
    if (secret) await this.secretWriter({ name: secret[0], value: secret[1], idempotencyKey });
    const at = this.now().toISOString();
    return this.store.transaction(() => {
      const current = this.store.getSetting('management-settings');
      if ((current?.version ?? 0) !== expectedRevision) throw new SettingsServiceError('compare-and-set-conflict', 'settings revision changed');
      const values = current ? JSON.parse(current.value_json) : {};
      for (const [name, value, definition] of definitions) if (!definition.secret) values[name] = value;
      const updated = this.store.setSetting('management-settings', values, { expectedVersion: current ? current.version : null, at });
      const auditId = crypto.randomUUID();
      this.store.appendAudit({ auditId, actorType: actor, action: 'settings.update', targetType: 'settings', targetPseudonym: 'management-settings', observedAt: at, payload: { changedNames: definitions.map(([name]) => name), newRevision: updated.version, restartRequired: definitions.some(([, , definition]) => definition.restartRequired) } });
      this.store.recordIdempotency({ operationKey: idempotencyKey, operationType, resultReference: auditId, at });
      return Object.freeze({ replayed: false, auditId, restartRequired: definitions.filter(([, , definition]) => definition.restartRequired).map(([name]) => name), ...this.read() });
    });
  }
}
