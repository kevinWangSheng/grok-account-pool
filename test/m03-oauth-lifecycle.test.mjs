import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

import { OAuthLifecycleService, createOidcIdentityVerifier } from '../src/accounts/oauth-lifecycle.mjs';
import { CredentialVault } from '../src/security/credential-vault.mjs';
import { FileMasterKeyProvider } from '../src/security/key-provider.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const redirectUri = 'http://127.0.0.1:1455/callback';
const authorizationEndpoint = 'https://auth.example.test/authorize';

async function fixture(t, { clock = { value: Date.parse('2026-07-17T20:00:00.000Z') }, provider: suppliedProvider, identityVerifier: suppliedVerifier } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-oauth-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dataDir = path.join(root, 'data'); const keyDir = path.join(root, 'keys');
  const store = await Phase2Store.open({ dataDir, now: () => new Date(clock.value) });
  const keyProvider = new FileMasterKeyProvider({ keyDir });
  const vault = await CredentialVault.open({ store, keyProvider, now: () => new Date(clock.value) });
  const calls = { exchange: 0, refresh: 0 };
  const provider = suppliedProvider ?? {
    async exchangeCode({ code }) { calls.exchange += 1; return { accessToken: `access-${code}`, refreshToken: `refresh-${code}`, expiresAt: new Date(clock.value + 3600000).toISOString(), idToken: `identity-${code}` }; },
    async refresh() { calls.refresh += 1; return { accessToken: `rotated-access-${calls.refresh}`, refreshToken: `rotated-refresh-${calls.refresh}`, expiresAt: new Date(clock.value + 3600000).toISOString() }; },
  };
  const identityVerifier = suppliedVerifier ?? (async ({ tokens, expectedNonce }) => ({ issuer: 'https://issuer.example.test', subject: tokens.idToken?.replace('identity-', '') ?? 'same', profileSource: 'verified-id-token', planClass: 'premium', planSource: 'profile-endpoint', capabilities: ['chat', 'tools'], capabilitiesSource: 'profile-endpoint', quality: 'authoritative', freshUntil: new Date(clock.value + 300000).toISOString(), nonceObserved: expectedNonce }));
  const service = new OAuthLifecycleService({ store, vault, keyProvider, provider, identityVerifier, clientId: 'client-test', authorizationEndpoint, redirectUri, scopes: ['openid', 'profile'], now: () => new Date(clock.value) });
  return { root, dataDir, keyDir, store, keyProvider, vault, service, provider, calls, clock };
}

async function callback(service, code = 'same') { const pending = await service.beginAuthorization(); return service.handleCallback({ state: pending.state, code }); }

test('PKCE authorization persists only hashed state and encrypted verifier/nonce', async t => {
  const fx = await fixture(t); const pending = await fx.service.beginAuthorization(); const url = new URL(pending.authorizationUrl);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256'); assert.equal(url.searchParams.get('state'), pending.state); assert.equal(url.searchParams.get('redirect_uri'), redirectUri);
  const row = fx.store.rawForVerification('SELECT * FROM oauth_transactions')[0];
  assert.equal(row.state_hash, crypto.createHash('sha256').update(pending.state).digest('hex')); assert.equal(row.status, 'pending'); assert.equal(row.ciphertext.includes(Buffer.from(url.searchParams.get('code_challenge'))), false);
  const bytes = await fs.readFile(path.join(fx.dataDir, 'phase2.sqlite')); assert.equal(bytes.includes(Buffer.from(pending.state)), false); assert.equal(bytes.includes(Buffer.from('code_verifier')), false);
  fx.vault.close(); await fx.store.close();
});

test('callback rejects unknown replay expired redirect mismatch denial and missing code', async t => {
  const fx = await fixture(t);
  await assert.rejects(fx.service.handleCallback({ state: 'x'.repeat(43), code: 'code' }), error => error.code === 'oauth-state-unknown');
  const mismatch = await fx.service.beginAuthorization(); await assert.rejects(fx.service.handleCallback({ state: mismatch.state, code: 'code', redirectUri: 'http://127.0.0.1:1455/other' }), error => error.code === 'oauth-redirect-mismatch');
  const denied = await fx.service.beginAuthorization(); await assert.rejects(fx.service.handleCallback({ state: denied.state, error: 'access_denied' }), error => error.code === 'oauth-authorization-denied'); await assert.rejects(fx.service.handleCallback({ state: denied.state, code: 'later' }), error => error.code === 'oauth-state-replayed');
  const missing = await fx.service.beginAuthorization(); await assert.rejects(fx.service.handleCallback({ state: missing.state }), error => error.code === 'oauth-code-missing');
  const expired = await fx.service.beginAuthorization(); fx.clock.value += 300001; await assert.rejects(fx.service.handleCallback({ state: expired.state, code: 'late' }), error => error.code === 'oauth-state-expired');
  assert.equal(fx.calls.exchange, 0); fx.vault.close(); await fx.store.close();
});

test('completeWithCode drives the manual copy-code path through the same validation as the redirect callback', async t => {
  const fx = await fixture(t);
  const pending = await fx.service.beginAuthorization();
  // Raw state stays confidential even though it is now sealed in the envelope for recovery.
  const bytes = await fs.readFile(path.join(fx.dataDir, 'phase2.sqlite'));
  assert.equal(bytes.includes(Buffer.from(pending.state)), false);
  const result = await fx.service.completeWithCode({ transactionId: pending.transactionId, code: 'pasted-code' });
  assert.equal(result.account.authorization_state, 'authorized');
  assert.equal(result.deduplicated, false);
  assert.equal(fx.calls.exchange, 1);
  assert.equal(fx.store.rawForVerification("SELECT status FROM oauth_transactions")[0].status, 'consumed');
  // Single-use: the same transaction cannot be completed twice.
  await assert.rejects(fx.service.completeWithCode({ transactionId: pending.transactionId, code: 'pasted-code' }), error => error.code === 'oauth-state-replayed');
  // Unknown / malformed transaction ids are rejected before any exchange.
  await assert.rejects(fx.service.completeWithCode({ transactionId: crypto.randomUUID(), code: 'x' }), error => error.code === 'oauth-transaction-not-found');
  await assert.rejects(fx.service.completeWithCode({ transactionId: null, code: 'x' }), error => error.code === 'oauth-transaction-not-found');
  assert.equal(fx.calls.exchange, 1);
  fx.vault.close(); await fx.store.close();
});

test('completeWithCode enforces expiry and missing-code checks like the redirect path', async t => {
  const fx = await fixture(t);
  const missing = await fx.service.beginAuthorization();
  await assert.rejects(fx.service.completeWithCode({ transactionId: missing.transactionId }), error => error.code === 'oauth-code-missing');
  const expired = await fx.service.beginAuthorization(); fx.clock.value += 300001;
  await assert.rejects(fx.service.completeWithCode({ transactionId: expired.transactionId, code: 'late' }), error => error.code === 'oauth-state-expired');
  assert.equal(fx.calls.exchange, 0);
  fx.vault.close(); await fx.store.close();
});

test('authorization auto-populates the account label from identity on first authorization and preserves it on reauthorization', async t => {
  const fx = await fixture(t, { identityVerifier: async ({ tokens }) => ({ issuer: 'https://issuer.example.test', subject: 'labeled-subject', label: tokens.idToken === 'identity-first' ? 'user@example.test' : 'renamed@example.test' }) });
  const first = await callback(fx.service, 'first');
  assert.equal(first.account.label, 'user@example.test');
  assert.equal(first.deduplicated, false);
  const second = await callback(fx.service, 'second');
  assert.equal(second.deduplicated, true);
  assert.equal(second.account.label, 'user@example.test'); // reauthorization must not overwrite the existing label
  fx.vault.close(); await fx.store.close();
});

test('reauthorization backfills a missing label without touching an operator-set one', async t => {
  const fx = await fixture(t, { identityVerifier: async ({ tokens }) => ({ issuer: 'https://issuer.example.test', subject: 'backfill-subject', label: tokens.idToken === 'identity-first' ? null : 'late@example.test' }) });
  const first = await callback(fx.service, 'first');
  assert.equal(first.account.label, null); // account predates the email-label feature
  const second = await callback(fx.service, 'second');
  assert.equal(second.deduplicated, true);
  assert.equal(second.account.label, 'late@example.test'); // reauthorization fills the gap
  fx.vault.close(); await fx.store.close();
});

test('authorizing a removed account re-admits it (documented recovery path)', async t => {
  const fx = await fixture(t);
  const first = await callback(fx.service);
  const current = fx.store.getAccount(first.account.id);
  fx.store.updateAccount(first.account.id, current.version, { administrativeState: 'removed' });
  const second = await callback(fx.service);
  assert.equal(second.deduplicated, true);
  assert.equal(second.account.administrative_state, 'enabled');
  assert.equal(second.account.authorization_state, 'authorized');
  fx.vault.close(); await fx.store.close();
});

test('authorization leaves the label null when identity provides none', async t => {
  const fx = await fixture(t); const authorized = await callback(fx.service);
  assert.equal(authorized.account.label, null);
  fx.vault.close(); await fx.store.close();
});

test('authorization verifies identity, deduplicates reauthorization, rotates credentials and records freshness', async t => {
  const fx = await fixture(t); const first = await callback(fx.service); const second = await callback(fx.service);
  assert.equal(first.account.id, second.account.id); assert.equal(first.deduplicated, false); assert.equal(second.deduplicated, true); assert.equal(fx.store.listAccounts().length, 1); assert.equal(fx.vault.metadata(first.account.id).generation, 2);
  assert.deepEqual(second.metadata.capabilities, ['chat', 'tools']); assert.equal(second.metadata.quality, 'authoritative'); assert.equal(second.metadata.freshness_state, 'fresh');
  assert.equal(fx.store.rawForVerification("SELECT count(*) AS count FROM oauth_transactions WHERE status='consumed'")[0].count, 2);
  fx.vault.close(); await fx.store.close();
});

test('concurrent callbacks for one verified identity converge on one account and two durable generations', async t => {
  let release; const gate = new Promise(resolve => { release = resolve; }); let exchanges = 0;
  const provider = { async exchangeCode({ code }) { exchanges += 1; if (exchanges === 2) release(); await gate; return { accessToken: `a-${code}`, refreshToken: `r-${code}`, expiresAt: '2026-07-17T21:00:00.000Z', idToken: code }; }, async refresh() { throw new Error('unused'); } };
  const fx = await fixture(t, { provider, identityVerifier: async () => ({ issuer: 'https://issuer.example.test', subject: 'shared-subject' }) }); const first = await fx.service.beginAuthorization(); const second = await fx.service.beginAuthorization();
  const results = await Promise.all([fx.service.handleCallback({ state: first.state, code: 'one' }), fx.service.handleCallback({ state: second.state, code: 'two' })]);
  assert.equal(results[0].account.id, results[1].account.id); assert.equal(fx.store.listAccounts().length, 1); assert.equal(fx.vault.metadata(results[0].account.id).generation, 2); assert.equal(fx.store.rawForVerification("SELECT count(*) AS count FROM oauth_transactions WHERE status='consumed'")[0].count, 2);
  fx.vault.close(); await fx.store.close();
});

test('authorization bundle rolls back account credential and metadata together on a late validation fault', async t => {
  const fx = await fixture(t, { identityVerifier: async () => ({ issuer: 'https://issuer.example.test', subject: 'rollback-subject', capabilities: ['invalid capability with spaces'] }) }); const pending = await fx.service.beginAuthorization();
  await assert.rejects(fx.service.handleCallback({ state: pending.state, code: 'rollback' }), error => error.code === 'oauth-authorization-commit-failed');
  assert.equal(fx.store.rawForVerification('SELECT count(*) AS count FROM accounts')[0].count, 0); assert.equal(fx.store.rawForVerification('SELECT count(*) AS count FROM credential_envelopes')[0].count, 0); assert.equal(fx.store.rawForVerification('SELECT count(*) AS count FROM account_authorization_metadata')[0].count, 0); assert.equal(fx.store.rawForVerification("SELECT status FROM oauth_transactions")[0].status, 'failed');
  fx.vault.close(); await fx.store.close();
});

test('pending callback survives process service restart without persisting raw state', async t => {
  const fx = await fixture(t); const pending = await fx.service.beginAuthorization(); fx.vault.close(); await fx.store.close();
  const store = await Phase2Store.open({ dataDir: fx.dataDir, now: () => new Date(fx.clock.value) }); const vault = await CredentialVault.open({ store, keyProvider: fx.keyProvider, now: () => new Date(fx.clock.value) });
  const service = new OAuthLifecycleService({ store, vault, keyProvider: fx.keyProvider, provider: fx.provider, identityVerifier: async ({ tokens }) => ({ issuer: 'https://issuer.example.test', subject: tokens.idToken.replace('identity-', '') }), clientId: 'client-test', authorizationEndpoint, redirectUri, scopes: ['openid'], now: () => new Date(fx.clock.value) });
  const result = await service.handleCallback({ state: pending.state, code: 'restart' }); assert.equal(result.account.authorization_state, 'authorized');
  vault.close(); await store.close();
});

test('master-key rotation re-encrypts pending OAuth transactions before old-key retirement', async t => {
  const fx = await fixture(t); const pending = await fx.service.beginAuthorization(); const before = fx.store.rawForVerification('SELECT key_version FROM oauth_transactions')[0].key_version;
  const rotation = await fx.vault.rotateMasterKey(); assert.equal(rotation.rotatedOAuthTransactionCount, 1); assert.equal(fx.store.rawForVerification('SELECT key_version FROM oauth_transactions')[0].key_version, before + 1);
  await fx.vault.retireMasterKey(before); const result = await fx.service.handleCallback({ state: pending.state, code: 'after-rotation' }); assert.equal(result.account.authorization_state, 'authorized');
  fx.vault.close(); await fx.store.close();
});

test('concurrent refresh coalesces per account and durably commits rotated refresh token', async t => {
  let release; const gate = new Promise(resolve => { release = resolve; }); let refreshCalls = 0;
  const provider = { async exchangeCode({ code }) { return { accessToken: `a-${code}`, refreshToken: `r-${code}`, expiresAt: '2026-07-17T21:00:00.000Z', idToken: `identity-${code}` }; }, async refresh() { refreshCalls += 1; await gate; return { accessToken: 'a-new', refreshToken: 'r-new', expiresAt: '2026-07-17T22:00:00.000Z' }; } };
  const fx = await fixture(t, { provider }); const authorized = await callback(fx.service, 'same');
  const first = fx.service.refresh(authorized.account.id); const second = fx.service.refresh(authorized.account.id); assert.equal(first, second); release(); await Promise.all([first, second]);
  assert.equal(refreshCalls, 1); assert.equal(fx.vault.metadata(authorized.account.id).generation, 2); assert.equal(await fx.vault.withCredential(authorized.account.id, value => value.refreshToken), 'r-new'); assert.equal(fx.store.getAccount(authorized.account.id).authorization_state, 'authorized');
  fx.vault.close(); await fx.store.close();
});

test('refresh rejection preserves durable credential and blocks scheduling authorization', async t => {
  const provider = { async exchangeCode({ code }) { return { accessToken: `a-${code}`, refreshToken: `r-${code}`, expiresAt: '2026-07-17T21:00:00.000Z', idToken: `identity-${code}` }; }, async refresh() { const error = new Error('redacted'); error.code = 'invalid_grant'; throw error; } };
  const fx = await fixture(t, { provider }); const authorized = await callback(fx.service); const before = fx.vault.metadata(authorized.account.id);
  await assert.rejects(fx.service.refresh(authorized.account.id), error => error.code === 'refresh-rejected'); assert.equal(fx.vault.metadata(authorized.account.id).generation, before.generation); assert.equal(fx.store.getAccount(authorized.account.id).authorization_state, 'reauthorization-required'); assert.equal(fx.store.getAccount(authorized.account.id).health_state, 'unavailable');
  fx.vault.close(); await fx.store.close();
});

test('restart recovery distinguishes refresh interruption before and after durable credential commit', async t => {
  const fx = await fixture(t); const authorized = await callback(fx.service); const accountId = authorized.account.id; const base = fx.vault.metadata(accountId).generation;
  fx.store.beginAccountRefresh({ accountId, expectedAccountVersion: fx.store.getAccount(accountId).version, baseGeneration: base, at: new Date(fx.clock.value).toISOString() }); fx.vault.close(); await fx.store.close();
  let store = await Phase2Store.open({ dataDir: fx.dataDir, now: () => new Date(fx.clock.value) }); let vault = await CredentialVault.open({ store, keyProvider: fx.keyProvider, now: () => new Date(fx.clock.value) });
  let service = new OAuthLifecycleService({ store, vault, keyProvider: fx.keyProvider, provider: fx.provider, identityVerifier: async () => ({ issuer: 'i', subject: 's' }), clientId: 'client-test', authorizationEndpoint, redirectUri, now: () => new Date(fx.clock.value) });
  assert.deepEqual(await service.recover(), { expiredOAuthTransactions: 0, failedOAuthTransactions: 0, committedRefreshes: 0, rolledBackRefreshes: 1 }); assert.equal(store.getAccount(accountId).authorization_state, 'authorized'); assert.equal(vault.metadata(accountId).generation, base);
  const second = store.beginAccountRefresh({ accountId, expectedAccountVersion: store.getAccount(accountId).version, baseGeneration: base, at: new Date(fx.clock.value).toISOString() });
  await vault.put({ accountId, expectedGeneration: base, credentials: { accessToken: 'post-crash-access', refreshToken: 'post-crash-refresh', expiresAt: '2026-07-17T22:00:00.000Z' } }); assert.equal(store.getRefreshOperation(second.operation.id).status, 'refreshing');
  vault.close(); await store.close(); store = await Phase2Store.open({ dataDir: fx.dataDir, now: () => new Date(fx.clock.value) }); vault = await CredentialVault.open({ store, keyProvider: fx.keyProvider, now: () => new Date(fx.clock.value) });
  service = new OAuthLifecycleService({ store, vault, keyProvider: fx.keyProvider, provider: fx.provider, identityVerifier: async () => ({ issuer: 'i', subject: 's' }), clientId: 'client-test', authorizationEndpoint, redirectUri, now: () => new Date(fx.clock.value) });
  assert.deepEqual(await service.recover(), { expiredOAuthTransactions: 0, failedOAuthTransactions: 0, committedRefreshes: 1, rolledBackRefreshes: 0 }); assert.equal(store.getAccount(accountId).authorization_state, 'authorized'); assert.equal(vault.metadata(accountId).generation, base + 1);
  vault.close(); await store.close();
});

test('SIGKILL refresh checkpoints recover from durable generation without inventing token state', async t => {
  const fx = await fixture(t); const authorized = await callback(fx.service); const accountId = authorized.account.id; fx.vault.close(); await fx.store.close();
  for (const phase of ['after-refresh-begin', 'after-credential-commit']) {
    const child = spawn(process.execPath, ['scripts/m03-refresh-crash.mjs', fx.dataDir, fx.keyDir, accountId, phase], { cwd: path.resolve('.'), stdio: ['ignore', 'pipe', 'pipe'] }); const [chunk] = await once(child.stdout, 'data'); assert.equal(chunk.toString(), `checkpoint:${phase}\n`);
    const exited = once(child, 'exit'); child.kill('SIGKILL'); await exited; await fs.unlink(path.join(fx.dataDir, '.writer.lock'));
    const store = await Phase2Store.open({ dataDir: fx.dataDir, now: () => new Date(fx.clock.value) }); const vault = await CredentialVault.open({ store, keyProvider: fx.keyProvider, now: () => new Date(fx.clock.value) }); const beforeRecovery = vault.metadata(accountId).generation;
    const service = new OAuthLifecycleService({ store, vault, keyProvider: fx.keyProvider, provider: fx.provider, identityVerifier: async () => ({ issuer: 'i', subject: 's' }), clientId: 'client-test', authorizationEndpoint, redirectUri, now: () => new Date(fx.clock.value) }); const result = await service.recover();
    assert.equal(result[phase === 'after-credential-commit' ? 'committedRefreshes' : 'rolledBackRefreshes'], 1); assert.equal(store.getAccount(accountId).authorization_state, 'authorized'); assert.equal(vault.metadata(accountId).generation, beforeRecovery);
    vault.close(); await store.close();
  }
});

test('authorization metadata refresh preserves source and marks failed expired observations stale', async t => {
  let fail = false; const clock = { value: Date.parse('2026-07-17T20:00:00.000Z') };
  const provider = { async exchangeCode({ code }) { return { accessToken: `a-${code}`, refreshToken: `r-${code}`, expiresAt: '2026-07-17T22:00:00.000Z', idToken: `identity-${code}` }; }, async refresh() { throw new Error('unused'); }, async fetchAuthorizationMetadata() { if (fail) throw new Error('redacted'); return { profileSource: 'profile-endpoint', planClass: 'pro', planSource: 'profile-endpoint', capabilities: ['chat', 'tools'], capabilitiesSource: 'profile-endpoint', quality: 'authoritative', freshUntil: new Date(clock.value + 100).toISOString() }; } };
  const fx = await fixture(t, { clock, provider }); const authorized = await callback(fx.service); const fresh = await fx.service.refreshAuthorizationMetadata(authorized.account.id); assert.equal(fresh.freshness_state, 'fresh'); assert.equal(fresh.plan_class, 'pro');
  clock.value += 101; fail = true; await assert.rejects(fx.service.refreshAuthorizationMetadata(authorized.account.id), error => error.code === 'metadata-refresh-failed'); const stale = fx.store.getAuthorizationMetadata(authorized.account.id); assert.equal(stale.freshness_state, 'stale'); assert.equal(stale.plan_class, 'pro'); assert.equal(stale.last_error_class, 'metadata-refresh-failed');
  fx.vault.close(); await fx.store.close();
});

test('credential removal deletes envelope metadata and cache without physical-erasure claim', async t => {
  const fx = await fixture(t); const authorized = await callback(fx.service); await fx.vault.withAccessToken(authorized.account.id, value => value.length);
  const result = fx.service.removeCredentials(authorized.account.id); assert.deepEqual(result, { accountId: authorized.account.id, credentialDeleted: true, cacheInvalidated: true }); assert.equal(fx.vault.metadata(authorized.account.id), null); assert.equal(fx.store.getAuthorizationMetadata(authorized.account.id), null); assert.equal(fx.vault.diagnostics().cacheEntries, 0);
  fx.vault.close(); await fx.store.close();
});

test('OIDC verifier authenticates signature issuer audience nonce subject and time claims', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' }); Object.assign(jwk, { kid: 'key-1', alg: 'RS256', use: 'sig' });
  const now = Date.parse('2026-07-17T20:00:00.000Z'); const seconds = Math.floor(now / 1000);
  const sign = claims => {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'key-1', typ: 'JWT' })).toString('base64url'); const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const signature = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url'); return `${header}.${payload}.${signature}`;
  };
  const claims = { iss: 'https://issuer.example.test', aud: 'client-test', sub: 'subject-1', nonce: 'nonce-1', iat: seconds, exp: seconds + 300 };
  const verify = createOidcIdentityVerifier({ issuer: claims.iss, audience: claims.aud, jwksResolver: async () => jwk, now: () => new Date(now), clockToleranceSeconds: 0 });
  assert.deepEqual(await verify({ tokens: { idToken: sign(claims) }, expectedNonce: claims.nonce, clientId: claims.aud }), { issuer: claims.iss, subject: claims.sub, profileSource: 'verified-id-token', planClass: null, planSource: 'unknown', capabilities: [], capabilitiesSource: 'unknown', quality: 'authoritative' });
  for (const mutation of [
    { nonce: 'wrong' }, { iss: 'https://evil.example.test' }, { aud: 'other-client' }, { sub: '' }, { exp: seconds - 1 }, { nbf: seconds + 1 },
  ]) await assert.rejects(verify({ tokens: { idToken: sign({ ...claims, ...mutation }) }, expectedNonce: claims.nonce, clientId: claims.aud }), error => error.code === 'id-token-claims-invalid');
  const valid = sign(claims); const pieces = valid.split('.'); pieces[1] = Buffer.from(JSON.stringify({ ...claims, sub: 'tampered' })).toString('base64url');
  await assert.rejects(verify({ tokens: { idToken: pieces.join('.') }, expectedNonce: claims.nonce, clientId: claims.aud }), error => error.code === 'id-token-signature-invalid');
  await assert.rejects(verify({ tokens: { idToken: 'not-a-jwt' }, expectedNonce: claims.nonce, clientId: claims.aud }), error => error.code === 'id-token-malformed');
});
