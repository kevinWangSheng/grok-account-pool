import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { AccountingLedger } from '../src/accounting/ledger.mjs';
import { AccountingQueryService } from '../src/accounting/query-service.mjs';
import { AccountManagementService } from '../src/accounts/management-service.mjs';
import { OAuthLifecycleService } from '../src/accounts/oauth-lifecycle.mjs';
import { AccountService } from '../src/accounts/service.mjs';
import { startPhase2Application } from '../src/runtime/application.mjs';
import { ManagementObservabilityService } from '../src/observability/management-service.mjs';
import { RequestManagementQuery } from '../src/observability/management-query.mjs';
import { LiveEventHub } from '../src/observability/query.mjs';
import { SchedulerQueryService } from '../src/scheduling/query-service.mjs';
import { CredentialVault } from '../src/security/credential-vault.mjs';
import { InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';
import { SessionManagementQuery } from '../src/sessions/management-query.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const accountKey = 'm10-t06-account-pseudonym-key';
const handleKey = 'm10-t06-management-handle-key';
const cursorKey = 'm10-t06-owner-query-cursor-key-32-bytes';
const at = '2026-07-20T10:00:00.000Z';
const accountId = index => `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
const uuid = suffix => `10000000-0000-4000-8000-${suffix.toString(16).padStart(12, '0')}`;

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-t06-'));
  const clock = { value: Date.parse(at) };
  const store = await Phase2Store.open({ dataDir: path.join(root, 'data'), now: () => new Date(clock.value) });
  const keyProvider = new InMemoryMasterKeyProvider();
  const vault = await CredentialVault.open({ store, keyProvider, now: () => new Date(clock.value) });
  const provider = {
    exchangeFails: false,
    refreshFails: false,
    async exchangeCode({ code }) { if (this.exchangeFails) throw new Error('exchange rejected'); return { accessToken: `access-${code}`, refreshToken: `refresh-${code}`, expiresAt: new Date(clock.value + 3_600_000).toISOString(), idToken: `identity-${code}` }; },
    async refresh() { if (this.refreshFails) { const error = new Error('refresh rejected'); error.code = 'invalid_grant'; throw error; } return { accessToken: 'access-refreshed', refreshToken: 'refresh-refreshed', expiresAt: new Date(clock.value + 3_600_000).toISOString() }; },
  };
  const oauthService = new OAuthLifecycleService({
    store, vault, keyProvider, provider, clientId: 'm10-t06-client', authorizationEndpoint: 'https://accounts.example.test/authorize',
    redirectUri: 'http://127.0.0.1:4790/api/management/v1/oauth/callback', scopes: ['openid'], now: () => new Date(clock.value),
    identityVerifier: async () => ({ issuer: 'https://issuer.example.test', subject: 'stable-subject', profileSource: 'verified-id-token', planClass: 'pro', planSource: 'profile-endpoint', capabilities: ['chat'], capabilitiesSource: 'profile-endpoint', quality: 'authoritative', freshUntil: new Date(clock.value + 300_000).toISOString() }),
  });
  const accounts = new AccountService({ store, pseudonymKey: accountKey, now: () => new Date(clock.value) });
  const accounting = new AccountingQueryService({ store });
  const scheduling = new SchedulerQueryService({ store, perAccountLimit: 4 });
  const pseudonymizer = { forAccount: id => accounts.pseudonym(id) };
  const requestQuery = new RequestManagementQuery({ store, cursorKey, pseudonymizer, now: () => new Date(clock.value) });
  const sessionQuery = new SessionManagementQuery({ store, cursorKey, pseudonymizer, now: () => new Date(clock.value) });
  const observabilityQuery = new ManagementObservabilityService({ store, liveHub: new LiveEventHub({ latestCursor: store.eventDiagnostics().latestCursor }) });
  const management = new AccountManagementService({ accountService: accounts, oauthService, schedulerQuery: scheduling, accountingQuery: accounting, requestQuery, sessionQuery, observabilityQuery, handleKey, now: () => new Date(clock.value) });
  t.after(async () => { vault.close(); await store.close(); await fs.rm(root, { recursive: true, force: true }); });
  return { root, clock, store, vault, provider, oauthService, accounts, accounting, scheduling, management };
}

function register(service, index, overrides = {}) {
  return service.register({ id: accountId(index), upstreamIdentityHash: crypto.createHash('sha256').update(`t06-identity-${index}`).digest('hex'), label: `Operator ${index}`, authorizationState: 'authorized', idempotencyKey: `register-m10-t06-${index}`, ...overrides });
}

test('operator list covers 0/1/2/10/100 accounts with typed states, pagination and duplicate labels', async t => {
  const fx = await fixture(t);
  assert.equal(fx.management.operatorList().total, 0);
  assert.deepEqual(fx.management.operatorList().items, []);
  register(fx.accounts, 1); register(fx.accounts, 2, { label: 'Operator 1' }); // duplicate label
  for (let index = 3; index <= 100; index += 1) {
    register(fx.accounts, index);
    if ([10, 100].includes(index)) assert.equal(fx.management.operatorList({ limit: 1000 }).total, index);
  }
  assert.equal(fx.management.operatorList({ limit: 1000 }).total, 100);
  const full = fx.management.operatorList({ limit: 200 });
  assert.equal(full.total, 100); assert.equal(full.items.length, 100);
  assert.equal(full.items.filter(item => item.label === 'Operator 1').length, 2);
  const row = full.items[0];
  assert.match(row.id, /^acct-[0-9a-f]{16}$/);
  assert.match(row.revision, /^revision-\d+$/);
  for (const field of ['administrativeState', 'authorizationState', 'schedulerState', 'healthState', 'capacityClass', 'load', 'priority', 'weight', 'plan', 'attentionReason', 'updatedAt', 'observedAt']) assert.ok(field in row, `row missing ${field}`);
  for (const field of ['class', 'source', 'quality', 'freshness', 'observedAt']) assert.ok(field in row.plan, `row plan missing ${field}`);
  // pagination: 10 pages of 10, no duplicates or gaps
  const seen = new Set(); let cursor = null;
  for (let page = 0; page < 10; page += 1) {
    const result = fx.management.operatorList({ limit: 10, cursor });
    assert.equal(result.items.length, 10);
    for (const item of result.items) { assert.equal(seen.has(item.id), false); seen.add(item.id); }
    cursor = result.nextCursor;
  }
  assert.equal(seen.size, 100); assert.equal(cursor, null);
  // search + state filter delegate to the stable snapshot semantics
  assert.equal(fx.management.operatorList({ search: 'Operator 55' }).total, 1);
  assert.equal(fx.management.operatorList({ state: 'disabled' }).total, 0);
  const serialized = JSON.stringify(full);
  assert.equal(serialized.includes(accountId(1)), false);
  assert.equal(serialized.includes(crypto.createHash('sha256').update('t06-identity-1').digest('hex')), false);
});

test('operator projection covers the full administrative/authorization/health/capacity Cartesian matrix and scheduler states', async t => {
  const fx = await fixture(t);
  const administrativeStates = ['enabled', 'disabled', 'draining', 'removed'];
  const authorizationStates = ['unknown', 'authorized', 'refreshing', 'reauthorization-required', 'invalid', 'revoked'];
  const healthStates = ['unknown', 'healthy', 'degraded', 'cooldown', 'unavailable'];
  const capacityClasses = ['available', 'quota-exhausted', 'rate-limit-or-exhaustion', 'concurrency-limited', 'authorization-invalid', 'plan-restricted', 'upstream-overload', 'unknown'];
  const expected = new Set();
  const ledger = new AccountingLedger({ store: fx.store, now: () => new Date(fx.clock.value) });
  let index = 1000;
  for (const administrativeState of administrativeStates) for (const authorizationState of authorizationStates) for (const healthState of healthStates) for (const capacityClass of capacityClasses) {
    const label = `${administrativeState}|${authorizationState}|${healthState}|${capacityClass}`;
    register(fx.accounts, index, { label, authorizationState });
    if (administrativeState !== 'enabled' || healthState !== 'unknown') fx.store.updateAccount(accountId(index), 1, { administrativeState, healthState }, at);
    const unknown = capacityClass === 'unknown';
    ledger.ingestQuota({
      sourceObservationId: `matrix-${index}`,
      accountId: accountId(index),
      metric: 'requests.remaining',
      value: unknown ? null : capacityClass === 'quota-exhausted' ? 0 : 1,
      unit: 'requests', source: 'matrix-fixture', quality: unknown ? 'unknown' : 'authoritative', freshness: unknown ? 'unknown' : 'fresh', capacityClass,
    });
    expected.add(label); index += 1;
  }
  const observed = new Set();
  for (const state of administrativeStates) {
    const page = fx.management.operatorList({ state, limit: 1000 });
    assert.equal(page.total, authorizationStates.length * healthStates.length * capacityClasses.length);
    for (const item of page.items) {
      observed.add(item.label);
      const [expectedAdministrative, expectedAuthorization, expectedHealth, expectedCapacity] = item.label.split('|');
      assert.equal(item.administrativeState, state);
      assert.equal(item.administrativeState, expectedAdministrative);
      assert.equal(item.authorizationState, expectedAuthorization);
      assert.equal(item.healthState, expectedHealth);
      assert.equal(item.capacityClass, expectedCapacity);
      assert.equal(item.observedAt, page.observedAt);
      assert.ok(['matrix-fixture'].includes(item.plan.source) || item.plan.source === 'unobserved');
    }
  }
  assert.deepEqual(observed, expected);
  const schedulerStates = ['healthy', 'cooldown', 'circuit-open', 'half-open'];
  for (let offset = 0; offset < schedulerStates.length; offset += 1) {
    const state = schedulerStates[offset];
    fx.store.setSchedulerHealth({ accountId: accountId(1000 + offset), state, consecutiveFailures: offset, cooldownUntil: state === 'cooldown' ? new Date(fx.clock.value + 60_000).toISOString() : null });
    const detail = await fx.management.operatorDetail(fx.management.accountHandle(accountId(1000 + offset)));
    assert.equal(detail.schedulerState, state);
    assert.equal(detail.recentFailures.consecutive, offset);
  }
  const withoutSchedulerHealth = await fx.management.operatorDetail(fx.management.accountHandle(accountId(1004)));
  assert.equal(withoutSchedulerHealth.schedulerState, 'unknown');
});

test('operator detail distinguishes unknown/stale/partial plan-quota and reconciles related counts to sources', async t => {
  const fx = await fixture(t);
  register(fx.accounts, 1); register(fx.accounts, 2); register(fx.accounts, 3);
  fx.store.updateAccount(accountId(1), 1, { healthState: 'healthy' }, at);
  fx.store.upsertAuthorizationMetadata({ accountId: accountId(1), profileSource: 'fixture', planClass: 'pro', planSource: 'fixture', capabilities: ['chat'], capabilitiesSource: 'fixture', quality: 'authoritative', freshnessState: 'stale', observedAt: at, at });
  const ledger = new AccountingLedger({ store: fx.store, now: () => new Date(fx.clock.value) });
  ledger.ingestQuota({ sourceObservationId: 't06-quota-1', accountId: accountId(1), metric: 'requests.remaining', value: 0, unit: 'requests', source: 'provider-header', quality: 'authoritative', freshness: 'fresh' });
  ledger.ingestQuota({ sourceObservationId: 't06-quota-unknown', accountId: accountId(1), metric: 'tokens.remaining', value: null, unit: 'tokens', source: 'provider-header', quality: 'unknown', freshness: 'unknown' });
  fx.store.upsertAuthorizationMetadata({ accountId: accountId(3), profileSource: 'partial-fixture', planClass: null, planSource: 'unobserved', capabilities: ['chat'], capabilitiesSource: 'partial-fixture', quality: 'derived', freshnessState: 'fresh', observedAt: at, at });
  const handle1 = fx.management.accountHandle(accountId(1)); const handle2 = fx.management.accountHandle(accountId(2)); const handle3 = fx.management.accountHandle(accountId(3));
  const detail = await fx.management.operatorDetail(handle1);
  assert.equal(detail.profile.planClass, 'pro'); assert.equal(detail.profile.freshness, 'stale'); assert.equal(detail.plan.quality, 'authoritative');
  assert.equal(detail.capacity.capacityClass, 'quota-exhausted');
  assert.equal(detail.scheduling.eligible, false); assert.equal(detail.scheduling.whyNotServing, 'capacity-quota-exhausted');
  assert.equal(detail.attentionReason, 'capacity-quota-exhausted');
  assert.equal(detail.quota.length, 2); assert.equal(detail.quota.find(item => item.metric === 'tokens.remaining').quality, 'unknown'); assert.equal(detail.related.quota === undefined, true); // quota links stay within the paginated quota endpoint
  const unknown = await fx.management.operatorDetail(handle2);
  assert.equal(unknown.profile, null); assert.equal(unknown.plan.quality, 'unknown');
  assert.equal(unknown.capacity.capacityClass, 'unknown'); assert.equal(unknown.capacity.quality, 'unknown');
  assert.equal(unknown.quota.length, 0); assert.equal(unknown.tokens.observationCount, 0);
  const partial = await fx.management.operatorDetail(handle3);
  assert.equal(partial.plan.class, null); assert.equal(partial.plan.quality, 'derived');
  assert.deepEqual(partial.capabilities.values, ['chat']); assert.equal(partial.capabilities.source, 'partial-fixture');
  // authorization block carries owner timestamps without token material
  assert.equal(detail.authorization.state, 'authorized'); assert.equal(detail.authorization.credentialPresent, false);
  assert.ok('authorizedAt' in detail.authorization && 'refreshedAt' in detail.authorization && 'lastErrorClass' in detail.authorization);
  // related-resource counts reconcile to owning source collections (zero case)
  assert.deepEqual({ requests: detail.related.requests.count, sessions: detail.related.sessions.count, usage: detail.related.usage.count }, { requests: 0, sessions: 0, usage: 0 });
  assert.equal(detail.related.audit.count, fx.store.listAudit({ targetType: 'account', targetPseudonym: handle1, limit: 100 }).length);
  assert.equal(JSON.stringify(detail).includes(accountId(1)), false);
});

test('operator detail reports bindings by state, recent failures and request summary from owner facts', async t => {
  const fx = await fixture(t); register(fx.accounts, 1);
  const handle = fx.management.accountHandle(accountId(1));
  // bindings: one active, one released
  fx.store.createConversation({ id: uuid(1), clientId: uuid(101), at });
  fx.store.createConversation({ id: uuid(2), clientId: uuid(102), at });
  fx.store.bindConversation({ conversationId: uuid(1), accountId: accountId(1), at });
  fx.store.bindConversation({ conversationId: uuid(2), accountId: accountId(1), at });
  fx.store.bindConversation({ conversationId: uuid(2), accountId: accountId(1), expectedVersion: 1, state: 'released', at });
  // requests/attempts: one completed, two failed on a second request
  fx.store.createTurn({ id: uuid(11), conversationId: uuid(1), operation: 'new', at });
  fx.store.createRequest({ id: uuid(21), turnId: uuid(11), routeClass: 'model', at });
  fx.store.createAttempt({ id: uuid(31), requestId: uuid(21), accountId: accountId(1), ordinal: 1, at });
  fx.store.completeAttempt(uuid(31), { state: 'failed', failureClass: 'upstream-429', outputBoundary: 'no-output', sideEffectState: 'none', at });
  fx.store.createAttempt({ id: uuid(32), requestId: uuid(21), accountId: accountId(1), ordinal: 2, at });
  fx.store.completeAttempt(uuid(32), { state: 'completed', outputBoundary: 'complete', sideEffectState: 'observed', at });
  fx.store.setSchedulerHealth({ accountId: accountId(1), state: 'cooldown', consecutiveFailures: 1, cooldownUntil: new Date(fx.clock.value + 60_000).toISOString() });
  const detail = await fx.management.operatorDetail(handle);
  assert.deepEqual(detail.bindings.counts, { active: 1, draining: 0, migrationPending: 0, released: 1, total: 2 });
  assert.equal(detail.bindings.preview.length, 1); assert.equal(detail.bindings.preview[0].sessionId, uuid(1));
  assert.equal(detail.bindings.previewLimit, 20); assert.equal(detail.bindings.total, 1); assert.equal(detail.bindings.truncated, false);
  assert.deepEqual(detail.requests, { requests: 1, attempts: 2, failedAttempts: 1 });
  assert.equal(detail.recentFailures.consecutive, 1);
  assert.equal(detail.recentFailures.items.length, 1);
  assert.equal(detail.recentFailures.items[0].failureClass, 'upstream-429');
  assert.equal(detail.recentFailures.items[0].requestId, uuid(21));
  assert.equal(detail.related.requests.count, 1); assert.equal(detail.related.sessions.count, 2);
  assert.equal(detail.schedulerState, 'cooldown');
  assert.equal(detail.scheduling.schedulerHealth.state, 'cooldown');
  assert.equal(detail.consistency.version, 'owner-read-snapshot/v1');
  assert.equal(detail.consistency.accountRevision, detail.revision);
});

test('operator detail bounds a large binding preview while preserving exact totals', async t => {
  const fx = await fixture(t); register(fx.accounts, 1);
  for (let index = 1; index <= 25; index += 1) {
    fx.store.createConversation({ id: uuid(1000 + index), clientId: uuid(2000 + index), at });
    fx.store.bindConversation({ conversationId: uuid(1000 + index), accountId: accountId(1), at });
  }
  const detail = await fx.management.operatorDetail(fx.management.accountHandle(accountId(1)));
  assert.equal(detail.bindings.preview.length, 20);
  assert.equal(detail.bindings.previewLimit, 20);
  assert.equal(detail.bindings.total, 25);
  assert.equal(detail.bindings.truncated, true);
  assert.deepEqual(detail.bindings.counts, { active: 25, draining: 0, migrationPending: 0, released: 0, total: 25 });
  assert.equal(detail.related.sessions.count, 25);
  assert.ok(Buffer.byteLength(JSON.stringify(detail)) < 64 * 1024);
});

test('operator OAuth detail covers pending/launch/countdown/cancel/expiry and consumed final-account linkage', async t => {
  const fx = await fixture(t);
  const started = await fx.management.startAuthorization({ idempotencyKey: 'm10-t06-detail-start-1' });
  const pending = fx.management.authorizationDetail(started.workflowId);
  assert.equal(pending.method, 'authorization-code-pkce'); assert.equal(pending.status, 'pending');
  assert.equal(typeof pending.countdownSeconds, 'number'); assert.ok(pending.countdownSeconds > 0);
  assert.equal(pending.capabilities.launchUrl, started.launchUrl);
  assert.equal(pending.capabilities.manualCodeEntry, true); assert.equal(pending.capabilities.callback, true);
  assert.deepEqual(pending.actions.map(action => action.action).sort(), ['cancel', 'complete-manual', 'launch']);
  assert.equal(pending.finalAccount, null); assert.equal(pending.errorClass, null);
  assert.equal(JSON.stringify(pending).includes('code_challenge'), false);
  // cancel -> terminal cancelled with retry
  const cancelled = await fx.management.startAuthorization({ idempotencyKey: 'm10-t06-detail-start-2' });
  fx.management.cancelAuthorization(cancelled.workflowId);
  const cancelledDetail = fx.management.authorizationDetail(cancelled.workflowId);
  assert.equal(cancelledDetail.status, 'cancelled'); assert.equal(cancelledDetail.countdownSeconds, null);
  assert.equal(cancelledDetail.capabilities.launchUrl, null);
  assert.deepEqual(cancelledDetail.actions.map(action => action.action), ['retry']);
  // expiry -> write-through expired with retry
  const expiring = await fx.management.startAuthorization({ idempotencyKey: 'm10-t06-detail-start-3' });
  fx.clock.value = Date.parse(expiring.expiresAt) + 1000;
  const expiredDetail = fx.management.authorizationDetail(expiring.workflowId);
  assert.equal(expiredDetail.status, 'expired'); assert.equal(expiredDetail.errorClass, 'authorization-expired');
  assert.deepEqual(expiredDetail.actions.map(action => action.action), ['retry']);
  fx.clock.value = Date.parse(at);
  // consumed -> final account reference resolves through the durable callback audit
  const completed = await fx.management.startAuthorization({ idempotencyKey: 'm10-t06-detail-start-4' });
  const launch = fx.management.consumeLaunch(completed.workflowId);
  const state = new URL(launch.location).searchParams.get('state');
  const callback = await fx.management.callback({ state, code: 'operator-code' });
  const consumed = fx.management.authorizationDetail(completed.workflowId);
  assert.equal(consumed.status, 'consumed'); assert.equal(consumed.finalAccount, callback.account.id);
  assert.deepEqual(consumed.actions.map(action => action.action).sort(), ['reauthorize', 'refresh']);
  assert.equal(consumed.countdownSeconds, null);
  assert.equal(JSON.stringify(consumed).includes('access-operator-code'), false);
  const authorizedDetail = await fx.management.operatorDetail(callback.account.id);
  assert.equal(authorizedDetail.authorization.credentialPresent, true);
  assert.equal(authorizedDetail.authorization.accessTokenExpiresAt, new Date(fx.clock.value + 3_600_000).toISOString());
  assert.equal(authorizedDetail.authorization.expiryQuality, 'authoritative');
  assert.equal(authorizedDetail.authorization.tokenType, 'bearer');

  // A second authorization for the same verified identity deduplicates to one account.
  const duplicate = await fx.management.startAuthorization({ idempotencyKey: 'm10-t06-detail-start-5' });
  const deduplicated = await fx.management.callback({ workflowId: duplicate.workflowId, code: 'second-code' });
  assert.equal(deduplicated.deduplicated, true);
  assert.equal(deduplicated.account.id, callback.account.id);
  assert.equal(fx.store.listAccounts().length, 1);

  // Refresh success retains identity; invalid_grant moves to reauthorization-required.
  const refreshed = await fx.management.refreshAccount(callback.account.id);
  assert.equal(refreshed.account.id, callback.account.id);
  fx.provider.refreshFails = true;
  await assert.rejects(fx.management.refreshAccount(callback.account.id), error => error.code === 'refresh-rejected');
  assert.equal(fx.management.get(callback.account.id).authorization, 'reauthorization-required');
  fx.provider.refreshFails = false;

  // Reauthorization restores the same account identity.
  const reauthorization = await fx.management.reauthorizeAccount(callback.account.id, { idempotencyKey: 'm10-t06-detail-reauthorize-1' });
  const reauthorized = await fx.management.callback({ workflowId: reauthorization.workflowId, code: 'reauthorize-code' });
  assert.equal(reauthorized.account.id, callback.account.id);
  assert.equal(reauthorized.account.authorization, 'authorized');

  // Provider denial and exchange failure are terminal, typed, retryable workflow states.
  const denied = await fx.management.startAuthorization({ idempotencyKey: 'm10-t06-detail-denied-1' });
  await assert.rejects(fx.management.callback({ workflowId: denied.workflowId, error: 'access_denied' }), error => error.code === 'oauth-authorization-denied');
  const deniedDetail = fx.management.authorizationDetail(denied.workflowId);
  assert.equal(deniedDetail.status, 'denied'); assert.equal(deniedDetail.errorClass, 'provider-denied');
  assert.deepEqual(deniedDetail.actions.map(action => action.action), ['retry']);

  fx.provider.exchangeFails = true;
  const failed = await fx.management.startAuthorization({ idempotencyKey: 'm10-t06-detail-failed-1' });
  await assert.rejects(fx.management.callback({ workflowId: failed.workflowId, code: 'rejected-code' }), error => error.code === 'oauth-exchange-failed');
  const failedDetail = fx.management.authorizationDetail(failed.workflowId);
  assert.equal(failedDetail.status, 'failed'); assert.equal(failedDetail.errorClass, 'exchange-or-commit-failed');
  assert.deepEqual(failedDetail.actions.map(action => action.action), ['retry']);
});

// --- assembled loopback HTTP integration against the canonical contract ---

const config = dataDir => ({
  dataDir, host: '127.0.0.1', modelPort: 0, managementPort: 0, schemaMinVersion: 6, schemaMaxVersion: 6,
  requestTimeoutMs: 2_000, idleStreamTimeoutMs: 1_000, shutdownGraceMs: 1_000,
  modelConcurrency: 4, managementConcurrency: 4, managementRateLimit: 1000, managementRateWindowMs: 60_000,
  modelBodyBytes: 1024, managementBodyBytes: 4096, headerBytes: 8192,
});

async function httpFixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-t06-http-'));
  const upstream = http.createServer((_request, response) => response.writeHead(404).end());
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const clock = { value: Date.parse(at) };
  const application = await startPhase2Application({
    config: config(path.join(root, 'data')), upstreamBaseUrl: `http://127.0.0.1:${upstream.address().port}/v1`,
    keyProvider: new InMemoryMasterKeyProvider(), pseudonymKey: 'm10-t06-pseudonym-key-32-bytes-x',
    managementProtectionKey: 'm10-t06-protection-key-at-least-32', now: () => new Date(clock.value), ...options,
  });
  t.after(async () => {
    await application.shutdown(); upstream.closeAllConnections?.(); await new Promise(resolve => upstream.close(resolve));
    await fs.rm(root, { recursive: true, force: true });
  });
  return { application, clock, base: `${application.managementOrigin()}/api/management/v1` };
}

const json = async response => response.json();

function oauthServiceFactory(clock) {
  return ({ store, vault, keyProvider, now }) => new OAuthLifecycleService({
    store, vault, keyProvider, now, clientId: 'm10-t06-http-client', authorizationEndpoint: 'https://identity.invalid/authorize',
    redirectUri: 'http://127.0.0.1/oauth/callback', scopes: ['openid'],
    provider: {
      exchangeCode: async ({ code }) => ({ accessToken: `access-${code}`, refreshToken: `refresh-${code}`, expiresAt: '2026-07-21T10:00:00.000Z', tokenType: 'bearer', idToken: 'fixture' }),
      refresh: async () => { if (clock.refreshFails) { const error = new Error('denied'); error.code = 'invalid_grant'; throw error; } return { accessToken: 'access-refreshed', refreshToken: 'refresh-refreshed', expiresAt: '2026-07-21T10:00:00.000Z', tokenType: 'bearer' }; },
    },
    identityVerifier: async () => ({ issuer: 'https://identity.invalid', subject: 'm10-t06-subject', profileSource: 'verified-id-token', planClass: 'team', planSource: 'fixture', capabilities: ['chat'], capabilitiesSource: 'fixture', quality: 'authoritative' }),
  });
}

async function mutate(base, route, { method = 'POST', revision = 'revision-1', value = {}, key = crypto.randomUUID() } = {}) {
  const protection = await json(await fetch(`${base}/protection`));
  return fetch(`${base}${route}`, { method, headers: {
    origin: new URL(base).origin, 'content-type': 'application/json', 'x-management-request-token': protection.token,
    'if-match': revision, 'idempotency-key': key, 'x-management-actor': 'm10-t06-verifier',
  }, body: method === 'DELETE' || value === undefined ? undefined : JSON.stringify(value) });
}

async function followRelated(base, related, { limit = 2 } = {}) {
  const items = []; let cursor = null; let pages = 0;
  do {
    const url = new URL(related.link.path, new URL(base).origin);
    for (const [name, value] of Object.entries(related.link.query)) url.searchParams.set(name, value);
    url.searchParams.set('limit', String(limit));
    if (cursor) url.searchParams.set('cursor', cursor);
    const response = await fetch(url); const body = await json(response);
    assert.equal(response.status, 200, `${url.pathname}: ${JSON.stringify(body)}`);
    items.push(...body.items); cursor = body.nextCursor ?? null; pages += 1;
    assert.ok(pages < 100, 'related pagination did not terminate');
  } while (cursor);
  return { items, pages };
}

test('HTTP operator endpoints serve list/detail/OAuth with schema-validated bodies and typed negatives', async t => {
  const clock = { refreshFails: false };
  const { application, base } = await httpFixture(t, { oauthServiceFactory: oauthServiceFactory(clock) });
  const seeded = application.management.accountService.register({
    id: accountId(900), upstreamIdentityHash: 'e'.repeat(64), label: 'HTTP operator account',
    idempotencyKey: 'm10-t06-http-register', actorType: 'verifier', reasonCode: 'verifier.register',
  });
  assert.ok(seeded);
  // operator list
  const list = await json(await fetch(`${base}/operator/accounts`));
  assert.equal(list.total, 1); assert.equal(list.items[0].label, 'HTTP operator account');
  assert.match(list.items[0].id, /^acct-[0-9a-f]{16}$/);
  const handle = list.items[0].id;
  // operator detail passes transport response validation against OperatorAccountDetail
  const detailResponse = await fetch(`${base}/operator/accounts/${handle}`);
  assert.equal(detailResponse.status, 200);
  const detail = await json(detailResponse);
  assert.equal(detail.administrativeState, 'enabled');
  assert.equal(detail.scheduling.whyNotServing === null || typeof detail.scheduling.whyNotServing === 'string', true);
  assert.ok(detail.related.requests.link.path.endsWith('/requests'));
  assert.equal(JSON.stringify(detail).includes(accountId(900)), false);
  // full OAuth journey over HTTP: start -> operator detail pending -> launch -> callback -> consumed + final account
  let response = await mutate(base, '/oauth/authorizations', { revision: 'revision-0', value: { returnPath: '/accounts' }, key: 'm10-t06-http-oauth-start-01' });
  assert.equal(response.status, 201); const started = await json(response);
  const oauthDetail = await json(await fetch(`${base}/operator/oauth/authorizations/${started.workflowId}`));
  assert.equal(oauthDetail.status, 'pending'); assert.equal(oauthDetail.method, 'authorization-code-pkce');
  assert.equal(JSON.stringify(oauthDetail).includes('state='), false);
  response = await fetch(`${base}/oauth/authorizations/${started.workflowId}/launch`, { redirect: 'manual' });
  assert.equal(response.status, 303);
  const state = new URL(response.headers.get('location')).searchParams.get('state');
  response = await mutate(base, '/oauth/callback', { revision: 'revision-0', value: { state, code: 'http-code' }, key: 'm10-t06-http-oauth-callback1' });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  const completed = await json(response); assert.match(completed.account.id, /^acct-/);
  const consumed = await json(await fetch(`${base}/operator/oauth/authorizations/${started.workflowId}`));
  assert.equal(consumed.status, 'consumed'); assert.equal(consumed.finalAccount, completed.account.id);
  assert.deepEqual(consumed.actions.map(action => action.action).sort(), ['reauthorize', 'refresh']);
  // replay is rejected and stays out of the operator detail
  response = await mutate(base, '/oauth/callback', { revision: 'revision-0', value: { state, code: 'http-code' }, key: 'm10-t06-http-oauth-replay-1' });
  assert.equal(response.status, 409);
  // typed negatives (generated-client misuse classes): malformed handle, unknown handle, unknown workflow, unexpected query
  assert.equal((await fetch(`${base}/operator/accounts/not-a-handle`)).status, 400);
  const missing = await json(await fetch(`${base}/operator/accounts/acct-0000000000000000`));
  assert.equal(missing.code, 'account-not-found'); assert.equal((await fetch(`${base}/operator/accounts/acct-0000000000000000`)).status, 404);
  assert.equal((await fetch(`${base}/operator/oauth/authorizations/oauth-bad`)).status, 400);
  assert.equal((await fetch(`${base}/operator/oauth/authorizations/oauth-000000000000000000000000`)).status, 404);
  const unexpected = await json(await fetch(`${base}/operator/accounts?bogus=1`));
  assert.equal(unexpected.code, 'invalid-request');
});

test('HTTP operator reads stay consistent under concurrent revision-safe mutations', async t => {
  const { application, base } = await httpFixture(t);
  application.management.accountService.register({
    id: accountId(901), upstreamIdentityHash: 'f'.repeat(64), label: 'Concurrent account',
    idempotencyKey: 'm10-t06-http-register-2', actorType: 'verifier', reasonCode: 'verifier.register',
  });
  const handle = (await json(await fetch(`${base}/operator/accounts`))).items[0].id;
  const [first, second] = await Promise.all([
    mutate(base, `/accounts/${handle}`, { method: 'PATCH', value: { priority: 5 }, key: 'm10-t06-concurrent-a' }),
    mutate(base, `/accounts/${handle}`, { method: 'PATCH', value: { priority: 9 }, key: 'm10-t06-concurrent-b' }),
  ]);
  const statuses = [first.status, second.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  const conflict = await json(first.status === 409 ? first : second);
  assert.equal(conflict.code, 'compare-and-set-conflict');
  const detail = await json(await fetch(`${base}/operator/accounts/${handle}`));
  assert.equal([5, 9].includes(detail.priority), true);
  assert.equal(detail.revision, 'revision-2');
});

test('HTTP related links filter the current opaque account and reconcile every paginated source', async t => {
  const { application, base } = await httpFixture(t);
  const accounts = [920, 921];
  for (const index of accounts) application.management.accountService.register({
    id: accountId(index), upstreamIdentityHash: crypto.createHash('sha256').update(`related-${index}`).digest('hex'), label: `Related ${index}`,
    idempotencyKey: `m10-t06-related-register-${index}`, actorType: 'verifier', reasonCode: 'verifier.register',
  });
  const expected = new Map(); const ledger = new AccountingLedger({ store: application.store, now: () => new Date(at) });
  for (const [accountOffset, index] of accounts.entries()) {
    const requests = []; const sessions = [];
    for (let item = 1; item <= 5; item += 1) {
      const offset = accountOffset * 100 + item;
      const conversationId = uuid(3000 + offset); const turnId = uuid(5000 + offset); const requestId = uuid(6000 + offset); const attemptId = uuid(7000 + offset);
      application.store.createConversation({ id: conversationId, clientId: uuid(4000 + offset), at });
      application.store.bindConversation({ conversationId, accountId: accountId(index), at });
      application.store.createTurn({ id: turnId, conversationId, operation: 'new', at });
      application.store.createRequest({ id: requestId, turnId, routeClass: 'model', at });
      application.store.createAttempt({ id: attemptId, requestId, accountId: accountId(index), ordinal: 1, at });
      ledger.ingestUsage({ sourceObservationId: `related-usage-${index}-${item}`, attemptId, tokens: { input: item }, source: 'related-fixture' });
      requests.push(requestId); sessions.push(conversationId);
    }
    if (index === 920) for (let item = 6; item <= 25; item += 1) {
      const conversationId = uuid(3000 + item);
      application.store.createConversation({ id: conversationId, clientId: uuid(4000 + item), at });
      application.store.bindConversation({ conversationId, accountId: accountId(index), at });
      sessions.push(conversationId);
    }
    for (let revision = 1; revision <= 3; revision += 1) application.management.accountService.control({
      accountId: accountId(index), operation: 'set-label', value: `Related ${index}.${revision}`,
      expectedVersion: revision, idempotencyKey: `m10-t06-related-label-${index}-${revision}`,
      actorType: 'verifier', reasonCode: 'verifier.related-label',
    });
    expected.set(index, { requests: new Set(requests), sessions: new Set(sessions) });
  }
  const handle = application.management.accountService.pseudonym(accountId(920));
  const detailResponse = await fetch(`${base}/operator/accounts/${handle}`); const detail = await json(detailResponse);
  assert.equal(detailResponse.status, 200, JSON.stringify(detail));
  assert.equal(detail.bindings.preview.length, 20); assert.equal(detail.bindings.total, 25); assert.equal(detail.bindings.truncated, true);
  for (const name of ['requests', 'sessions', 'usage', 'audit']) assert.equal(detail.related[name].link.query.account, handle);
  const requests = await followRelated(base, detail.related.requests);
  const sessions = await followRelated(base, detail.related.sessions);
  const usage = await followRelated(base, detail.related.usage);
  const audit = await followRelated(base, detail.related.audit);
  assert.ok(requests.pages > 1 && sessions.pages > 1 && usage.pages > 1 && audit.pages > 1);
  assert.equal(requests.items.length, detail.related.requests.count);
  assert.equal(sessions.items.length, detail.related.sessions.count);
  assert.equal(usage.items.length, detail.related.usage.count);
  assert.equal(audit.items.length, detail.related.audit.count);
  assert.deepEqual(new Set(requests.items.map(item => item.id)), expected.get(920).requests);
  assert.deepEqual(new Set(sessions.items.map(item => item.id)), expected.get(920).sessions);
  assert.equal(usage.items.every(item => item.account === handle), true);
  assert.equal(audit.items.every(item => item.targetPseudonym === handle), true);
  assert.equal(requests.items.some(item => expected.get(921).requests.has(item.id)), false);
  assert.equal(sessions.items.some(item => expected.get(921).sessions.has(item.id)), false);
});

test('generated management client encodes operator routes and rejects missing paths and typed problems', async t => {
  const moduleUrl = `${pathToFileURL(path.resolve('web/src/generated/management-client.ts')).href}?m10t06=${Date.now()}`;
  const { GeneratedManagementClient, ManagementApiError } = await import(moduleUrl);
  const originalLocation = globalThis.location;
  globalThis.location = new URL('http://127.0.0.1:4790');
  t.after(() => { if (originalLocation === undefined) delete globalThis.location; else globalThis.location = originalLocation; });
  const seen = [];
  const client = new GeneratedManagementClient('/api/management/v1', async url => {
    seen.push(String(url));
    if (String(url).includes('acct-0000000000000000')) return new Response(JSON.stringify({ type: 'https://grok-pool.local/problems/account-not-found', title: 'account does not exist', status: 404, code: 'account-not-found', correlationId: 'corr-generated-negative', retryable: false }), { status: 404, headers: { 'content-type': 'application/problem+json' } });
    return new Response(JSON.stringify({ contractVersion: 'grok-pool-account-management/v1', snapshotId: 'generated-client', items: [], nextCursor: null, total: 0, observedAt: at }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  await assert.rejects(client.request('getOperatorAccount'), error => error instanceof TypeError && /missing management path/.test(error.message));
  await assert.rejects(client.request('getOperatorAccount', { path: { accountId: 'acct-0000000000000000' } }), error => error instanceof ManagementApiError && error.problem.code === 'account-not-found');
  const page = await client.request('listOperatorAccounts', { query: { limit: 10, search: 'Operator 1' } });
  assert.equal(page.total, 0);
  assert.equal(new URL(seen.at(-1)).searchParams.get('search'), 'Operator 1');
});

test('assembled operator responses remain privacy-safe and bounded at 100 accounts with measured size and latency', async t => {
  const { application, base } = await httpFixture(t);
  for (let index = 2000; index < 2100; index += 1) application.management.accountService.register({
    id: accountId(index), upstreamIdentityHash: crypto.createHash('sha256').update(`credential-canary-${index}`).digest('hex'), label: `Bounded account ${index}`,
    idempotencyKey: `m10-t06-bounded-register-${index}`, actorType: 'verifier', reasonCode: 'verifier.register',
  });
  const latencies = [];
  let listBody = '';
  for (let run = 0; run < 20; run += 1) {
    const started = performance.now();
    const response = await fetch(`${base}/operator/accounts?limit=100`);
    listBody = await response.text();
    assert.equal(response.status, 200);
    latencies.push(performance.now() - started);
  }
  const page = JSON.parse(listBody);
  const detailResponse = await fetch(`${base}/operator/accounts/${page.items[0].id}`);
  const detailBody = await detailResponse.text();
  assert.equal(detailResponse.status, 200);
  const listBytes = Buffer.byteLength(listBody); const detailBytes = Buffer.byteLength(detailBody);
  const p95Ms = [...latencies].sort((a, b) => a - b)[Math.ceil(latencies.length * 0.95) - 1];
  assert.equal(page.items.length, 100);
  assert.ok(listBytes < 256 * 1024, `list payload ${listBytes} exceeds 256 KiB`);
  assert.ok(detailBytes < 64 * 1024, `detail payload ${detailBytes} exceeds 64 KiB`);
  assert.ok(p95Ms < 2_000, `operator list p95 ${p95Ms}ms exceeds execution bound`);
  const publicPayload = `${listBody}\n${detailBody}`;
  assert.equal(publicPayload.includes(accountId(2000)), false);
  assert.equal(publicPayload.includes(crypto.createHash('sha256').update('credential-canary-2000').digest('hex')), false);
  assert.equal(/access-|refresh-|code_challenge|[?&]state=/.test(publicPayload), false);
  t.diagnostic(`M10-T06 bounded report: listBytes=${listBytes} detailBytes=${detailBytes} listP95Ms=${p95Ms.toFixed(3)} samples=20 accounts=100`);
});
