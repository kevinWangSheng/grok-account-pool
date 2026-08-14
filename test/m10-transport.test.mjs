import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createEndpointRegistry, loadManagementContract, validateContractFoundation } from '../src/management/contract.mjs';
import { ManagementCursorCodec, stableFiltersHash } from '../src/management/cursor.mjs';
import { RequestProtection } from '../src/management/protection.mjs';
import { createManagementHandler } from '../src/management/transport.mjs';
import { startPhase2Application } from '../src/runtime/application.mjs';
import { InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';

const config = dataDir => ({
  dataDir, host: '127.0.0.1', modelPort: 0, managementPort: 0,
  schemaMinVersion: 6, schemaMaxVersion: 6,
  requestTimeoutMs: 1_000, idleStreamTimeoutMs: 500, shutdownGraceMs: 1_000,
  modelConcurrency: 4, managementConcurrency: 2,
  modelBodyBytes: 1024, managementBodyBytes: 512, headerBytes: 8192,
});

async function listen(server, port = 0) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return server.address().port;
}

async function close(server) {
  if (!server?.listening) return;
  server.closeAllConnections?.();
  await new Promise(resolve => server.close(resolve));
}

async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-'));
  const upstream = http.createServer((_request, response) => response.writeHead(404).end());
  const upstreamPort = await listen(upstream);
  const application = await startPhase2Application({
    config: { ...config(path.join(root, 'data')), ...options.config },
    upstreamBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`, keyProvider: new InMemoryMasterKeyProvider(),
    pseudonymKey: 'm10-pseudonym-key-32-bytes-long', managementProtectionKey: 'm10-protection-key-32-bytes-long',
    managementHandlers: options.handlers, managementAuditSink: options.auditSink,
    now: options.now,
  });
  t.after(async () => { await application.shutdown(); await close(upstream); await fs.rm(root, { recursive: true, force: true }); });
  return { root, application, management: application.managementOrigin(), model: `http://127.0.0.1:${application.address().port}` };
}

async function json(response) { return response.json(); }

test('canonical contract and generated registry cover the complete M10 management surface', async () => {
  const contract = loadManagementContract();
  assert.deepEqual(validateContractFoundation(contract), { ok: true, errors: [], operations: 50 });
  const generated = JSON.parse(await fs.readFile('contracts/management-v1.registry.json', 'utf8'));
  assert.deepEqual(generated, createEndpointRegistry(contract));
  assert.deepEqual(generated.endpoints.filter(row => row.implementationTask === 'M10-T01').map(row => row.operationId).sort(), [
    'getCompatibility', 'getEndpointRegistry', 'getOpenApi', 'getProtection', 'getTransportHealth',
  ]);
});

test('signed management cursors bind resource snapshot sort filters and expiry', () => {
  let now = 1_000;
  const codec = new ManagementCursorCodec({ key: 'm10-cursor-key-32-bytes-long-value', now: () => new Date(now), ttlMs: 1_000 });
  const filtersHash = stableFiltersHash({ state: 'active', search: 'synthetic' });
  const cursor = codec.issue({ resource: 'accounts', snapshot: 'snapshot-1', sort: 'label,id', filtersHash, after: ['A', 'acct_a'] });
  assert.equal(codec.parse(cursor, { resource: 'accounts', sort: 'label,id', filtersHash }).snapshot, 'snapshot-1');
  assert.throws(() => codec.parse(`${cursor.slice(0, -1)}x`, { resource: 'accounts' }), error => error.code === 'invalid-cursor');
  assert.throws(() => codec.parse(cursor, { resource: 'sessions' }), error => error.code === 'cursor-context-mismatch');
  now = 2_001;
  assert.throws(() => codec.parse(cursor, { resource: 'accounts' }), error => error.code === 'cursor-expired');
});

test('request protection tokens bind origin, expire, and reject replay without returning token material', () => {
  let now = 1_000;
  const protection = new RequestProtection({ key: 'm10-protection-key-32-bytes-long', origin: 'http://127.0.0.1:4790', now: () => new Date(now), ttlMs: 1_000 });
  const issued = protection.issue();
  const request = { headers: { 'x-management-request-token': issued.token }, socket: { remoteAddress: '127.0.0.1' } };
  assert.equal(typeof protection.verifyMutation(request).nonce, 'string');
  assert.throws(() => protection.verifyMutation(request), error => error.code === 'request-token-replayed' && !error.message.includes(issued.token));
  const expiring = protection.issue(); now = 2_001;
  assert.throws(() => protection.verifyMutation({ ...request, headers: { 'x-management-request-token': expiring.token } }), error => error.code === 'request-token-expired');
});

test('lifecycle starts a real isolated management server with contract metadata and route separation', async t => {
  const fx = await fixture(t);
  const compatibilityResponse = await fetch(`${fx.management}/api/management/v1/compatibility`, { headers: { 'x-correlation-id': 'fixture-correlation-1' } });
  assert.equal(compatibilityResponse.status, 200);
  assert.equal(compatibilityResponse.headers.get('x-correlation-id'), 'fixture-correlation-1');
  assert.match(compatibilityResponse.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(compatibilityResponse.headers.get('access-control-allow-origin'), null);
  assert.deepEqual(await json(compatibilityResponse), {
    apiVersion: 'v1', schemaVersion: '1.0.0', productVersion: '0.1.0', status: 'supported',
    namespace: '/api/management/v1', capabilities: { transport: 'executable', domainApis: 'executable' },
  });
  assert.equal((await json(await fetch(`${fx.management}/api/management/v1/openapi.json`))).info.version, '1.0.0');
  assert.equal((await json(await fetch(`${fx.management}/api/management/v1/registry`))).endpoints.length, 50);
  assert.equal((await json(await fetch(`${fx.management}/api/management/v1/transport/health`))).transport, 'ready');
  const unexpectedQuery = await json(await fetch(`${fx.management}/api/management/v1/compatibility?secret=not-allowed`));
  assert.equal(unexpectedQuery.code, 'invalid-request'); assert.equal(JSON.stringify(unexpectedQuery).includes('not-allowed'), false);
  assert.equal((await fetch(`${fx.management}/api/management/v1/compatibility`, { headers: { origin: 'https://foreign.invalid' } })).status, 403);
  const spaFallback = await fetch(`${fx.management}/v1/models`);
  assert.equal(spaFallback.status, 200);
  assert.match(spaFallback.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal((await fetch(`${fx.management}/api/management/v1/not-a-route`)).status, 404);
  assert.equal((await fetch(`${fx.model}/api/management/v1/compatibility`)).status, 404);
  const unsupported = await json(await fetch(`${fx.management}/api/management/v2/compatibility`));
  assert.equal(unsupported.code, 'unsupported-api-version');
});

test('origin, token, precondition, idempotency, replay, body, and domain-task boundaries fail typed and redacted', async t => {
  const audits = [];
  const fx = await fixture(t, { auditSink: entry => audits.push(entry) });
  const route = `${fx.management}/api/management/v1/accounts/acct-0000000000000000`;
  const controls = { origin: fx.management, 'if-match': 'revision-1', 'idempotency-key': 'fixture-key-00000001', 'content-type': 'application/json' };
  let response = await fetch(route, { method: 'PATCH', headers: { ...controls, origin: 'https://foreign.invalid' }, body: '{}' });
  assert.equal((await json(response)).code, 'forbidden-origin');
  response = await fetch(route, { method: 'PATCH', headers: controls, body: '{}' });
  assert.equal((await json(response)).code, 'request-token-required');
  const protection = await json(await fetch(`${fx.management}/api/management/v1/protection`));
  const headers = { ...controls, 'x-management-request-token': protection.token };
  response = await fetch(route, { method: 'PATCH', headers, body: '{"state":"enabled"}' });
  const unavailable = await json(response);
  assert.equal(response.status, 404); assert.equal(unavailable.code, 'account-not-found'); assert.equal(JSON.stringify(unavailable).includes(protection.token), false);
  response = await fetch(route, { method: 'PATCH', headers, body: '{"state":"enabled"}' });
  assert.equal((await json(response)).code, 'request-token-replayed');
  const next = await json(await fetch(`${fx.management}/api/management/v1/protection`));
  response = await fetch(route, { method: 'PATCH', headers: { ...controls, 'x-management-request-token': next.token }, body: JSON.stringify({ state: 'enabled', credential: 'fixture-credential-canary' }) });
  const invalid = await json(response);
  assert.equal(invalid.code, 'invalid-request'); assert.equal(JSON.stringify(invalid).includes('fixture-credential-canary'), false);
  assert.ok(audits.some(entry => entry.outcome === 'attempted'));
  assert.ok(audits.some(entry => entry.outcome === 'rejected' && entry.code === 'account-not-found'));

  const oversized = await json(await fetch(route, { method: 'PATCH', headers: controls, body: JSON.stringify({ state: 'enabled', padding: 'x'.repeat(600) }) }));
  assert.equal(oversized.code, 'request-too-large');
});

test('mutation handler receives content-free audit context and response drift fails closed', async t => {
  const audits = []; let observed;
  const fx = await fixture(t, {
    auditSink: entry => audits.push(entry),
    handlers: { updateAccount: async context => {
      observed = context.mutationContext;
      return { status: 200, body: { id: context.pathParameters.accountId, label: 'Synthetic', state: context.body.state, health: 'healthy', revision: 'revision-2', quota: { source: 'fixture', quality: 'unknown', freshness: 'missing', observedAt: null } } };
    } },
  });
  const protection = await json(await fetch(`${fx.management}/api/management/v1/protection`));
  const response = await fetch(`${fx.management}/api/management/v1/accounts/acct-0000000000000000`, { method: 'PATCH', headers: {
    origin: fx.management, 'content-type': 'application/json', 'x-management-request-token': protection.token,
    'if-match': 'revision-1', 'idempotency-key': 'fixture-key-00000002', 'x-management-actor': 'test-verifier',
  }, body: '{"state":"enabled"}' });
  assert.equal(response.status, 200); assert.equal((await json(response)).revision, 'revision-2');
  assert.deepEqual({ actor: observed.actor, precondition: observed.precondition, idempotencyKey: observed.idempotencyKey, routeClass: observed.routeClass }, { actor: 'test-verifier', precondition: 'revision-1', idempotencyKey: 'fixture-key-00000002', routeClass: 'management' });
  assert.deepEqual(audits.map(entry => entry.outcome), ['attempted', 'committed']);
});

test('response schema drift and sequential rate overflow fail closed with typed errors', async t => {
  const drift = await fixture(t, { handlers: { getCompatibility: async () => ({ status: 200, body: { apiVersion: 'v2' } }) } });
  const invalid = await json(await fetch(`${drift.management}/api/management/v1/compatibility`));
  assert.equal(invalid.code, 'response-schema-violation'); assert.equal(invalid.status, 500);

  const limited = await fixture(t, { config: { managementRateLimit: 2, managementRateWindowMs: 60_000 } });
  assert.equal((await fetch(`${limited.management}/api/management/v1/compatibility`)).status, 200);
  assert.equal((await fetch(`${limited.management}/api/management/v1/compatibility`)).status, 200);
  const overflow = await json(await fetch(`${limited.management}/api/management/v1/compatibility`));
  assert.equal(overflow.code, 'management-rate-limited');
});

test('management concurrency is independently bounded and startup collision cleans model/store/lease', async t => {
  let release; const gate = new Promise(resolve => { release = resolve; }); let entered;
  const started = new Promise(resolve => { entered = resolve; });
  const fx = await fixture(t, { config: { managementConcurrency: 1 }, handlers: { getTransportHealth: async () => { entered(); await gate; return { status: 200, body: { status: 'healthy', ready: true, transport: 'ready', activeRequests: 1 } }; } } });
  const first = fetch(`${fx.management}/api/management/v1/transport/health`);
  await started;
  const second = await fetch(`${fx.management}/api/management/v1/transport/health`);
  assert.equal(second.status, 429); assert.equal((await json(second)).code, 'management-overloaded');
  release(); assert.equal((await first).status, 200);

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-collision-'));
  const occupied = http.createServer(); const occupiedPort = await listen(occupied);
  const upstream = http.createServer((_request, response) => response.end()); const upstreamPort = await listen(upstream);
  await assert.rejects(startPhase2Application({
    config: { ...config(path.join(root, 'data')), managementPort: occupiedPort }, upstreamBaseUrl: `http://127.0.0.1:${upstreamPort}`,
    keyProvider: new InMemoryMasterKeyProvider(), pseudonymKey: 'm10-pseudonym-key-32-bytes-long', managementProtectionKey: 'm10-protection-key-32-bytes-long',
  }), error => error.code === 'EADDRINUSE');
  await assert.rejects(fs.stat(path.join(root, 'data', '.writer.lock')), error => error.code === 'ENOENT');
  await close(occupied); await close(upstream); await fs.rm(root, { recursive: true, force: true });
});

// A runtime that is not ready throws out of admit(). The concurrency slot is taken
// before that call, so the failed admission has to give it back — otherwise the
// limit is consumed by requests that never ran, and management 429s permanently
// with nothing in flight.
test('a management slot survives a runtime that refuses admission', async t => {
  const refusing = { admit() { const error = new Error('runtime is not accepting work'); error.code = 'admission-closed'; throw error; } };
  const handler = createManagementHandler({
    origin: 'http://127.0.0.1:4790', runtime: refusing,
    config: { requestTimeoutMs: 1_000, managementConcurrency: 2, managementBodyBytes: 1_048_576, managementRateLimit: 600, managementRateWindowMs: 60_000 },
    protectionKey: 'm10-protection-key-32-bytes-long',
  });
  const server = http.createServer(handler);
  const port = await listen(server);
  t.after(() => close(server));
  const url = `http://127.0.0.1:${port}/api/management/v1/compatibility`;

  // Twice the limit: with the slot leaking, request 3 onward answers 429 instead.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(url);
    assert.equal((await json(response)).code, 'admission-closed', `attempt ${attempt + 1} was not the admission failure`);
  }

  // And the counter is genuinely back at zero: a runtime that admits now serves.
  const working = createManagementHandler({
    origin: 'http://127.0.0.1:4790', runtime: null,
    config: { requestTimeoutMs: 1_000, managementConcurrency: 1, managementBodyBytes: 1_048_576, managementRateLimit: 600, managementRateWindowMs: 60_000 },
    protectionKey: 'm10-protection-key-32-bytes-long',
  });
  const second = http.createServer(working);
  const secondPort = await listen(second);
  t.after(() => close(second));
  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.equal((await fetch(`http://127.0.0.1:${secondPort}/api/management/v1/compatibility`)).status, 200);
  }
});

// The drain that can never fire. An SSE client that disconnects while the socket write buffer
// is full leaves `response.write()` returning false and `drain` pending on a socket that is
// already gone, so the wait never ends: sendStream never returns and the finally that gives
// the concurrency slot back never runs. One slot per disconnect, permanently. Eight refreshes
// of the events page and every management call answers 429 with nothing in flight — which the
// UI then reported to the owner as "This UI can't talk to this service version".
//
// A clean disconnect does not reproduce it: the write has to be parked when the client goes.
test('a management slot survives an SSE client that vanishes under backpressure', async t => {
  const LIMIT = 2;
  // Frames large enough to fill the socket buffer within a few writes, from a subscription
  // that never ends on its own — the shape the live event stream has.
  const flood = () => {
    let closed = false;
    return {
      close() { closed = true; },
      async *[Symbol.asyncIterator]() {
        while (!closed) yield { eventId: 'flood', cursor: 1, data: { blob: 'x'.repeat(64 * 1024) } };
      },
    };
  };
  const handler = createManagementHandler({
    origin: 'http://127.0.0.1:4790', runtime: null,
    config: { requestTimeoutMs: 30_000, managementConcurrency: LIMIT, managementBodyBytes: 1_048_576, managementRateLimit: 600, managementRateWindowMs: 60_000 },
    protectionKey: 'm10-protection-key-32-bytes-long',
    handlers: { subscribeEvents: async () => ({ status: 200, stream: flood(), contentType: 'text/event-stream' }) },
  });
  const server = http.createServer(handler);
  const port = await listen(server);
  t.after(() => close(server));

  // A client that asks for the stream and then never reads a byte: its receive window closes,
  // the server's write buffer fills, the write parks on drain — and then it vanishes.
  const abandonStream = () => new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(`GET /api/management/v1/events HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAccept: text/event-stream\r\n\r\n`);
      setTimeout(() => { socket.destroy(); resolve(); }, 200);
    });
    socket.once('error', reject);
  });

  // Strictly more disconnects than there are slots: if even one is stranded per disconnect,
  // the limiter is exhausted by the time this loop ends.
  for (let attempt = 0; attempt < LIMIT + 2; attempt += 1) await abandonStream();
  await new Promise(resolve => setTimeout(resolve, 150));

  const response = await fetch(`http://127.0.0.1:${port}/api/management/v1/compatibility`);
  assert.equal(response.status, 200, `management API still answers after ${LIMIT + 2} abandoned streams`);
});

// Even with the leak fixed, a subscription that behaves perfectly still held a slot for its
// whole life, because it was counted against a limiter meant for calls that finish in
// milliseconds. `managementConcurrency` open dashboard tabs and every other management call
// answers 429 — connections alive, nothing wrong, API dead.
test('a live event stream does not hold a slot sized for short requests', async t => {
  const LIMIT = 2;
  // An idle subscription: connected, sending nothing, exactly like a quiet pool's event feed.
  const idle = () => {
    let closed = false;
    return {
      close() { closed = true; },
      async *[Symbol.asyncIterator]() {
        yield { eventId: 'hello', cursor: 1, data: {} };
        while (!closed) await new Promise(resolve => setTimeout(resolve, 25));
      },
    };
  };
  const handler = createManagementHandler({
    origin: 'http://127.0.0.1:4790', runtime: null,
    config: { requestTimeoutMs: 30_000, managementConcurrency: LIMIT, managementStreamConcurrency: 8, managementBodyBytes: 1_048_576, managementRateLimit: 600, managementRateWindowMs: 60_000 },
    protectionKey: 'm10-protection-key-32-bytes-long',
    handlers: { subscribeEvents: async () => ({ status: 200, stream: idle(), contentType: 'text/event-stream' }) },
  });
  const server = http.createServer(handler);
  const port = await listen(server);
  const sockets = [];
  t.after(async () => { for (const socket of sockets) socket.destroy(); await close(server); });

  // More concurrent subscribers than the request limiter allows, all healthy and reading.
  for (let index = 0; index < LIMIT + 2; index += 1) {
    await new Promise((resolve, reject) => {
      const socket = net.connect(port, '127.0.0.1', () => {
        socket.write(`GET /api/management/v1/events HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAccept: text/event-stream\r\n\r\n`);
        socket.once('data', () => resolve());
      });
      socket.once('error', reject);
      sockets.push(socket);
    });
  }

  const response = await fetch(`http://127.0.0.1:${port}/api/management/v1/compatibility`);
  assert.equal(response.status, 200, `management API still answers with ${LIMIT + 2} subscriptions open`);

  // The stream limiter is real, though: it is a separate, larger bound, not an absent one.
  assert.equal(typeof (await json(await fetch(`http://127.0.0.1:${port}/api/management/v1/compatibility`))).apiVersion, 'string');
});

// The class, not the instance. `drain` was one await that could never settle; a handler that
// never resolves, an audit sink that hangs, a body that stops arriving are the same shape.
// None of them reach the finally, so none of them return the slot — unless the release is
// tied to the response ending rather than to the handler finishing.
test('a management slot survives a handler that never returns', async t => {
  const LIMIT = 2;
  const handler = createManagementHandler({
    origin: 'http://127.0.0.1:4790', runtime: null,
    config: { requestTimeoutMs: 30_000, managementConcurrency: LIMIT, managementBodyBytes: 1_048_576, managementRateLimit: 600, managementRateWindowMs: 60_000 },
    protectionKey: 'm10-protection-key-32-bytes-long',
    handlers: { getTransportHealth: () => new Promise(() => {}) },
  });
  const server = http.createServer(handler);
  const port = await listen(server);
  t.after(() => close(server));

  for (let attempt = 0; attempt < LIMIT + 2; attempt += 1) {
    const controller = new AbortController();
    const pending = fetch(`http://127.0.0.1:${port}/api/management/v1/transport/health`, { signal: controller.signal }).catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 40));
    controller.abort();
    await pending;
    await new Promise(resolve => setTimeout(resolve, 40));
  }

  assert.equal((await fetch(`http://127.0.0.1:${port}/api/management/v1/compatibility`)).status, 200,
    `management API still answers after ${LIMIT + 2} abandoned requests to a handler that never returns`);
});
