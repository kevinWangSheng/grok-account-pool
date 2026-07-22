import crypto from 'node:crypto';
import { openOAuthTransaction, sealOAuthTransaction } from '../security/oauth-transaction-envelope.mjs';

const CONTRACT = 'grok-pool-oauth-lifecycle/v1';
const KEY_SETTING = 'vault.active-key-version';

export class OAuthLifecycleError extends Error {
  constructor(code, message) { super(message); this.name = 'OAuthLifecycleError'; this.code = code; }
}

const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const b64 = value => Buffer.from(value).toString('base64url');
const validUrl = value => { try { const url = new URL(value); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) throw new Error(); return url.toString(); } catch { throw new OAuthLifecycleError('redirect-uri-invalid', 'redirect URI is invalid'); } };

function activeKeyVersion(store) {
  try { const value = JSON.parse(store.getSetting(KEY_SETTING)?.value_json ?? 'null'); if (!Number.isSafeInteger(value?.version) || value.version < 1) throw new Error(); return value.version; }
  catch { throw new OAuthLifecycleError('key-setting-invalid', 'active key setting is invalid'); }
}

function decodeSegment(segment, label) {
  try { const value = JSON.parse(Buffer.from(segment, 'base64url')); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); return value; }
  catch { throw new OAuthLifecycleError('id-token-malformed', `ID token ${label} is malformed`); }
}

export function createOidcIdentityVerifier({ issuer, audience, jwksResolver, now = () => new Date(), clockToleranceSeconds = 30 } = {}) {
  if (typeof issuer !== 'string' || !issuer || typeof audience !== 'string' || !audience || typeof jwksResolver !== 'function' || !Number.isSafeInteger(clockToleranceSeconds) || clockToleranceSeconds < 0 || clockToleranceSeconds > 300) throw new OAuthLifecycleError('oidc-config-invalid', 'OIDC verifier configuration is invalid');
  return async ({ tokens, expectedNonce, clientId }) => {
    const compact = tokens?.idToken ?? tokens?.id_token;
    if (typeof compact !== 'string') throw new OAuthLifecycleError('id-token-missing', 'ID token is missing');
    const parts = compact.split('.'); if (parts.length !== 3 || parts.some(part => !part)) throw new OAuthLifecycleError('id-token-malformed', 'ID token is malformed');
    const header = decodeSegment(parts[0], 'header'); const claims = decodeSegment(parts[1], 'claims');
    if (!['RS256', 'ES256'].includes(header.alg) || typeof header.kid !== 'string' || !header.kid) throw new OAuthLifecycleError('id-token-algorithm-rejected', 'ID token algorithm is not accepted');
    let jwk; try { jwk = await jwksResolver({ issuer, kid: header.kid, alg: header.alg }); } catch { throw new OAuthLifecycleError('id-token-key-unavailable', 'ID token verification key is unavailable'); }
    if (!jwk || jwk.kid !== header.kid || (jwk.alg && jwk.alg !== header.alg) || (jwk.use && jwk.use !== 'sig')) throw new OAuthLifecycleError('id-token-key-rejected', 'ID token verification key is not accepted');
    let publicKey; try { publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch { throw new OAuthLifecycleError('id-token-key-rejected', 'ID token verification key is not accepted'); }
    const signature = Buffer.from(parts[2], 'base64url'); const input = Buffer.from(`${parts[0]}.${parts[1]}`); const algorithm = header.alg === 'RS256' ? 'RSA-SHA256' : 'sha256';
    const dsaEncoding = header.alg === 'ES256' ? 'ieee-p1363' : undefined;
    if (!crypto.verify(algorithm, input, { key: publicKey, dsaEncoding }, signature)) throw new OAuthLifecycleError('id-token-signature-invalid', 'ID token signature is invalid');
    const current = Math.floor(now().getTime() / 1000); const tolerance = clockToleranceSeconds;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== issuer || !audiences.includes(audience) || (clientId && audience !== clientId) || typeof claims.sub !== 'string' || !claims.sub || claims.nonce !== expectedNonce || !Number.isFinite(claims.exp) || claims.exp < current - tolerance || (Number.isFinite(claims.nbf) && claims.nbf > current + tolerance) || (Number.isFinite(claims.iat) && claims.iat > current + tolerance)) throw new OAuthLifecycleError('id-token-claims-invalid', 'ID token claims are invalid');
    if (audiences.length > 1 && claims.azp !== audience) throw new OAuthLifecycleError('id-token-claims-invalid', 'ID token claims are invalid');
    return Object.freeze({ issuer: claims.iss, subject: claims.sub, profileSource: 'verified-id-token', planClass: null, planSource: 'unknown', capabilities: [], capabilitiesSource: 'unknown', quality: 'authoritative' });
  };
}

export class OAuthLifecycleService {
  constructor({ store, vault, keyProvider, provider, identityVerifier, clientId, authorizationEndpoint, redirectUri, scopes = [], now = () => new Date(), randomBytes = crypto.randomBytes, transactionTtlMs = 300000 } = {}) {
    if (!store || !vault || !keyProvider || typeof provider?.exchangeCode !== 'function' || typeof provider?.refresh !== 'function' || typeof identityVerifier !== 'function') throw new OAuthLifecycleError('oauth-dependency-missing', 'OAuth lifecycle dependencies are required');
    if (typeof clientId !== 'string' || !clientId || typeof authorizationEndpoint !== 'string') throw new OAuthLifecycleError('oauth-config-invalid', 'OAuth configuration is invalid');
    if (!Number.isSafeInteger(transactionTtlMs) || transactionTtlMs < 60000 || transactionTtlMs > 900000) throw new OAuthLifecycleError('oauth-ttl-invalid', 'OAuth transaction TTL is invalid');
    this.store = store; this.vault = vault; this.keyProvider = keyProvider; this.provider = provider; this.identityVerifier = identityVerifier;
    this.clientId = clientId; this.authorizationEndpoint = validUrl(authorizationEndpoint); this.redirectUri = validUrl(redirectUri); this.scopes = Object.freeze([...scopes]); this.now = now; this.randomBytes = randomBytes; this.transactionTtlMs = transactionTtlMs; this.refreshes = new Map();
  }

  async beginAuthorization() {
    const state = b64(this.randomBytes(32)); const verifier = b64(this.randomBytes(32)); const oidcNonce = b64(this.randomBytes(32));
    const id = crypto.randomUUID(); const keyVersion = activeKeyVersion(this.store); const key = await this.keyProvider.load(keyVersion);
    const createdAt = this.now(); const expiresAt = new Date(createdAt.getTime() + this.transactionTtlMs);
    try {
      const envelope = sealOAuthTransaction({ verifier, oidcNonce, state }, { id, keyVersion, key, randomBytes: this.randomBytes });
      this.store.createOAuthTransaction({ id, stateHash: hash(state), redirectUriHash: hash(this.redirectUri), keyVersion, ...envelope, createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString() });
    } finally { key.fill(0); }
    const url = new URL(this.authorizationEndpoint); for (const [name, value] of Object.entries({ response_type: 'code', client_id: this.clientId, redirect_uri: this.redirectUri, scope: this.scopes.join(' '), state, nonce: oidcNonce, code_challenge: b64(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' })) url.searchParams.set(name, value);
    return Object.freeze({ transactionId: id, authorizationUrl: url.toString(), state, expiresAt: expiresAt.toISOString() });
  }

  async handleCallback({ state, code = null, error = null, redirectUri = this.redirectUri }) {
    if (typeof state !== 'string' || state.length < 32) throw new OAuthLifecycleError('oauth-state-invalid', 'OAuth callback state is invalid');
    const row = this.store.getOAuthTransactionByStateHash(hash(state));
    if (!row) throw new OAuthLifecycleError('oauth-state-unknown', 'OAuth callback state is unknown');
    const at = this.now().toISOString();
    if (row.status !== 'pending') throw new OAuthLifecycleError('oauth-state-replayed', 'OAuth callback state is no longer pending');
    if (Date.parse(row.expires_at) <= Date.parse(at)) { this.store.transitionOAuthTransaction({ id: row.id, expectedVersion: row.version, fromStatus: 'pending', toStatus: 'expired', at }); throw new OAuthLifecycleError('oauth-state-expired', 'OAuth callback state expired'); }
    if (hash(validUrl(redirectUri)) !== row.redirect_uri_hash) throw new OAuthLifecycleError('oauth-redirect-mismatch', 'OAuth callback redirect does not match');
    if (error !== null) { this.store.transitionOAuthTransaction({ id: row.id, expectedVersion: row.version, fromStatus: 'pending', toStatus: 'denied', at, consumedAt: at }); throw new OAuthLifecycleError('oauth-authorization-denied', 'OAuth authorization was denied'); }
    if (typeof code !== 'string' || !code) throw new OAuthLifecycleError('oauth-code-missing', 'OAuth authorization code is missing');
    const key = await this.keyProvider.load(row.key_version); let transaction;
    try { transaction = openOAuthTransaction(row, key); } catch { throw new OAuthLifecycleError('oauth-transaction-authentication-failed', 'OAuth transaction cannot be authenticated'); } finally { key.fill(0); }
    const exchanging = this.store.transitionOAuthTransaction({ id: row.id, expectedVersion: row.version, fromStatus: 'pending', toStatus: 'exchanging', at });
    let tokens;
    try { tokens = await this.provider.exchangeCode({ code, codeVerifier: transaction.verifier, redirectUri: this.redirectUri, clientId: this.clientId }); }
    catch { this.store.transitionOAuthTransaction({ id: row.id, expectedVersion: exchanging.version, fromStatus: 'exchanging', toStatus: 'failed', at: this.now().toISOString(), consumedAt: this.now().toISOString() }); throw new OAuthLifecycleError('oauth-exchange-failed', 'OAuth token exchange failed'); }
    try {
      const identity = await this.identityVerifier({ tokens, expectedNonce: transaction.oidcNonce, clientId: this.clientId });
      if (typeof identity?.issuer !== 'string' || typeof identity?.subject !== 'string') throw new OAuthLifecycleError('oauth-identity-invalid', 'OAuth identity is invalid');
      const identityHash = hash(`${identity.issuer}\0${identity.subject}`); const completedAt = this.now().toISOString();
      let committed; let generation; let deduplicated;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const existing = this.store.getAccountByUpstreamIdentityHash(identityHash); const accountId = existing?.id ?? crypto.randomUUID(); generation = this.vault.metadata(accountId)?.generation ?? 0; deduplicated = Boolean(existing);
        const preparedCredential = await this.vault.preparePut({ accountId, expectedGeneration: generation, credentials: tokens, at: completedAt });
        const existingMetadata = existing ? this.store.getAuthorizationMetadata(accountId) : null;
        try {
          committed = this.store.commitOAuthAuthorization({ transactionId: row.id, expectedTransactionVersion: exchanging.version, accountId, upstreamIdentityHash: identityHash, expectedAccountVersion: existing?.version ?? 0, preparedCredential, label: typeof identity.label === 'string' && identity.label ? identity.label : null, metadata: { profileSource: identity.profileSource ?? 'id-token', planClass: identity.planClass ?? null, planSource: identity.planSource ?? 'unknown', capabilities: identity.capabilities ?? [], capabilitiesSource: identity.capabilitiesSource ?? 'unknown', quality: identity.quality ?? 'unknown', freshnessState: identity.freshUntil ? 'fresh' : 'unknown', observedAt: completedAt, freshUntil: identity.freshUntil ?? null, authorizedAt: existingMetadata?.authorized_at ?? completedAt, refreshedAt: completedAt }, at: completedAt });
          this.vault.invalidate(accountId); break;
        } catch (commitError) { if (commitError?.code !== 'oauth-identity-race' || attempt === 1) throw commitError; }
      }
      return Object.freeze({ account: committed.account, metadata: committed.metadata, deduplicated, transactionId: row.id });
    } catch (error) {
      const current = this.store.getOAuthTransactionByStateHash(hash(state)); const failedAt = this.now().toISOString();
      if (current?.status === 'exchanging') this.store.transitionOAuthTransaction({ id: current.id, expectedVersion: current.version, fromStatus: 'exchanging', toStatus: 'failed', at: failedAt, consumedAt: failedAt });
      if (error instanceof OAuthLifecycleError) throw error;
      throw new OAuthLifecycleError('oauth-authorization-commit-failed', 'OAuth authorization could not be committed');
    }
  }

  // Manual copy-code completion. The real x.ai flow for this client does not
  // redirect to our loopback redirect_uri; instead it displays a code the operator
  // pastes back. Only hash(state) is persisted, so we recover the raw state from the
  // encrypted transaction envelope and drive the identical handleCallback validation
  // path (single-use, expiry, PKCE exchange). No state/replay check is weakened.
  async completeWithCode({ transactionId, code = null, error = null } = {}) {
    if (typeof transactionId !== 'string' || !transactionId) throw new OAuthLifecycleError('oauth-transaction-not-found', 'OAuth authorization does not exist');
    const row = this.store.getOAuthTransaction(transactionId);
    if (!row) throw new OAuthLifecycleError('oauth-transaction-not-found', 'OAuth authorization does not exist');
    const key = await this.keyProvider.load(row.key_version); let transaction;
    try { transaction = openOAuthTransaction(row, key); }
    catch { throw new OAuthLifecycleError('oauth-transaction-authentication-failed', 'OAuth transaction cannot be authenticated'); }
    finally { key.fill(0); }
    if (typeof transaction.state !== 'string' || transaction.state.length < 32) throw new OAuthLifecycleError('oauth-manual-completion-unavailable', 'this authorization cannot be completed with a pasted code');
    return this.handleCallback({ state: transaction.state, code, error });
  }

  refresh(accountId) {
    if (this.refreshes.has(accountId)) return this.refreshes.get(accountId);
    const operation = this.#refresh(accountId).finally(() => this.refreshes.delete(accountId)); this.refreshes.set(accountId, operation); return operation;
  }

  async #refresh(accountId) {
    const account = this.store.getAccount(accountId); if (!account) throw new OAuthLifecycleError('account-not-found', 'account does not exist');
    const credential = this.vault.metadata(accountId); if (!credential) throw new OAuthLifecycleError('credential-not-found', 'credential is unavailable');
    const started = this.store.beginAccountRefresh({ accountId, expectedAccountVersion: account.version, baseGeneration: credential.generation, at: this.now().toISOString() });
    try {
      const tokens = await this.vault.withCredential(accountId, credential => this.provider.refresh({ refreshToken: credential.refreshToken, clientId: this.clientId }));
      await this.vault.put({ accountId, expectedGeneration: started.operation.base_generation, credentials: tokens, at: this.now().toISOString() });
      return this.store.finalizeAccountRefresh({ id: started.operation.id, expectedVersion: started.operation.version, expectedAccountVersion: started.account.version, status: 'committed', authorizationState: 'authorized', healthState: 'healthy', at: this.now().toISOString() }).account;
    } catch (error) {
      const operation = this.store.getRefreshOperation(started.operation.id);
      if (operation?.status === 'refreshing' && this.vault.metadata(accountId)?.generation === operation.base_generation + 1) {
        return this.store.finalizeAccountRefresh({ id: operation.id, expectedVersion: operation.version, expectedAccountVersion: this.store.getAccount(accountId).version, status: 'committed', authorizationState: 'authorized', healthState: 'healthy', errorClass: 'commit-reconciled', at: this.now().toISOString() }).account;
      }
      const rejected = error?.code === 'invalid_grant' || error?.oauthError === 'invalid_grant';
      if (operation?.status === 'refreshing') this.store.finalizeAccountRefresh({ id: operation.id, expectedVersion: operation.version, expectedAccountVersion: this.store.getAccount(accountId).version, status: rejected ? 'rejected' : 'failed', authorizationState: rejected ? 'reauthorization-required' : 'invalid', healthState: 'unavailable', errorClass: rejected ? 'invalid-grant' : 'refresh-failed', at: this.now().toISOString() });
      throw new OAuthLifecycleError(rejected ? 'refresh-rejected' : 'refresh-failed', 'OAuth refresh failed');
    }
  }

  async recover() {
    const at = this.now().toISOString(); const expiredOAuthTransactions = this.store.expireOAuthTransactions(at); let failedOAuthTransactions = 0;
    for (const transaction of this.store.listOAuthTransactions({ limit: 1000 })) if (transaction.status === 'exchanging') { this.store.transitionOAuthTransaction({ id: transaction.id, expectedVersion: transaction.version, fromStatus: 'exchanging', toStatus: 'failed', at, consumedAt: at }); failedOAuthTransactions += 1; }
    let committedRefreshes = 0; let rolledBackRefreshes = 0;
    for (const operation of this.store.listActiveRefreshOperations({ limit: 1000 })) {
      const account = this.store.getAccount(operation.account_id); const generation = this.vault.metadata(operation.account_id)?.generation;
      if (generation === operation.base_generation + 1) {
        this.store.finalizeAccountRefresh({ id: operation.id, expectedVersion: operation.version, expectedAccountVersion: account.version, status: 'committed', authorizationState: 'authorized', healthState: 'healthy', errorClass: 'restart-after-credential-commit', at }); committedRefreshes += 1;
      } else {
        let usable = false;
        if (generation === operation.base_generation) try { usable = await this.vault.withCredential(operation.account_id, value => value.expiresAt === null || Date.parse(value.expiresAt) > Date.parse(at)); } catch {}
        this.store.finalizeAccountRefresh({ id: operation.id, expectedVersion: operation.version, expectedAccountVersion: account.version, status: 'failed', authorizationState: usable ? 'authorized' : 'reauthorization-required', healthState: usable ? 'healthy' : 'unavailable', errorClass: 'restart-before-credential-commit', at }); rolledBackRefreshes += 1;
      }
    }
    return Object.freeze({ expiredOAuthTransactions, failedOAuthTransactions, committedRefreshes, rolledBackRefreshes });
  }

  async refreshAuthorizationMetadata(accountId) {
    const current = this.store.getAuthorizationMetadata(accountId); if (!current) throw new OAuthLifecycleError('authorization-metadata-missing', 'authorization metadata is unavailable');
    if (typeof this.provider.fetchAuthorizationMetadata !== 'function') throw new OAuthLifecycleError('metadata-provider-unavailable', 'authorization metadata provider is unavailable');
    const at = this.now().toISOString();
    try {
      const observed = await this.vault.withAccessToken(accountId, accessToken => this.provider.fetchAuthorizationMetadata({ accessToken, clientId: this.clientId }));
      return this.store.upsertAuthorizationMetadata({ accountId, expectedVersion: current.version, profileSource: observed.profileSource, planClass: observed.planClass ?? null, planSource: observed.planSource, capabilities: observed.capabilities ?? [], capabilitiesSource: observed.capabilitiesSource, quality: observed.quality ?? 'unknown', freshnessState: observed.freshUntil ? 'fresh' : 'unknown', observedAt: at, freshUntil: observed.freshUntil ?? null, authorizedAt: current.authorized_at, refreshedAt: at, lastErrorClass: null, at });
    } catch {
      const stale = current.fresh_until !== null && Date.parse(current.fresh_until) <= Date.parse(at);
      this.store.upsertAuthorizationMetadata({ accountId, expectedVersion: current.version, profileSource: current.profile_source, planClass: current.plan_class, planSource: current.plan_source, capabilities: current.capabilities, capabilitiesSource: current.capabilities_source, quality: current.quality, freshnessState: stale ? 'stale' : 'unknown', observedAt: current.observed_at, freshUntil: current.fresh_until, authorizedAt: current.authorized_at, refreshedAt: current.refreshed_at, lastErrorClass: 'metadata-refresh-failed', at });
      throw new OAuthLifecycleError('metadata-refresh-failed', 'authorization metadata refresh failed');
    }
  }

  // Safe credential projection for operator detail: exposes only expiry/token-type metadata,
  // never token material. Distinguishes missing credentials from unavailable expiry readings.
  async credentialExpiry(accountId) {
    if (this.vault.metadata(accountId) === null) return Object.freeze({ credentialPresent: false, accessTokenExpiresAt: null, tokenType: null, expiryQuality: 'unknown' });
    try {
      const summary = await this.vault.withCredential(accountId, credential => Object.freeze({ expiresAt: credential.expiresAt ?? null, tokenType: credential.tokenType ?? null }));
      return Object.freeze({ credentialPresent: true, accessTokenExpiresAt: summary.expiresAt, tokenType: summary.tokenType, expiryQuality: summary.expiresAt ? 'authoritative' : 'unknown' });
    } catch {
      return Object.freeze({ credentialPresent: true, accessTokenExpiresAt: null, tokenType: null, expiryQuality: 'unavailable' });
    }
  }

  authorizationStatus(accountId) {
    const account = this.store.getAccount(accountId);
    if (!account) throw new OAuthLifecycleError('account-not-found', 'account does not exist');
    const metadata = this.store.getAuthorizationMetadata(accountId);
    return Object.freeze({
      authorizationState: account.authorization_state,
      profile: metadata ? Object.freeze({
        planClass: metadata.plan_class,
        profileSource: metadata.profile_source,
        planSource: metadata.plan_source,
        capabilities: Object.freeze([...(metadata.capabilities ?? [])]),
        capabilitiesSource: metadata.capabilities_source,
        quality: metadata.quality,
        freshness: metadata.freshness_state,
        observedAt: metadata.observed_at,
        freshUntil: metadata.fresh_until,
        authorizedAt: metadata.authorized_at,
        refreshedAt: metadata.refreshed_at,
        lastErrorClass: metadata.last_error_class,
      }) : null,
      credentialPresent: this.vault.metadata(accountId) !== null,
    });
  }

  listAuthorizationTransactions() {
    const rows = [];
    let afterId = '';
    do {
      const page = this.store.listOAuthTransactions({ afterId, limit: 1000 });
      rows.push(...page);
      afterId = page.at(-1)?.id ?? '';
      if (page.length < 1000) break;
    } while (true);
    return Object.freeze(rows.map(row => Object.freeze({
      id: row.id, status: row.status, version: row.version,
      createdAt: row.created_at, expiresAt: row.expires_at, consumedAt: row.consumed_at,
    })));
  }

  // Write-through expiry for a lapsed pending transaction (read-path driven; the
  // background sweep remains a fallback). Returns the new row version.
  expireTransaction(transactionId, expectedVersion) {
    const at = this.now().toISOString();
    const row = this.store.transitionOAuthTransaction({ id: transactionId, expectedVersion, fromStatus: 'pending', toStatus: 'expired', at });
    return row.version;
  }

  cancelAuthorization(transactionId) {
    const row = this.listAuthorizationTransactions().find(item => item.id === transactionId);
    if (!row) throw new OAuthLifecycleError('oauth-transaction-not-found', 'OAuth authorization does not exist');
    if (row.status !== 'pending') throw new OAuthLifecycleError('oauth-state-replayed', 'OAuth callback state is no longer pending');
    const at = this.now().toISOString();
    // The M04 schema models a user-cancelled pending authorization as a denied
    // terminal transaction. Keep that storage contract and expose the more
    // precise management-domain status to callers.
    const cancelled = this.store.transitionOAuthTransaction({ id: row.id, expectedVersion: row.version, fromStatus: 'pending', toStatus: 'denied', at, consumedAt: at });
    return Object.freeze({ id: cancelled.id, status: 'cancelled', version: cancelled.version, consumedAt: cancelled.consumed_at });
  }

  removeCredentials(accountId) {
    const metadata = this.vault.metadata(accountId); if (metadata) this.vault.delete({ accountId, expectedGeneration: metadata.generation });
    this.store.deleteAuthorizationMetadata(accountId);
    return Object.freeze({ accountId, credentialDeleted: Boolean(metadata), cacheInvalidated: true });
  }
}

export const oauthLifecycleContractVersion = CONTRACT;
