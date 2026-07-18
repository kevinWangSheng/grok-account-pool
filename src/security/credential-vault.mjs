import crypto from 'node:crypto';
import { reencryptOAuthTransaction } from './oauth-transaction-envelope.mjs';

const CONTRACT = 'grok-pool-credential-envelope/v1';
const ACTIVE_KEY_SETTING = 'vault.active-key-version';
const MAX_SECRET_BYTES = 64 * 1024;

export class CredentialVaultError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CredentialVaultError';
    this.code = code;
    this.transactionSafe = true;
  }
}

function accountIdentity(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new CredentialVaultError('account-identity-invalid', 'account identity is invalid');
  return value.toLowerCase();
}

function activeSetting(row) {
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value_json);
    if (!Number.isSafeInteger(parsed.version) || parsed.version < 1) throw new Error();
    return { version: parsed.version, settingVersion: row.version };
  } catch { throw new CredentialVaultError('key-setting-invalid', 'active master-key setting is invalid'); }
}

function credentialInput(credentials, { requireAccess = true } = {}) {
  if (!credentials || typeof credentials !== 'object' || Array.isArray(credentials)) throw new CredentialVaultError('credential-input-invalid', 'credential input is invalid');
  if (requireAccess && (typeof credentials.accessToken !== 'string' || credentials.accessToken.length < 1)) throw new CredentialVaultError('access-token-invalid', 'access credential is invalid');
  for (const field of ['accessToken', 'refreshToken']) {
    if (credentials[field] !== undefined && (typeof credentials[field] !== 'string' || Buffer.byteLength(credentials[field]) < 1 || Buffer.byteLength(credentials[field]) > MAX_SECRET_BYTES)) throw new CredentialVaultError(`${field === 'accessToken' ? 'access' : 'refresh'}-token-invalid`, 'credential value is invalid');
  }
  if (credentials.expiresAt !== undefined && credentials.expiresAt !== null && (typeof credentials.expiresAt !== 'string' || !Number.isFinite(Date.parse(credentials.expiresAt)))) throw new CredentialVaultError('credential-expiry-invalid', 'credential expiry is invalid');
  if (credentials.tokenType !== undefined && !['bearer', 'session'].includes(credentials.tokenType)) throw new CredentialVaultError('credential-type-invalid', 'credential type is invalid');
}

function aad(accountId, generation, keyVersion) {
  return Buffer.from(`${CONTRACT}\0${accountId}\0${generation}\0${keyVersion}`, 'utf8');
}

function encryptPayload(payload, { accountId, generation, keyVersion, key, randomBytes }) {
  const plaintext = Buffer.from(JSON.stringify({ contract: CONTRACT, ...payload }), 'utf8');
  const nonce = randomBytes(12);
  if (!Buffer.isBuffer(nonce) || nonce.length !== 12) { plaintext.fill(0); throw new CredentialVaultError('nonce-generation-failed', 'credential encryption failed'); }
  try {
    const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
    cipher.setAAD(aad(accountId, generation, keyVersion));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return { nonce, ciphertext, authTag: cipher.getAuthTag() };
  } finally { plaintext.fill(0); }
}

function decryptPayload(row, key) {
  let plaintext;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, row.nonce, { authTagLength: 16 });
    decipher.setAAD(aad(row.account_id, row.generation, row.key_version));
    decipher.setAuthTag(row.auth_tag);
    plaintext = Buffer.concat([decipher.update(row.ciphertext), decipher.final()]);
    const parsed = JSON.parse(plaintext.toString('utf8'));
    if (parsed.contract !== CONTRACT || typeof parsed.accessToken !== 'string') throw new Error();
    return { parsed, plaintext };
  } catch {
    plaintext?.fill(0);
    throw new CredentialVaultError('credential-decryption-failed', 'credential envelope cannot be authenticated');
  }
}

function metadata(row) {
  return row ? Object.freeze({ accountId: row.account_id, generation: row.generation, keyVersion: row.key_version, updatedAt: row.updated_at }) : null;
}

export class CredentialVault {
  constructor({ store, keyProvider, now = () => new Date(), randomBytes = crypto.randomBytes, maxCacheMs = 300000, faultInjector = null }) {
    if (!Number.isSafeInteger(maxCacheMs) || maxCacheMs < 1 || maxCacheMs > 3600000) throw new CredentialVaultError('cache-limit-invalid', 'access cache limit is invalid');
    this.store = store;
    this.keyProvider = keyProvider;
    this.now = now;
    this.randomBytes = randomBytes;
    this.maxCacheMs = maxCacheMs;
    this.faultInjector = faultInjector;
    this.cache = new Map();
    this.closed = false;
  }

  static async open(options) {
    if (!options?.store || !options?.keyProvider) throw new CredentialVaultError('vault-dependency-missing', 'credential vault dependencies are required');
    const vault = new CredentialVault(options);
    let setting = activeSetting(vault.store.getSetting(ACTIVE_KEY_SETTING));
    if (!setting) {
      const key = await vault.keyProvider.ensure(1); key.fill(0);
      try { vault.store.setSetting(ACTIVE_KEY_SETTING, { version: 1 }); }
      catch (error) {
        if (error?.code !== 'storage-conflict') throw error;
      }
      setting = activeSetting(vault.store.getSetting(ACTIVE_KEY_SETTING));
    }
    const key = await vault.keyProvider.load(setting.version); key.fill(0);
    return vault;
  }

  #assertOpen() {
    if (this.closed) throw new CredentialVaultError('vault-closed', 'credential vault is closed');
  }

  #invalidate(accountId) {
    const entry = this.cache.get(accountId);
    entry?.value.fill(0);
    this.cache.delete(accountId);
  }

  async put({ accountId, expectedGeneration, credentials, at = this.now().toISOString() }) {
    const prepared = await this.preparePut({ accountId, expectedGeneration, credentials, at });
    const result = this.store.commitCredentialEnvelope(prepared);
    this.#invalidate(prepared.accountId);
    return result;
  }

  async preparePut({ accountId, expectedGeneration, credentials, at = this.now().toISOString() }) {
    this.#assertOpen();
    const normalized = accountIdentity(accountId);
    if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0) throw new CredentialVaultError('credential-generation-invalid', 'expected credential generation is invalid');
    credentialInput(credentials);
    const setting = activeSetting(this.store.getSetting(ACTIVE_KEY_SETTING));
    const existing = this.store.getCredentialEnvelope(normalized);
    let previous;
    let previousPlaintext;
    if (expectedGeneration > 0 && existing) {
      const oldKey = await this.keyProvider.load(existing.key_version);
      try {
        const decrypted = decryptPayload(existing, oldKey);
        previous = decrypted.parsed; previousPlaintext = decrypted.plaintext;
      } finally { oldKey.fill(0); }
    }
    const payload = {
      accessToken: credentials.accessToken,
      refreshToken: Object.hasOwn(credentials, 'refreshToken') ? credentials.refreshToken : previous?.refreshToken,
      expiresAt: credentials.expiresAt ?? null,
      tokenType: credentials.tokenType ?? previous?.tokenType ?? 'bearer',
    };
    const nextGeneration = expectedGeneration + 1;
    const key = await this.keyProvider.load(setting.version);
    try {
      const envelope = encryptPayload(payload, { accountId: normalized, generation: nextGeneration, keyVersion: setting.version, key, randomBytes: this.randomBytes });
      return Object.freeze({ accountId: normalized, expectedGeneration, keyVersion: setting.version, ...envelope, at });
    } finally { key.fill(0); previousPlaintext?.fill(0); }
  }

  invalidate(accountId) { this.#assertOpen(); this.#invalidate(accountIdentity(accountId)); }

  metadata(accountId) {
    this.#assertOpen();
    return metadata(this.store.getCredentialEnvelope(accountIdentity(accountId)));
  }

  async withCredential(accountId, operation) {
    this.#assertOpen();
    if (typeof operation !== 'function') throw new CredentialVaultError('credential-consumer-invalid', 'credential consumer is invalid');
    const row = this.store.getCredentialEnvelope(accountIdentity(accountId));
    if (!row) throw new CredentialVaultError('credential-not-found', 'credential is unavailable');
    const key = await this.keyProvider.load(row.key_version);
    let decrypted;
    try {
      decrypted = decryptPayload(row, key);
      return await operation(Object.freeze({ accessToken: decrypted.parsed.accessToken, refreshToken: decrypted.parsed.refreshToken, expiresAt: decrypted.parsed.expiresAt, tokenType: decrypted.parsed.tokenType }), metadata(row));
    } finally { key.fill(0); decrypted?.plaintext.fill(0); }
  }

  async withAccessToken(accountId, operation) {
    this.#assertOpen();
    const normalized = accountIdentity(accountId);
    const nowMs = this.now().getTime();
    let entry = this.cache.get(normalized);
    const current = this.store.getCredentialEnvelope(normalized);
    if (!current) throw new CredentialVaultError('credential-not-found', 'credential is unavailable');
    if (!entry || entry.generation !== current.generation || entry.cacheUntil <= nowMs) {
      this.#invalidate(normalized);
      await this.withCredential(normalized, credentials => {
        const expiresMs = credentials.expiresAt === null ? Number.POSITIVE_INFINITY : Date.parse(credentials.expiresAt);
        if (expiresMs <= nowMs) throw new CredentialVaultError('access-token-expired', 'access credential is expired');
        entry = { generation: current.generation, cacheUntil: Math.min(nowMs + this.maxCacheMs, expiresMs), value: Buffer.from(credentials.accessToken, 'utf8') };
        this.cache.set(normalized, entry);
      });
    }
    return operation(entry.value.toString('utf8'), Object.freeze({ accountId: normalized, generation: entry.generation, cacheUntil: new Date(entry.cacheUntil).toISOString() }));
  }

  delete({ accountId, expectedGeneration }) {
    this.#assertOpen();
    const normalized = accountIdentity(accountId);
    const result = this.store.deleteCredentialEnvelope({ accountId: normalized, expectedGeneration });
    this.#invalidate(normalized);
    return Object.freeze({ ...result, cacheInvalidated: true });
  }

  async rotateMasterKey() {
    this.#assertOpen();
    const setting = activeSetting(this.store.getSetting(ACTIVE_KEY_SETTING));
    const nextVersion = setting.version + 1;
    const newKey = await this.keyProvider.ensure(nextVersion);
    const envelopes = [];
    const oauthTransactions = [];
    try {
      await this.faultInjector?.('after-key-created');
      const rows = [];
      let afterAccountId = '';
      while (true) {
        const page = this.store.listCredentialEnvelopes({ afterAccountId, limit: 1000 });
        rows.push(...page);
        if (page.length < 1000) break;
        afterAccountId = page.at(-1).account_id;
      }
      const oauthRows = [];
      let afterOAuthId = '';
      while (true) {
        const page = this.store.listOAuthTransactions({ afterId: afterOAuthId, limit: 1000 }); oauthRows.push(...page);
        if (page.length < 1000) break; afterOAuthId = page.at(-1).id;
      }
      for (const row of oauthRows) {
        if (row.key_version !== setting.version) throw new CredentialVaultError('key-rotation-state-conflict', 'OAuth transaction key versions are inconsistent');
        const oldKey = await this.keyProvider.load(row.key_version);
        try { oauthTransactions.push(reencryptOAuthTransaction(row, { oldKey, newKey, newKeyVersion: nextVersion, randomBytes: this.randomBytes })); }
        catch { throw new CredentialVaultError('credential-decryption-failed', 'OAuth transaction envelope cannot be authenticated'); }
        finally { oldKey.fill(0); }
      }
      for (const row of rows) {
        if (row.key_version !== setting.version) throw new CredentialVaultError('key-rotation-state-conflict', 'credential key versions are inconsistent');
        const oldKey = await this.keyProvider.load(row.key_version);
        let decrypted;
        try {
          decrypted = decryptPayload(row, oldKey);
          envelopes.push({ accountId: row.account_id, generation: row.generation, ...encryptPayload(decrypted.parsed, { accountId: row.account_id, generation: row.generation, keyVersion: nextVersion, key: newKey, randomBytes: this.randomBytes }) });
        } finally { oldKey.fill(0); decrypted?.plaintext.fill(0); }
      }
      await this.faultInjector?.('before-database-commit');
      const result = this.store.rotateCredentialEnvelopes({ expectedKeyVersion: setting.version, newKeyVersion: nextVersion, expectedSettingVersion: setting.settingVersion, envelopes, oauthTransactions, at: this.now().toISOString() });
      for (const accountId of this.cache.keys()) this.#invalidate(accountId);
      await this.faultInjector?.('after-database-commit');
      return result;
    } finally {
      newKey.fill(0);
      for (const envelope of envelopes) { envelope.nonce.fill(0); envelope.ciphertext.fill(0); envelope.authTag.fill(0); }
      for (const envelope of oauthTransactions) { envelope.nonce.fill(0); envelope.ciphertext.fill(0); envelope.authTag.fill(0); }
    }
  }

  async retireMasterKey(version) {
    this.#assertOpen();
    const active = activeSetting(this.store.getSetting(ACTIVE_KEY_SETTING));
    if (version === active.version || this.store.credentialEnvelopeCountForKey(version) !== 0 || this.store.oauthTransactionEnvelopeCountForKey(version) !== 0) throw new CredentialVaultError('key-still-required', 'master key is still required');
    await this.keyProvider.remove(version);
    return Object.freeze({ retiredVersion: version, physicalErasure: 'not-claimed' });
  }

  diagnostics() {
    this.#assertOpen();
    const active = activeSetting(this.store.getSetting(ACTIVE_KEY_SETTING));
    return Object.freeze({ contractVersion: CONTRACT, activeKeyVersion: active.version, cacheEntries: this.cache.size, encryptedEnvelopeCount: this.store.listCredentialEnvelopes({ limit: 1000 }).length });
  }

  async verifyAll() {
    this.#assertOpen();
    let afterAccountId = '';
    let verified = 0;
    while (true) {
      const page = this.store.listCredentialEnvelopes({ afterAccountId, limit: 1000 });
      for (const row of page) {
        const key = await this.keyProvider.load(row.key_version);
        let decrypted;
        try { decrypted = decryptPayload(row, key); verified += 1; }
        finally { key.fill(0); decrypted?.plaintext.fill(0); }
      }
      if (page.length < 1000) break;
      afterAccountId = page.at(-1).account_id;
    }
    return Object.freeze({ verified });
  }

  close() {
    if (this.closed) return;
    for (const accountId of [...this.cache.keys()]) this.#invalidate(accountId);
    this.closed = true;
  }
}

export const credentialEnvelopeContractVersion = CONTRACT;
