import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { AccountingLedger } from '../src/accounting/ledger.mjs';
import { EventIngestor, AccountPseudonymizer } from '../src/observability/events.mjs';
import { RuntimeLifecycle } from '../src/runtime/lifecycle.mjs';
import { startPhase2Application } from '../src/runtime/application.mjs';
import { AssembledRequestGateway } from '../src/runtime/gateway.mjs';
import { SchedulerPolicy } from '../src/scheduling/policy.mjs';
import { SchedulerService } from '../src/scheduling/service.mjs';
import { CredentialVault } from '../src/security/credential-vault.mjs';
import { InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';
import { SessionService } from '../src/sessions/service.mjs';
import { currentSchemaVersion } from '../src/storage/schema.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const config = dataDir => ({
  dataDir, host: '127.0.0.1', modelPort: 0, managementPort: 0,
  schemaMinVersion: 6, schemaMaxVersion: 6,
  requestTimeoutMs: 1000, idleStreamTimeoutMs: 500, shutdownGraceMs: 1000,
  modelConcurrency: 8, managementConcurrency: 2,
  modelBodyBytes: 1024, managementBodyBytes: 1024, headerBytes: 8192,
});

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

async function close(server) {
  server.closeAllConnections?.();
  await new Promise(resolve => server.close(resolve));
}

async function freePort() {
  const server = http.createServer(); await listen(server); const port = server.address().port; await close(server); return port;
}

function wrapperHeaders({ clientId, conversationId, turnId = crypto.randomUUID(), operation = 'new', parentConversationId = null }) {
  return {
    'content-type': 'application/json',
    'x-grok-pool-client-id': clientId,
    'x-grok-pool-conversation-id': conversationId,
    'x-grok-pool-turn-id': turnId,
    'x-grok-pool-conversation-operation': operation,
    'x-grok-pool-client-version': '0.2.93',
    ...(parentConversationId ? { 'x-grok-pool-parent-conversation-id': parentConversationId } : {}),
  };
}

async function fixture(t, { upstreamHandler, accountCount = 1, overrides = {}, schedulerConfig = {}, credentialExpiresAt = '2099-01-01T00:00:00.000Z', credentialRefresher = null } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-gateway-'));
  const dataDir = path.join(root, 'data');
  const bootstrap = await Phase2Store.open({ dataDir });
  await bootstrap.close();
  const runtime = new RuntimeLifecycle({ ...config(dataDir), ...overrides });
  await runtime.start();
  const store = await Phase2Store.open({ dataDir, lease: runtime.lease, acquireLease: false });
  const keyProvider = new InMemoryMasterKeyProvider();
  const vault = await CredentialVault.open({ store, keyProvider });
  const accounts = [];
  for (let index = 0; index < accountCount; index += 1) {
    const account = store.createAccount({
      upstreamIdentityHash: crypto.createHash('sha256').update(`gateway-account-${index}`).digest('hex'),
      authorizationState: 'authorized', healthState: 'healthy', priority: 0, weight: index + 1,
    });
    await vault.put({ accountId: account.id, expectedGeneration: 0, credentials: { accessToken: `synthetic-access-${index}`, expiresAt: credentialExpiresAt } });
    accounts.push(account);
  }
  const sessions = new SessionService({ store });
  const scheduler = new SchedulerService({ store, policy: new SchedulerPolicy({ seed: 'assembled-gateway' }), perAccountLimit: 2, globalLimit: 4, maxQueued: 8, queueTimeoutMs: 500, pollIntervalMs: 1, ...schedulerConfig });
  const upstream = http.createServer(upstreamHandler ?? ((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'x-upstream-safe': 'yes' });
    response.end('data: {"type":"response.output_text.delta","delta":"wire-only"}\n\ndata: {"type":"response.completed"}\n\n');
  }));
  const upstreamUrl = await listen(upstream);
  const gateway = new AssembledRequestGateway({
    runtime, store, sessionService: sessions, schedulerService: scheduler, credentialVault: vault,
    upstreamBaseUrl: upstreamUrl, config: { ...config(dataDir), ...overrides },
    schedulerInputs: () => accounts.map(account => ({ account: store.getAccount(account.id), capabilities: ['chat', 'tools'], capacity: { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh' }, active: store.schedulerActiveCount(account.id), limit: schedulerConfig.perAccountLimit ?? 2, recoveryEligible: true })),
    eventIngestor: new EventIngestor(store), accountPseudonymizer: new AccountPseudonymizer('gateway-pseudonym-key-32-bytes'), accountingLedger: new AccountingLedger({ store }),
    credentialRefresher: credentialRefresher ? accountId => credentialRefresher({ vault, accountId }) : null,
  });
  const proxy = http.createServer(gateway.handle);
  const proxyUrl = await listen(proxy);
  t.after(async () => {
    await close(proxy); await close(upstream); vault.close(); await store.close(); await runtime.shutdown(); await fs.rm(root, { recursive: true, force: true });
  });
  return { root, store, runtime, accounts, proxyUrl, upstreamUrl, scheduler };
}

test('assembled gateway preserves wire bytes and correlates session scheduler credential attempt and events', async t => {
  let credentialObserved = false;
  const payload = 'data: {"type":"response.output_text.delta","delta":"wire-only"}\n\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":7,"output_tokens":3,"total_tokens":10}}}\n\n';
  const fx = await fixture(t, { upstreamHandler: (request, response) => {
    credentialObserved = request.headers.authorization === 'Bearer synthetic-access-0' && request.headers['x-xai-token-auth'] === 'xai-grok-cli';
    response.writeHead(200, { 'content-type': 'text/event-stream', 'x-upstream-safe': 'yes' }); response.end(payload);
  } });
  const identity = { clientId: crypto.randomUUID(), conversationId: crypto.randomUUID(), turnId: crypto.randomUUID(), operation: 'new' };
  const response = await fetch(`${fx.proxyUrl}/v1/responses?mode=stream`, { method: 'POST', headers: wrapperHeaders(identity), body: '{"stream":true}' });
  assert.equal(response.status, 200); assert.equal(response.headers.get('x-upstream-safe'), 'yes'); assert.equal(await response.text(), payload); assert.equal(credentialObserved, true);
  const history = fx.store.sessionHistory(identity.conversationId);
  assert.equal(history.turns[0].state, 'completed'); assert.equal(history.binding.account_id, fx.accounts[0].id);
  const request = fx.store.rawForVerification('SELECT * FROM requests WHERE turn_id=?', identity.turnId)[0];
  const attempt = fx.store.rawForVerification('SELECT * FROM attempts WHERE request_id=?', request.id)[0];
  assert.equal(request.state, 'completed'); assert.equal(attempt.state, 'completed'); assert.equal(attempt.output_boundary, 'partial-output');
  const usage = fx.store.listUsageObservations({ conversationId: identity.conversationId }); assert.deepEqual(usage.map(row => [row.category, row.token_count]).sort(([a], [b]) => a.localeCompare(b)), [['input', 7], ['output', 3], ['total', 10]]); assert.equal(history.usageLinks.length, 3);
  assert.equal(fx.store.rawForVerification("SELECT count(*) AS count FROM scheduler_admissions WHERE state='released'")[0].count, 1);
  const events = fx.store.rawForVerification('SELECT event_type,payload_json FROM events WHERE request_id=? ORDER BY sequence', request.id);
  assert.deepEqual(events.map(row => row.event_type), ['runtime.request.admitted', 'conversation.lifecycle.changed', 'scheduler.candidates.built', 'scheduler.selection.made', 'scheduler.binding.changed', 'protocol.conversation.signal', 'protocol.compatibility.changed', 'protocol.request.observed', 'protocol.attempt.started', 'protocol.response.headers', 'protocol.stream.completed', 'accounting.usage.observed', 'accounting.usage.observed', 'accounting.usage.observed', 'runtime.request.completed']);
  assert.equal(JSON.stringify(events).includes('wire-only'), false); assert.equal(JSON.stringify(events).includes('synthetic-access'), false);
});

test('new continue resume fork and tool flows preserve affinity and explicit lifecycle', async t => {
  let count = 0;
  const fx = await fixture(t, { accountCount: 2, upstreamHandler: (_request, response) => {
    count += 1; response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end(count === 4 ? 'data: {"type":"function_call"}\n\ndata: {"type":"response.completed"}\n\n' : 'data: {"type":"response.completed"}\n\n');
  } });
  const clientId = crypto.randomUUID(); const conversationId = crypto.randomUUID();
  for (const operation of ['new', 'continue', 'resume']) {
    const response = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: wrapperHeaders({ clientId, conversationId, operation }), body: '{}' });
    assert.equal(response.status, 200); await response.arrayBuffer();
  }
  const forkId = crypto.randomUUID();
  const forkResponse = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: wrapperHeaders({ clientId, conversationId: forkId, operation: 'fork', parentConversationId: conversationId }), body: '{}' });
  assert.equal(forkResponse.status, 200); await forkResponse.arrayBuffer();
  const parent = fx.store.sessionHistory(conversationId); const fork = fx.store.sessionHistory(forkId);
  assert.deepEqual(parent.turns.map(turn => turn.operation), ['new', 'continue', 'resume']); assert.equal(parent.turns.every(turn => turn.state === 'completed'), true);
  assert.equal(new Set(parent.turns.map(() => parent.binding.account_id)).size, 1); assert.equal(fork.conversation.parent_conversation_id, conversationId);
  const forkAttempt = fx.store.rawForVerification('SELECT a.* FROM attempts a JOIN requests r ON r.id=a.request_id JOIN turns t ON t.id=r.turn_id WHERE t.conversation_id=?', forkId)[0];
  assert.equal(forkAttempt.output_boundary, 'side-effect'); assert.equal(forkAttempt.state, 'completed');
});

test('limits and invalid identity fail before upstream without leaking durable active work', async t => {
  let upstreamCalls = 0;
  const fx = await fixture(t, { overrides: { modelBodyBytes: 8, headerBytes: 8192 }, upstreamHandler: (_request, response) => { upstreamCalls += 1; response.end(); } });
  const tooLarge = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: wrapperHeaders({ clientId: crypto.randomUUID(), conversationId: crypto.randomUUID() }), body: '123456789' });
  assert.equal(tooLarge.status, 413); assert.equal((await tooLarge.json()).error.code, 'body-limit-exceeded');
  const invalid = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-grok-conv-id': 'not-a-uuid' }, body: '{}' });
  assert.equal(invalid.status, 400); assert.equal((await invalid.json()).error.code, 'invalid-conversation-identity');
  assert.equal(upstreamCalls, 0);
  // Identity-less model request (the CLI's per-launch warmup): forwarded as an ephemeral
  // passthrough — served, but never persisted as a conversation or turn.
  const warmup = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(warmup.status, 200); await warmup.arrayBuffer();
  assert.equal(upstreamCalls, 1);
  assert.equal(fx.store.rawForVerification('SELECT count(*) AS count FROM turns')[0].count, 0);
  assert.equal(fx.runtime.status().activeRequests, 0);
  assert.equal(fx.store.rawForVerification("SELECT count(*) AS count FROM turns WHERE state IN ('admitted','running')")[0].count, 0);
  assert.equal(fx.store.rawForVerification("SELECT count(*) AS count FROM scheduler_admissions WHERE state IN ('active','queued')")[0].count, 0);
});

test('partial upstream disconnect is not replayed and leaves truthful terminal state', async t => {
  let upstreamCalls = 0;
  const fx = await fixture(t, { upstreamHandler: (_request, response) => {
    upstreamCalls += 1; response.writeHead(200, { 'content-type': 'text/event-stream' }); response.write('data: {"type":"response.output_text.delta","delta":"partial"}\n\n'); setImmediate(() => response.destroy());
  } });
  const identity = { clientId: crypto.randomUUID(), conversationId: crypto.randomUUID(), operation: 'new' };
  const response = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: wrapperHeaders(identity), body: '{}' });
  await assert.rejects(response.text(), /terminated|fetch failed/i);
  const history = fx.store.sessionHistory(identity.conversationId); const attempt = fx.store.rawForVerification('SELECT * FROM attempts')[0];
  assert.equal(upstreamCalls, 1); assert.equal(history.turns[0].state, 'failed'); assert.equal(attempt.state, 'failed'); assert.equal(attempt.output_boundary, 'partial-output');
  assert.equal(fx.store.rawForVerification("SELECT count(*) AS count FROM scheduler_admissions WHERE state='released'")[0].count, 1);
  const events = fx.store.listEvents({ requestId: attempt.request_id }); assert.equal(events.some(event => event.event_type === 'recovery.decision.made'), true); assert.equal(events.some(event => event.event_type === 'runtime.request.completed'), true);
});

test('no eligible account and unsupported client fail closed with typed redacted outcomes', async t => {
  const empty = await fixture(t, { accountCount: 0 });
  const identity = { clientId: crypto.randomUUID(), conversationId: crypto.randomUUID(), operation: 'new' };
  const unavailable = await fetch(`${empty.proxyUrl}/responses`, { method: 'POST', headers: wrapperHeaders(identity), body: '{}' });
  assert.equal(unavailable.status, 503); assert.equal((await unavailable.json()).error.code, 'no-eligible-account');
  assert.equal(empty.store.sessionHistory(identity.conversationId).turns[0].state, 'failed');
  // An unverified client build is served, not refused, so a CLI auto-update cannot take the pool
  // down. With no account available it still fails on availability, never on the version.
  const headers = wrapperHeaders({ clientId: crypto.randomUUID(), conversationId: crypto.randomUUID() }); headers['x-grok-pool-client-version'] = '99.0.0';
  const unverified = await fetch(`${empty.proxyUrl}/responses`, { method: 'POST', headers, body: '{}' });
  assert.equal((await unverified.json()).error.code, 'no-eligible-account');

  // Fail-closed stays available for anyone who wants it.
  process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS = '1';
  try {
    const rejected = await fetch(`${empty.proxyUrl}/responses`, { method: 'POST', headers: { ...wrapperHeaders({ clientId: crypto.randomUUID(), conversationId: crypto.randomUUID() }), 'x-grok-pool-client-version': '99.0.0' }, body: '{}' });
    assert.equal(rejected.status, 400); assert.equal((await rejected.json()).error.code, 'protocol-incompatible');
  } finally { delete process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS; }
});

test('stateless auxiliary GETs pass through with swapped credentials and no turn, binding, or admission', async t => {
  const observed = [];
  const fx = await fixture(t, { upstreamHandler: (request, response) => {
    observed.push({ method: request.method, path: request.url, authorization: request.headers.authorization, tokenAuth: request.headers['x-xai-token-auth'] });
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: true, path: request.url, subscription: { tier: 'grok-pro' } }));
  } });
  const identity = { clientId: crypto.randomUUID(), conversationId: crypto.randomUUID(), turnId: crypto.randomUUID(), operation: 'new' };
  // grok 0.2.103 issues these as pre-flight GETs before any /responses turn exists.
  for (const auxPath of ['/v1/models', '/v1/settings', '/v1/feedback/config', '/v1/user?include=subscription']) {
    const headers = wrapperHeaders(identity); headers['x-grok-pool-client-version'] = '0.2.103';
    const response = await fetch(`${fx.proxyUrl}${auxPath}`, { method: 'GET', headers });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.ok, true);
  }
  // /v1/user?include=subscription returns the selected account's real subscription via swap.
  const userCall = observed.find(entry => entry.path.startsWith('/user'));
  assert.ok(userCall, 'user endpoint reached upstream with /v1 stripped');
  assert.equal(userCall.path, '/user?include=subscription');
  // Credentials were swapped to the selected account on every stateless auxiliary call.
  assert.equal(observed.length, 4);
  assert.equal(observed.every(entry => entry.authorization === 'Bearer synthetic-access-0'), true);
  assert.equal(observed.every(entry => entry.tokenAuth === 'xai-grok-cli'), true);
  // No conversation turn, binding, request, attempt, or scheduler admission was created.
  assert.equal(fx.store.rawForVerification('SELECT count(*) AS count FROM turns')[0].count, 0);
  assert.equal(fx.store.rawForVerification('SELECT count(*) AS count FROM bindings')[0].count, 0);
  assert.equal(fx.store.rawForVerification('SELECT count(*) AS count FROM requests')[0].count, 0);
  assert.equal(fx.store.rawForVerification('SELECT count(*) AS count FROM attempts')[0].count, 0);
  assert.equal(fx.store.rawForVerification('SELECT count(*) AS count FROM scheduler_admissions')[0].count, 0);
});

// Auxiliary traffic is plumbing, not a turn. Requiring an accepted turn made the pool answer 409
// to the client's own session bookkeeping whenever it arrived before, after or outside a turn —
// a failure the pool invented. It is forwarded on a selected credential instead.
test('auxiliary traffic is forwarded without an accepted turn and is never recorded as one', async t => {
  let upstreamCalls = 0;
  const fx = await fixture(t, { upstreamHandler: (_request, response) => { upstreamCalls += 1; response.writeHead(200, { 'content-type': 'application/json' }); response.end('{}'); } });
  const identity = { clientId: crypto.randomUUID(), conversationId: crypto.randomUUID(), turnId: crypto.randomUUID(), operation: 'new' };
  const response = await fetch(`${fx.proxyUrl}/v1/sessions/${crypto.randomUUID()}/signals`, { method: 'POST', headers: wrapperHeaders(identity), body: '{}' });
  assert.equal(response.status, 200); await response.arrayBuffer();
  assert.equal(upstreamCalls, 1);

  // Nothing durable was written for it: no turn, no request row, no attempt, no admission.
  assert.equal(fx.store.rawForVerification('SELECT count(*) c FROM requests')[0].c, 0);
  assert.equal(fx.store.rawForVerification('SELECT count(*) c FROM attempts')[0].c, 0);
  assert.equal(fx.store.rawForVerification('SELECT count(*) c FROM turns')[0].c, 0);
  assert.equal(fx.store.rawForVerification('SELECT count(*) c FROM scheduler_admissions')[0].c, 0);
});

function nativeHeaders({ conversationId = null, turnIdx = null, version = '0.2.106', userId = '0ee86469-c11b-4706-bf8d-bbd845418f6e' } = {}) {
  return {
    'content-type': 'application/json',
    'x-grok-client-version': version,
    'x-grok-client-identifier': 'grok-shell',
    'x-grok-user-id': userId,
    ...(conversationId !== null ? { 'x-grok-conv-id': conversationId, 'x-grok-session-id': conversationId } : {}),
    ...(turnIdx !== null ? { 'x-grok-turn-idx': String(turnIdx) } : {}),
  };
}

test('native CLI identity is accepted without the wrapper and keeps conversation affinity', async t => {
  const fx = await fixture(t, { accountCount: 3 });
  const conversationId = crypto.randomUUID();
  for (const turnIdx of [1, 2, 3]) {
    const response = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId, turnIdx }), body: '{}' });
    assert.equal(response.status, 200); await response.arrayBuffer();
  }
  const history = fx.store.sessionHistory(conversationId);
  assert.equal(history.turns.length, 3);
  assert.deepEqual(history.turns.map(turn => turn.operation), ['new', 'continue', 'continue']);
  assert.equal(history.turns.every(turn => turn.state === 'completed'), true);
  assert.equal(history.binding.state, 'active');
  const requests = fx.store.rawForVerification('SELECT r.* FROM requests r JOIN turns t ON t.id=r.turn_id WHERE t.conversation_id=? ORDER BY r.received_at', conversationId);
  assert.equal(requests.length, 3);
  assert.equal(requests.every(row => row.state === 'completed'), true);
});

test('a session poll leaves the conversation it names untouched', async t => {
  const fx = await fixture(t, { upstreamHandler: (_request, response) => { response.writeHead(200, { 'content-type': 'application/json' }); response.end('{}'); } });
  const conversationId = crypto.randomUUID();
  const turn = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId, turnIdx: 1 }), body: '{}' });
  assert.equal(turn.status, 200); await turn.arrayBuffer();

  const signal = await fetch(`${fx.proxyUrl}/v1/sessions/${conversationId}/signals`, { method: 'POST', headers: nativeHeaders({ conversationId }), body: '{}' });
  assert.equal(signal.status, 200); await signal.arrayBuffer();
  // The one real turn is still the only turn: polling neither adds nor completes one.
  assert.equal(fx.store.sessionHistory(conversationId).turns.length, 1);

  // A poll for a conversation this pool has never seen is still forwarded — the session belongs
  // to upstream, which is the authority on whether it exists.
  const unknown = await fetch(`${fx.proxyUrl}/v1/sessions/${crypto.randomUUID()}/signals`, { method: 'POST', headers: nativeHeaders({ conversationId: crypto.randomUUID() }), body: '{}' });
  assert.equal(unknown.status, 200); await unknown.arrayBuffer();
});

// Upstream owns a /sessions/{id} resource per account: it answers 403 to any account other than
// the one whose token created it, while /responses is accepted from either. A cooldown migration
// moves the conversation's binding but cannot move that ownership, so before the session-owner pin
// every subsequent poll on a migrated conversation 403'd for the remaining life of the session.
test('session-scoped auxiliary stays on the account that owns the upstream session after a migration', async t => {
  let sessionOwnerToken = null;
  const fx = await fixture(t, {
    accountCount: 2,
    schedulerConfig: { baseCooldownMs: 5, maxCooldownMs: 10 },
    upstreamHandler: (request, response) => {
      if (request.url.includes('/sessions/')) {
        if (request.headers.authorization !== sessionOwnerToken) { response.writeHead(403, { 'content-type': 'application/json' }); response.end('{"error":"ownership"}'); return; }
        response.writeHead(200, { 'content-type': 'application/json' }); response.end('{}'); return;
      }
      sessionOwnerToken ??= request.headers.authorization;
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end('data: {"type":"response.completed"}\n\n');
    },
  });
  const conversationId = crypto.randomUUID();
  const first = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId, turnIdx: 1 }), body: '{}' });
  assert.equal(first.status, 200); await first.arrayBuffer();
  const owner = fx.store.getBinding(conversationId).account_id;
  assert.equal(fx.store.conversationUpstreamOwner(conversationId), owner);

  // A transient failure cools the owner; the next model turn migrates the conversation away and
  // leaves the binding released on the owner.
  fx.scheduler.recordFailure(owner, 'network');
  const migrated = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId, turnIdx: 2 }), body: '{}' });
  assert.equal(migrated.status, 200); await migrated.arrayBuffer();
  const migratedAttempt = fx.store.rawForVerification('SELECT a.account_id FROM attempts a JOIN requests r ON r.id=a.request_id JOIN turns t ON t.id=r.turn_id WHERE t.conversation_id=? ORDER BY a.started_at DESC LIMIT 1', conversationId)[0];
  assert.notEqual(migratedAttempt.account_id, owner);
  assert.equal(fx.store.conversationUpstreamOwner(conversationId), owner);

  // The owner's cooldown lapses; the session poll must go back to it, not to the bound account.
  await new Promise(resolve => setTimeout(resolve, 20));
  // The upstream double 403s any session request that does not carry the owner's token, so a 200
  // here is itself the proof that the pin held. Auxiliary requests are no longer persisted as
  // attempts, so the ledger cannot answer this — and should not have to: which credential the
  // proxy presented is an upstream-observable fact, not something to be read back from our rows.
  const signal = await fetch(`${fx.proxyUrl}/v1/sessions/${conversationId}/signals`, { method: 'POST', headers: nativeHeaders({ conversationId }), body: '{}' });
  assert.equal(signal.status, 200, 'the session poll reached the owning account'); await signal.arrayBuffer();

  // And it stayed plumbing: no turn, request or attempt row was created for it.
  assert.equal(fx.store.rawForVerification("SELECT count(*) c FROM requests WHERE route_class='model-auxiliary'")[0].c, 0);
});

// A cooldown is a routing decision about where to send the next model turn. It says nothing about
// whether the account may still service the session resource it alone owns: the credential is
// valid and a poll is not a turn. The pool used to answer 503 session-owner-unavailable for the
// whole cooldown, which broke the CLI's polling for minutes at a time and manufactured failures
// out of a healthy session. Auxiliary traffic now reaches the owner regardless of cooldown.
test('a session poll still reaches its owner while that owner is cooling', async t => {
  const fx = await fixture(t, { accountCount: 2, schedulerConfig: { baseCooldownMs: 60000, maxCooldownMs: 60000 } });
  const conversationId = crypto.randomUUID();
  const turn = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId, turnIdx: 1 }), body: '{}' });
  assert.equal(turn.status, 200); await turn.arrayBuffer();
  const owner = fx.store.conversationUpstreamOwner(conversationId);
  fx.scheduler.recordFailure(owner, 'network');

  // 200, not the manufactured 503 this used to answer for the whole cooldown window.
  const signal = await fetch(`${fx.proxyUrl}/v1/sessions/${conversationId}/signals`, { method: 'POST', headers: nativeHeaders({ conversationId }), body: '{}' });
  assert.equal(signal.status, 200); await signal.arrayBuffer();
  assert.equal(fx.store.conversationUpstreamOwner(conversationId), owner, 'ownership is unchanged by polling');
});

test('wrapper identity takes precedence over native headers, and an unverified native build is served', async t => {
  const fx = await fixture(t);
  const wrapperConversation = crypto.randomUUID(); const nativeConversation = crypto.randomUUID();
  const both = await fetch(`${fx.proxyUrl}/responses`, {
    method: 'POST',
    headers: { ...nativeHeaders({ conversationId: nativeConversation, turnIdx: 1 }), ...wrapperHeaders({ clientId: crypto.randomUUID(), conversationId: wrapperConversation }) },
    body: '{}',
  });
  assert.equal(both.status, 200); await both.arrayBuffer();
  assert.notEqual(fx.store.sessionHistory(wrapperConversation), null);
  assert.equal(fx.store.sessionHistory(nativeConversation), null);
  // An unverified native build is served rather than refused; the version is still recorded.
  const unverified = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId: crypto.randomUUID(), turnIdx: 1, version: '9.9.9' }), body: '{}' });
  assert.equal(unverified.status, 200);
  await unverified.arrayBuffer();
});

test('expired access token triggers a refresh and the request succeeds on the fresh credential', async t => {
  let refreshes = 0; let served = null;
  const fx = await fixture(t, {
    credentialExpiresAt: '2000-01-01T00:00:00.000Z',
    credentialRefresher: async ({ vault, accountId }) => {
      refreshes += 1;
      await vault.put({ accountId, expectedGeneration: 1, credentials: { accessToken: 'refreshed-access', expiresAt: '2099-01-01T00:00:00.000Z' } });
    },
    upstreamHandler: (request, response) => {
      served = request.headers.authorization;
      response.writeHead(200, { 'content-type': 'text/event-stream' }); response.end('data: {"type":"response.completed"}\n\n');
    },
  });
  const response = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId: crypto.randomUUID(), turnIdx: 1 }), body: '{}' });
  assert.equal(response.status, 200); await response.arrayBuffer();
  assert.equal(refreshes, 1);
  assert.equal(served, 'Bearer refreshed-access');
});

test('assembled admission queues FIFO and rejects bounded overload without leaking work', async t => {
  let releaseFirst; const firstGate = new Promise(resolve => { releaseFirst = resolve; }); let upstreamCalls = 0;
  const fx = await fixture(t, { schedulerConfig: { perAccountLimit: 1, globalLimit: 1, maxQueued: 1, queueTimeoutMs: 500 }, upstreamHandler: async (_request, response) => {
    upstreamCalls += 1; if (upstreamCalls === 1) await firstGate; response.writeHead(200, { 'content-type': 'text/event-stream' }); response.end('data: {"type":"response.completed"}\n\n');
  } });
  const invoke = () => fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: wrapperHeaders({ clientId: crypto.randomUUID(), conversationId: crypto.randomUUID() }), body: '{}' });
  const first = invoke();
  while (fx.store.rawForVerification("SELECT count(*) AS count FROM scheduler_admissions WHERE state='active'")[0].count !== 1) await new Promise(resolve => setTimeout(resolve, 2));
  const second = invoke();
  while (fx.store.rawForVerification("SELECT count(*) AS count FROM scheduler_admissions WHERE state='queued'")[0].count !== 1) await new Promise(resolve => setTimeout(resolve, 2));
  const overloaded = await invoke(); assert.equal(overloaded.status, 503); assert.equal((await overloaded.json()).error.code, 'scheduler-overloaded');
  releaseFirst(); const firstResponse = await first; const secondResponse = await second; assert.equal(firstResponse.status, 200); assert.equal(secondResponse.status, 200); await firstResponse.arrayBuffer(); await secondResponse.arrayBuffer();
  assert.equal(upstreamCalls, 2); assert.equal(fx.store.rawForVerification("SELECT count(*) AS count FROM scheduler_admissions WHERE state IN ('active','queued')")[0].count, 0);
});

test('production application boots a clean v5 store, serves the assembled gateway, reports health, and shuts down', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-application-')); const dataDir = path.join(root, 'state');
  let upstreamAuthorization = null;
  const upstream = http.createServer((request, response) => { upstreamAuthorization = request.headers.authorization; response.writeHead(200, { 'content-type': 'text/event-stream' }); response.end('data: {"type":"response.completed"}\n\n'); });
  const upstreamUrl = await listen(upstream); const modelPort = await freePort(); const managementPort = await freePort(); const keyProvider = new InMemoryMasterKeyProvider();
  const application = await startPhase2Application({ config: { ...config(dataDir), modelPort, managementPort }, upstreamBaseUrl: upstreamUrl, keyProvider, pseudonymKey: 'application-pseudonym-key-32-bytes' });
  t.after(async () => { if (application.runtime.state !== 'stopped') await application.shutdown(); await close(upstream); await fs.rm(root, { recursive: true, force: true }); });
  const account = application.store.createAccount({ upstreamIdentityHash: crypto.createHash('sha256').update('application-account').digest('hex'), authorizationState: 'authorized', healthState: 'healthy' });
  const preferred = application.store.createAccount({ upstreamIdentityHash: crypto.createHash('sha256').update('application-preferred').digest('hex'), authorizationState: 'authorized', healthState: 'healthy' });
  await application.vault.put({ accountId: account.id, expectedGeneration: 0, credentials: { accessToken: 'application-access', expiresAt: '2099-01-01T00:00:00.000Z' } });
  await application.vault.put({ accountId: preferred.id, expectedGeneration: 0, credentials: { accessToken: 'application-preferred-access', expiresAt: '2099-01-01T00:00:00.000Z' } });
  application.poolPolicy.activate({
    draft: { accountOverrides: { [preferred.id]: { priority: 10, weight: 3, perAccountLimit: 1 } } },
    expectedActivationSequence: 0, actor: 'application-test', reason: 'prefer production account', idempotencyKey: 'application-policy-activation-01',
  });
  const response = await fetch(`http://127.0.0.1:${modelPort}/responses`, { method: 'POST', headers: wrapperHeaders({ clientId: crypto.randomUUID(), conversationId: crypto.randomUUID() }), body: '{}' });
  assert.equal(response.status, 200); await response.arrayBuffer();
  assert.equal(upstreamAuthorization, 'Bearer application-preferred-access');
  const decision = application.store.rawForVerification('SELECT * FROM scheduler_decisions')[0];
  assert.equal(decision.selected_account_id, preferred.id);
  assert.match(decision.policy_version, /grok-pool-policy\/v1\/r1$/);
  const preferredHandle = application.management.accountManagement.accountHandle(preferred.id);
  const detailResponse = await fetch(`${application.managementOrigin()}/api/management/v1/operator/accounts/${preferredHandle}`);
  assert.equal(detailResponse.status, 200);
  const detail = await detailResponse.json();
  assert.equal(detail.scheduling.priority, 10);
  assert.equal(detail.scheduling.configuredWeight, 3);
  assert.equal(detail.scheduling.limit, 1);
  assert.match(detail.scheduling.policyVersion, /grok-pool-policy\/v1\/r1$/);
  assert.equal(detail.scheduling.activePolicyVersion, 'grok-pool-policy/v1/r1');
  const health = await application.runtime.checkHealth(); assert.equal(health.ready, true); assert.equal(health.schemaVersion, currentSchemaVersion);
  const stopped = await application.shutdown(); assert.equal(stopped.state, 'stopped'); await assert.rejects(fetch(`http://127.0.0.1:${modelPort}/responses`));
});
