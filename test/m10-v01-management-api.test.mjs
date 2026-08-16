import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createEndpointRegistry, loadManagementContract } from '../src/management/contract.mjs';
import { createOperationalEvent, EventIngestor } from '../src/observability/events.mjs';
import { OAuthLifecycleService } from '../src/accounts/oauth-lifecycle.mjs';
import { startPhase2Application } from '../src/runtime/application.mjs';
import { startManagedPhase2Application } from '../src/runtime/managed-application.mjs';
import { InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';

const at = '2026-07-17T22:00:00.000Z';
const ids = Object.freeze({
  account: '70000000-0000-4000-8000-000000000001', client: '70000000-0000-4000-8000-000000000002',
  conversation: '70000000-0000-4000-8000-000000000003', turn: '70000000-0000-4000-8000-000000000004',
  request: '70000000-0000-4000-8000-000000000005', attempt: '70000000-0000-4000-8000-000000000006',
});

const config = dataDir => ({
  dataDir, host: '127.0.0.1', modelPort: 0, managementPort: 0, schemaMinVersion: 6, schemaMaxVersion: 6,
  requestTimeoutMs: 2_000, idleStreamTimeoutMs: 1_000, shutdownGraceMs: 1_000,
  modelConcurrency: 4, managementConcurrency: 4, managementRateLimit: 1000, managementRateWindowMs: 60_000,
  modelBodyBytes: 1024, managementBodyBytes: 4096, headerBytes: 8192,
});

async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-v01-'));
  const upstream = http.createServer((_request, response) => response.writeHead(404).end());
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const application = await startPhase2Application({
    config: config(path.join(root, 'data')), upstreamBaseUrl: `http://127.0.0.1:${upstream.address().port}/v1`,
    keyProvider: new InMemoryMasterKeyProvider(), pseudonymKey: 'm10-v01-pseudonym-key-32-bytes',
    managementProtectionKey: 'm10-v01-protection-key-at-least-32-bytes', now: () => new Date(at), ...options,
  });
  t.after(async () => {
    await application.shutdown(); upstream.closeAllConnections?.(); await new Promise(resolve => upstream.close(resolve));
    await fs.rm(root, { recursive: true, force: true });
  });
  return { application, base: `${application.managementOrigin()}/api/management/v1` };
}

async function body(response) { return response.json(); }

async function mutate(base, route, { method = 'POST', revision = 'revision-1', value = {}, key = crypto.randomUUID() } = {}) {
  const protection = await body(await fetch(`${base}/protection`));
  return fetch(`${base}${route}`, { method, headers: {
    origin: new URL(base).origin, 'content-type': 'application/json', 'x-management-request-token': protection.token,
    'if-match': revision, 'idempotency-key': key, 'x-management-actor': 'm10-v01-verifier',
  }, body: method === 'DELETE' || value === undefined ? undefined : JSON.stringify(value) });
}

function seed(application) {
  application.management.accountService.register({
    id: ids.account, upstreamIdentityHash: '7'.repeat(64), label: 'Verifier account',
    idempotencyKey: 'm10-v01-register-account', actorType: 'verifier', reasonCode: 'verifier.register',
  });
  const store = application.store;
  store.createConversation({ id: ids.conversation, clientId: ids.client, at });
  store.createTurn({ id: ids.turn, conversationId: ids.conversation, operation: 'new', at });
  store.createRequest({ id: ids.request, turnId: ids.turn, routeClass: 'model', at });
  store.createAttempt({ id: ids.attempt, requestId: ids.request, accountId: ids.account, ordinal: 1, at });
  const event = createOperationalEvent({
    eventType: 'runtime.request.completed', sourceObservationId: 'm10-v01-request-completed', sequence: 1,
    observedAt: at, producer: 'M01', requestId: ids.request, attemptId: ids.attempt, turnId: ids.turn,
    conversationId: ids.conversation, accountPseudonym: application.management.accountService.pseudonym(ids.account),
    data: { outcome: 'completed', status: 200, durationMs: 1 },
  });
  new EventIngestor(store, { liveHub: application.management.liveHub }).ingest(event);
}

test('M10-V01 independently binds every canonical operation to an executable handler task', async t => {
  const { application } = await fixture(t); const registry = createEndpointRegistry(loadManagementContract());
  assert.equal(registry.endpoints.length, 50);
  assert.ok(registry.endpoints.every(endpoint => /^M10-T0[1-7]$/.test(endpoint.implementationTask)));
  const foundation = new Set(['getCompatibility', 'getProtection', 'getOpenApi', 'getEndpointRegistry', 'getTransportHealth']);
  const executable = new Set([...foundation, ...Object.keys(application.management.handlers)]);
  assert.deepEqual(registry.endpoints.filter(endpoint => !executable.has(endpoint.operationId)), []);
});

test('M10-V01 exercises assembled dashboard account request session usage and system reads over HTTP', async t => {
  const { application, base } = await fixture(t); seed(application);
  for (const route of ['/compatibility', '/health', '/readiness', '/dashboard', '/cli-connection', '/pool', '/accounts', `/requests/${ids.request}`, `/requests/${ids.request}/timeline`, '/requests', '/sessions', `/sessions/${ids.conversation}`, '/migrations', '/usage', '/usage/analytics', '/quota/history', '/settings', '/backups', '/audit', '/diagnostics']) {
    const response = await fetch(`${base}${route}`); const payload = await body(response);
    assert.equal(response.status, 200, `${route}: ${JSON.stringify(payload)}`);
    assert.equal(JSON.stringify(payload).includes(ids.account), false, `${route} exposed a raw account identifier`);
  }
  const cli = await body(await fetch(`${base}/cli-connection`));
  assert.equal(cli.recommendedEnv.name, 'GROK_CLI_CHAT_PROXY_BASE_URL');
  assert.equal(cli.modelGateway.available, true);
  assert.match(cli.modelGateway.chatCompletionsBaseUrl, /\/v1$/);
  assert.equal(cli.recommendedEnv.line, `GROK_CLI_CHAT_PROXY_BASE_URL=${cli.modelGateway.chatCompletionsBaseUrl}`);
  const accounts = await body(await fetch(`${base}/accounts`)); assert.equal(accounts.items.length, 1);
  const account = await body(await fetch(`${base}/accounts/${accounts.items[0].id}`));
  assert.equal(account.label, 'Verifier account'); assert.match(account.id, /^acct-[0-9a-f]{16}$/);
  const requestExport = await fetch(`${base}/requests/export`); assert.equal(requestExport.status, 200); assert.match(await requestExport.text(), new RegExp(ids.request));
  const diagnostic = await fetch(`${base}/diagnostics/download`); assert.equal(diagnostic.status, 200); assert.equal((await diagnostic.text()).includes(application.store.dataDir ?? '/Users/'), false);
  const auditExport = await fetch(`${base}/audit/export`); assert.equal(auditExport.status, 200);
});

test('M10-V01 exercises assembled protected mutations, backup preflight and truthful blocked restore', async t => {
  const { application, base } = await fixture(t); seed(application);
  const handle = (await body(await fetch(`${base}/accounts`))).items[0].id;
  let response = await mutate(base, `/accounts/${handle}`, { method: 'PATCH', value: { priority: 7 }, key: 'm10-v01-account-update-0001' });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); assert.equal((await body(response)).priority, 7);
  response = await mutate(base, '/settings', { method: 'PATCH', revision: 'revision-0', value: { changes: { 'management.pageSize': 75 } }, key: 'm10-v01-settings-update-0001' });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  response = await mutate(base, '/backups', { value: undefined, key: 'm10-v01-backup-create-0001' });
  assert.equal(response.status, 202, JSON.stringify(await response.clone().json())); const backup = await body(response);
  assert.equal((await fetch(`${base}/backups/${backup.backupId}`)).status, 200);
  response = await mutate(base, '/restores/preflight', { value: { backupId: backup.backupId, effect: 'replace-active-state' }, key: 'm10-v01-restore-preflight-01' });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); const preflight = await body(response);
  response = await mutate(base, '/restores', { value: { confirmation: preflight.confirmation }, key: 'm10-v01-restore-confirm-0001' });
  assert.equal(response.status, 202, JSON.stringify(await response.clone().json())); const blocked = await body(response);
  assert.equal(blocked.status, 'blocked'); assert.equal(blocked.reasonCode, 'runtime-restart-orchestrator-required');
  assert.equal((await fetch(`${base}/restores/${preflight.restoreId}`)).status, 200);
});

test('M10-V01 observes ordered durable SSE replay without privacy canaries', async t => {
  const { application, base } = await fixture(t); seed(application);
  const controller = new AbortController(); const response = await fetch(`${base}/events?cursor=0`, { signal: controller.signal });
  assert.equal(response.status, 200); const reader = response.body.getReader();
  // The stream opens with a comment frame before any event; read past it.
  let frame = ''; while (!frame.includes('data: ')) frame += Buffer.from((await reader.read()).value).toString('utf8');
  controller.abort();
  assert.match(frame, /"type":"runtime\.request\.completed"/); assert.match(frame, /"version":"v1"/);
  assert.equal(/credential|oauth[_-]state|access[_-]token|\/Users\//i.test(frame), false);
});

test('M10-V01 executes the assembled restore handoff only after HTTP confirmation finishes and returns ready', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-v01-restore-'));
  const upstream = http.createServer((_request, response) => response.writeHead(404).end());
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const keyProvider = new InMemoryMasterKeyProvider();
  const supervisor = await startManagedPhase2Application({
    config: config(path.join(root, 'data')), upstreamBaseUrl: `http://127.0.0.1:${upstream.address().port}/v1`, keyProvider,
    pseudonymKey: 'm10-v01-pseudonym-key-32-bytes', managementProtectionKey: 'm10-v01-protection-key-at-least-32-bytes',
  });
  t.after(async () => { await supervisor.shutdown(); upstream.closeAllConnections?.(); await new Promise(resolve => upstream.close(resolve)); await fs.rm(root, { recursive: true, force: true }); await fs.rm(`${path.join(root, 'data')}.backups`, { recursive: true, force: true }); });
  const base = `${supervisor.managementOrigin()}/api/management/v1`;
  const liveController = new AbortController(); t.after(() => liveController.abort());
  void fetch(`${base}/events?cursor=0`, { signal: liveController.signal }).catch(() => {});
  await new Promise(resolve => setTimeout(resolve, 50));
  const backupResponse = await mutate(base, '/backups', { value: {}, key: 'm10-v01-live-backup-0001' });
  assert.equal(backupResponse.status, 202); const backup = await body(backupResponse);
  const preflightResponse = await mutate(base, '/restores/preflight', { value: { backupId: backup.backupId, effect: 'replace-active-state' }, key: 'm10-v01-live-preflight-01' });
  assert.equal(preflightResponse.status, 200); const preflight = await body(preflightResponse);
  const before = supervisor.application;
  const confirmResponse = await mutate(base, '/restores', { value: { confirmation: preflight.confirmation }, key: 'm10-v01-live-confirm-0001' });
  assert.equal(confirmResponse.status, 202); const accepted = await body(confirmResponse); assert.equal(accepted.pending, true);
  const deadline = Date.now() + 5_000; let status;
  do { status = await supervisor.orchestrator.status(); if (status?.phase === 'completed') break; await new Promise(resolve => setTimeout(resolve, 25)); } while (Date.now() < deadline);
  assert.equal(status?.phase, 'completed'); assert.notEqual(supervisor.application, before); assert.equal(supervisor.application.runtime.status().ready, true);
  const restoredStatus = await body(await fetch(`${supervisor.managementOrigin()}/api/management/v1/restores/${preflight.restoreId}`));
  assert.equal(restoredStatus.status, 'succeeded'); assert.equal(restoredStatus.phase, 'completed');
});

test('M10-V01 completes and rejects replay across a disposable real OAuth lifecycle over HTTP', async t => {
  const oauthServiceFactory = ({ store, vault, keyProvider, now }) => new OAuthLifecycleService({
    store, vault, keyProvider, now, clientId: 'm10-v01-client', authorizationEndpoint: 'https://identity.invalid/authorize',
    redirectUri: 'http://127.0.0.1/oauth/callback', scopes: ['openid'],
    provider: {
      exchangeCode: async ({ code }) => ({ accessToken: `access-${code}`, refreshToken: `refresh-${code}`, expiresAt: '2026-07-18T22:00:00.000Z', tokenType: 'bearer', idToken: 'fixture' }),
      refresh: async () => ({ accessToken: 'access-refreshed', refreshToken: 'refresh-refreshed', expiresAt: '2026-07-18T22:00:00.000Z', tokenType: 'bearer' }),
    },
    identityVerifier: async () => ({ issuer: 'https://identity.invalid', subject: 'm10-v01-subject', profileSource: 'verified-id-token', planClass: 'test', planSource: 'fixture', capabilities: ['chat'], capabilitiesSource: 'fixture', quality: 'authoritative' }),
  });
  const { base } = await fixture(t, { oauthServiceFactory });
  let response = await mutate(base, '/oauth/authorizations', { revision: 'revision-0', value: { returnPath: '/accounts' }, key: 'm10-v01-oauth-start-0001' });
  assert.equal(response.status, 201); const started = await body(response); assert.match(started.workflowId, /^oauth-[0-9a-f]{24}$/);
  response = await fetch(`${base}/oauth/authorizations/${started.workflowId}/launch`, { redirect: 'manual' });
  assert.equal(response.status, 303); const external = new URL(response.headers.get('location')); const state = external.searchParams.get('state'); assert.ok(state);
  response = await mutate(base, '/oauth/callback', { revision: 'revision-0', value: { state, code: 'one-time-code' }, key: 'm10-v01-oauth-callback-01' });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); const completed = await body(response); assert.match(completed.account.id, /^acct-[0-9a-f]{16}$/);
  response = await mutate(base, '/oauth/callback', { revision: 'revision-0', value: { state, code: 'one-time-code' }, key: 'm10-v01-oauth-replay-0001' });
  assert.equal(response.status, 409); const replay = await body(response); assert.equal(replay.code, 'oauth-state-replayed'); assert.equal(JSON.stringify(replay).includes(state), false);
  response = await mutate(base, `/accounts/${completed.account.id}/refresh`, { value: {}, key: 'm10-v01-oauth-refresh-0001' });
  assert.equal(response.status, 200); assert.equal(JSON.stringify(await body(response)).includes('access-refreshed'), false);
});
