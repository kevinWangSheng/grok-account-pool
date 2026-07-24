import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { AccountingLedger } from '../src/accounting/ledger.mjs';
import { AccountingQueryService } from '../src/accounting/query-service.mjs';
import { AccountManagementService } from '../src/accounts/management-service.mjs';
import { OAuthLifecycleService } from '../src/accounts/oauth-lifecycle.mjs';
import { AccountService } from '../src/accounts/service.mjs';
import { createT02Handlers, t02OperationIds } from '../src/management/domains/t02.mjs';
import { SchedulerQueryService } from '../src/scheduling/query-service.mjs';
import { CredentialVault } from '../src/security/credential-vault.mjs';
import { InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const accountKey = 'm10-t02-account-pseudonym-key';
const handleKey = 'm10-t02-management-handle-key';
const at = '2026-07-18T10:00:00.000Z';
const accountId = index => `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-t02-'));
  const clock = { value: Date.parse(at) };
  const store = await Phase2Store.open({ dataDir: path.join(root, 'data'), now: () => new Date(clock.value) });
  const keyProvider = new InMemoryMasterKeyProvider();
  const vault = await CredentialVault.open({ store, keyProvider, now: () => new Date(clock.value) });
  const provider = {
    refreshCalls: 0,
    async exchangeCode({ code }) { return { accessToken: `access-${code}`, refreshToken: `refresh-${code}`, expiresAt: new Date(clock.value + 3_600_000).toISOString(), idToken: `identity-${code}` }; },
    async refresh() { this.refreshCalls += 1; return { accessToken: `access-r${this.refreshCalls}`, refreshToken: `refresh-r${this.refreshCalls}`, expiresAt: new Date(clock.value + 3_600_000).toISOString() }; },
  };
  const oauthService = new OAuthLifecycleService({
    store, vault, keyProvider, provider, clientId: 'm10-t02-client', authorizationEndpoint: 'https://accounts.example.test/authorize',
    redirectUri: 'http://127.0.0.1:4790/api/management/v1/oauth/callback', scopes: ['openid'], now: () => new Date(clock.value),
    identityVerifier: async () => ({ issuer: 'https://issuer.example.test', subject: 'stable-subject', profileSource: 'verified-id-token', planClass: 'pro', planSource: 'profile-endpoint', capabilities: ['chat', 'tools'], capabilitiesSource: 'profile-endpoint', quality: 'authoritative', freshUntil: new Date(clock.value + 300_000).toISOString() }),
  });
  const accounts = new AccountService({ store, pseudonymKey: accountKey, now: () => new Date(clock.value) });
  const accounting = new AccountingQueryService({ store });
  const scheduling = new SchedulerQueryService({ store, perAccountLimit: 4 });
  const management = new AccountManagementService({ accountService: accounts, oauthService, schedulerQuery: scheduling, accountingQuery: accounting, handleKey, now: () => new Date(clock.value) });
  t.after(async () => { vault.close(); await store.close(); await fs.rm(root, { recursive: true, force: true }); });
  return { root, clock, store, vault, provider, oauthService, accounts, accounting, scheduling, management };
}

function register(service, index, overrides = {}) {
  return service.register({ id: accountId(index), upstreamIdentityHash: crypto.createHash('sha256').update(`identity-${index}`).digest('hex'), label: `Synthetic ${index}`, authorizationState: index % 2 ? 'unknown' : 'authorized', idempotencyKey: `register-m10-t02-${index}`, ...overrides });
}

test('management-safe account facade covers 0/1/2/10/100 snapshots with opaque stable handles and cursors', async t => {
  const fx = await fixture(t);
  assert.equal(fx.management.list().total, 0);
  for (let index = 1; index <= 100; index += 1) {
    register(fx.accounts, index);
    if ([1, 2, 10, 100].includes(index)) assert.equal(fx.management.list({ limit: 1000 }).total, index);
  }
  const first = fx.management.list({ limit: 10, sort: 'priority' });
  const second = fx.management.list({ limit: 10, sort: 'priority', cursor: first.nextCursor });
  assert.equal(first.items.length, 10); assert.equal(second.items.length, 10);
  assert.equal(new Set([...first.items, ...second.items].map(item => item.id)).size, 20);
  assert.match(first.items[0].id, /^acct-[0-9a-f]{16}$/);
  assert.equal(fx.management.get(first.items[0].id).id, first.items[0].id);
  const serialized = JSON.stringify({ first, second });
  assert.equal(serialized.includes('00000000-0000-4000-8000-'), false);
  assert.equal(serialized.includes('upstream_identity_hash'), false);
  assert.equal(serialized.includes(crypto.createHash('sha256').update('identity-1').digest('hex')), false);
  assert.throws(() => fx.management.list({ cursor: `${first.nextCursor}x`, sort: 'priority' }), error => error.code === 'account-cursor-invalid');
});

test('quota, capacity, source quality and scheduler reasons remain owner-derived and unknown stays explicit', async t => {
  const fx = await fixture(t); register(fx.accounts, 1, { authorizationState: 'authorized' }); register(fx.accounts, 2, { authorizationState: 'authorized' });
  fx.store.updateAccount(accountId(1), 1, { healthState: 'healthy' }, at); fx.store.updateAccount(accountId(2), 1, { healthState: 'healthy' }, at);
  const ledger = new AccountingLedger({ store: fx.store, now: () => new Date(fx.clock.value) });
  ledger.ingestQuota({ sourceObservationId: 'quota-account-1', accountId: accountId(1), metric: 'requests.remaining', value: 0, unit: 'requests', source: 'provider-header', quality: 'authoritative', freshness: 'fresh' });
  const exhausted = fx.management.get(fx.management.accountHandle(accountId(1)));
  const unknown = fx.management.get(fx.management.accountHandle(accountId(2)));
  assert.deepEqual({ class: exhausted.capacity.capacityClass, quality: exhausted.capacity.quality, eligible: exhausted.scheduling.eligible }, { class: 'quota-exhausted', quality: 'authoritative', eligible: false });
  assert.ok(exhausted.scheduling.reasons.includes('capacity-quota-exhausted'));
  assert.deepEqual({ class: unknown.capacity.capacityClass, quality: unknown.capacity.quality, value: unknown.quota.length }, { class: 'unknown', quality: 'unknown', value: 0 });
  const dashboard = fx.management.dashboard(); assert.equal(dashboard.accounts.total, 2); assert.equal(dashboard.pool.eligible, 1);
});

test('controls delegate CAS idempotency and audit to M03 and removal invokes the owning credential cleanup', async t => {
  const fx = await fixture(t); register(fx.accounts, 1, { authorizationState: 'authorized' }); const handle = fx.management.accountHandle(accountId(1));
  const first = fx.management.control(handle, { operation: 'drain', expectedVersion: 1, idempotencyKey: 'm10-t02-drain-0001', reasonCode: 'management.account.drain' });
  const replay = fx.management.control(handle, { operation: 'drain', expectedVersion: 1, idempotencyKey: 'm10-t02-drain-0001', reasonCode: 'management.account.drain' });
  assert.equal(first.replayed, false); assert.equal(replay.replayed, true); assert.equal(replay.account.state, 'draining');
  assert.throws(() => fx.management.control(handle, { operation: 'disable', expectedVersion: 1, idempotencyKey: 'm10-t02-disable-stale', reasonCode: 'management.account.disable' }), error => error.code === 'compare-and-set-conflict');
  fx.management.control(handle, { operation: 'disable', expectedVersion: 2, idempotencyKey: 'm10-t02-disable-0002', reasonCode: 'management.account.disable' });
  await fx.vault.put({ accountId: accountId(1), expectedGeneration: 0, credentials: { accessToken: 'secret-access', refreshToken: 'secret-refresh' } });
  fx.store.upsertAuthorizationMetadata({ accountId: accountId(1), profileSource: 'fixture', planClass: 'pro', planSource: 'fixture', capabilities: [], capabilitiesSource: 'fixture', quality: 'authoritative', freshnessState: 'fresh', observedAt: at, at });
  const removed = fx.management.remove(handle, { expectedVersion: 3, idempotencyKey: 'm10-t02-remove-0003' });
  assert.equal(removed.account.state, 'removed'); assert.equal(removed.result.vaultCleanupEffect, 'delete-required-by-m03-t02-m09-t02');
  assert.equal(fx.vault.metadata(accountId(1)), null); assert.equal(fx.store.getAuthorizationMetadata(accountId(1)), null);
  assert.equal(fx.store.listAudit({ targetType: 'account', targetPseudonym: handle, limit: 100 }).length, 4);
  assert.equal(JSON.stringify(removed).includes('secret-'), false);
});

test('OAuth management workflows expose only opaque handles, support status/cancel/callback/reauthorize/refresh, and coalesce replay', async t => {
  const fx = await fixture(t);
  const started = await fx.management.startAuthorization({ idempotencyKey: 'm10-t02-oauth-start-1' });
  const replay = await fx.management.startAuthorization({ idempotencyKey: 'm10-t02-oauth-start-1' });
  assert.equal(replay.replayed, true); assert.equal(replay.workflowId, started.workflowId);
  assert.match(started.workflowId, /^oauth-[0-9a-f]{24}$/); assert.match(started.launchUrl, /\/oauth\/authorizations\/oauth-/);
  const safe = JSON.stringify(started); assert.equal(safe.includes('state='), false); assert.equal(safe.includes('code_challenge'), false); assert.equal(safe.includes('transactionId'), false);
  const launch = fx.management.consumeLaunch(started.workflowId); const authorization = new URL(launch.location);
  assert.ok(authorization.searchParams.get('state')); assert.ok(authorization.searchParams.get('code_challenge'));
  assert.equal(fx.management.authorizationStatus(started.workflowId).status, 'pending');
  const completed = await fx.management.callback({ state: authorization.searchParams.get('state'), code: 'first' });
  assert.match(completed.account.id, /^acct-/); assert.equal(completed.account.authorization, 'authorized'); assert.equal(JSON.stringify(completed).includes('access-first'), false);
  const reauthorization = await fx.management.reauthorizeAccount(completed.account.id, { idempotencyKey: 'm10-t02-reauthorize-1' });
  const redirect = new URL(fx.management.consumeLaunch(reauthorization.workflowId).location);
  const reauthorized = await fx.management.callback({ state: redirect.searchParams.get('state'), code: 'second' });
  assert.equal(reauthorized.account.id, completed.account.id); assert.equal(reauthorized.deduplicated, true);
  const refreshed = await fx.management.refreshAccount(completed.account.id); assert.equal(refreshed.account.authorization, 'authorized'); assert.equal(fx.provider.refreshCalls, 1);
  const cancellable = await fx.management.startAuthorization({ idempotencyKey: 'm10-t02-oauth-cancel-1' });
  assert.equal(fx.management.cancelAuthorization(cancellable.workflowId).status, 'cancelled');
  assert.equal(fx.management.authorizationStatus(cancellable.workflowId).status, 'cancelled');
});

test('a lapsed pending authorization reads as expired AND persists the transition (write-through, no sweep dependence)', async t => {
  const fx = await fixture(t);
  const started = await fx.management.startAuthorization({ idempotencyKey: 'm10-t02-oauth-expire-1' });
  fx.clock.value = Date.parse(started.expiresAt) + 1;
  assert.equal(fx.management.authorizationStatus(started.workflowId).status, 'expired');
  // The read must have hardened the row on disk — not merely derived the status.
  assert.equal(fx.store.rawForVerification("SELECT status FROM oauth_transactions")[0].status, 'expired');
  // Idempotent on the next poll.
  assert.equal(fx.management.authorizationStatus(started.workflowId).status, 'expired');
});

function auditTrail(fx, handle) {
  return fx.store.listAudit({ targetType: 'account', targetPseudonym: handle, limit: 100 })
    .map(row => ({ action: row.action, reasonCode: (() => { try { return JSON.parse(row.payload_json).reasonCode ?? null; } catch { return null; } })() }));
}

test('L0 one-click remove: already-disabled account removes with no pre-disable sub-step', async t => {
  const fx = await fixture(t); register(fx.accounts, 1, { authorizationState: 'authorized' }); const handle = fx.management.accountHandle(accountId(1));
  fx.management.control(handle, { operation: 'disable', expectedVersion: 1, idempotencyKey: 'l0-disabled-pre', reasonCode: 'management.account.disable' });
  const removed = fx.management.remove(handle, { expectedVersion: 2, idempotencyKey: 'l0-disabled-remove' });
  assert.equal(removed.replayed, false); assert.equal(removed.account.state, 'removed');
  const trail = auditTrail(fx, handle);
  assert.deepEqual([...trail.map(entry => entry.action)].sort(), ['account.disable', 'account.register', 'account.remove']);
  assert.equal(trail.some(entry => entry.reasonCode === 'management.account.remove-pre-disable'), false);
  assert.equal(trail.some(entry => entry.action === 'account.sessions-unbound'), false);
  // Idempotent replay returns the same terminal result without a second audit.
  const replay = fx.management.remove(handle, { expectedVersion: 2, idempotencyKey: 'l0-disabled-remove' });
  assert.equal(replay.replayed, true); assert.equal(replay.account.state, 'removed');
  assert.equal(auditTrail(fx, handle).length, trail.length);
});

test('L0 one-click remove: enabled account is disabled in-band then removed, audit carries the pre-disable step', async t => {
  const fx = await fixture(t); register(fx.accounts, 1, { authorizationState: 'authorized' }); const handle = fx.management.accountHandle(accountId(1));
  assert.equal(fx.management.get(handle).state, 'enabled');
  const removed = fx.management.remove(handle, { expectedVersion: 1, idempotencyKey: 'l0-enabled-remove' });
  assert.equal(removed.replayed, false); assert.equal(removed.account.state, 'removed');
  const trail = auditTrail(fx, handle);
  assert.deepEqual([...trail.map(entry => entry.action)].sort(), ['account.disable', 'account.register', 'account.remove']);
  const preDisable = trail.find(entry => entry.action === 'account.disable');
  assert.equal(preDisable.reasonCode, 'management.account.remove-pre-disable');
  // Stale precondition against the original enabled revision now conflicts (409 preserved).
  register(fx.accounts, 2, { authorizationState: 'authorized' }); const other = fx.management.accountHandle(accountId(2));
  assert.throws(() => fx.management.remove(other, { expectedVersion: 99, idempotencyKey: 'l0-enabled-stale' }), error => error.code === 'compare-and-set-conflict');
});

test('L0 one-click remove: enabled account with bound sessions force-unbinds before removal', async t => {
  const fx = await fixture(t); register(fx.accounts, 1, { authorizationState: 'authorized' }); const handle = fx.management.accountHandle(accountId(1));
  const conversationId = accountId(500); fx.store.createConversation({ id: conversationId, clientId: accountId(501), at });
  fx.store.bindConversation({ conversationId, accountId: accountId(1), at });
  assert.equal(fx.store.countUnreleasedBindings(accountId(1)), 1);
  const removed = fx.management.remove(handle, { expectedVersion: 1, idempotencyKey: 'l0-bound-remove' });
  assert.equal(removed.account.state, 'removed');
  assert.equal(fx.store.countUnreleasedBindings(accountId(1)), 0);
  const trail = auditTrail(fx, handle);
  assert.deepEqual([...trail.map(entry => entry.action)].sort(), ['account.disable', 'account.register', 'account.remove', 'account.sessions-unbound']);
  assert.equal(trail.find(entry => entry.action === 'account.sessions-unbound').reasonCode, 'management.account.remove-force-unbind');
});

test('a live scheduler cooldown surfaces as account health cooldown for the amber self-healing status', async t => {
  const fx = await fixture(t); register(fx.accounts, 1, { authorizationState: 'authorized' }); const handle = fx.management.accountHandle(accountId(1));
  assert.notEqual(fx.management.get(handle).health, 'cooldown');
  fx.store.setSchedulerHealth({ accountId: accountId(1), state: 'cooldown', consecutiveFailures: 1, cooldownUntil: new Date(fx.clock.value + 1000).toISOString() });
  assert.equal(fx.management.get(handle).health, 'cooldown');
  assert.equal(fx.management.get(handle).scheduling.schedulerHealth.state, 'cooldown');
});

test('T02 handlers export current and missing canonical operationIds and preserve owner DTOs', async t => {
  const fx = await fixture(t); register(fx.accounts, 1); const handle = fx.management.accountHandle(accountId(1));
  const handlers = createT02Handlers({ accountManagement: fx.management, runtime: { async checkHealth() { return { live: true, ready: true, degraded: false }; } } });
  assert.deepEqual(Object.keys(handlers).sort(), [...t02OperationIds].sort());
  const listed = await handlers.listAccounts({ url: new URL('http://local/accounts?limit=10'), pathParameters: {} });
  assert.equal(listed.body.items[0].id, handle); assert.equal(listed.body.items[0].revision, 'revision-1');
  const updated = await handlers.updateAccount({ pathParameters: { accountId: handle }, body: { state: 'draining' }, mutationContext: { precondition: 'revision-1', idempotencyKey: 'm10-t02-handler-drain', actor: 'test' } });
  assert.equal(updated.body.state, 'draining'); assert.equal(updated.body.revision, 'revision-2');
  const dashboard = await handlers.getDashboard();
  assert.equal(dashboard.body.accounts.total, 1);
  assert.equal(dashboard.body.timeframe.key, '7d');
  assert.equal(dashboard.body.contractVersion, 'grok-pool-dashboard-snapshot/v1');
  // No operational/accounting dependency wired: sections degrade into typed unavailable
  // entries instead of fabricated values.
  assert.deepEqual(dashboard.body.unavailable.map(entry => entry.field).sort(), ['quota', 'requests']);
  assert.equal(dashboard.body.requests.total, null);
  assert.equal(dashboard.body.requests.quality.quality, 'unknown');
  await assert.rejects(handlers.getDashboard({ url: new URL('http://local/dashboard?timeframe=2w') }), error => error.code === 'dashboard-timeframe-invalid');
  assert.equal(JSON.stringify({ listed, updated, dashboard }).includes(accountId(1)), false);
});
