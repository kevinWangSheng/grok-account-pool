import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  loadOrCreateWrapperClientId, readRecentConversation, resolveWrapperIdentity, startIdentityProxy, writeRecentConversation,
} from '../src/protocol/identity-wrapper.mjs';

const ids = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];
const options = overrides => ({ createId: () => ids[0], createTurnId: () => ids[1], clientId: 'client-a', ...overrides });

test('wrapper resolves new, explicit, resume, continue, and fork identities before launch', () => {
  const generated = resolveWrapperIdentity(['--single', 'synthetic'], options());
  assert.equal(generated.identity.conversationId, ids[0]);
  assert.equal(generated.identity.operation, 'new');
  assert.deepEqual(generated.forwardedArgs.slice(-2), ['--session-id', ids[0]]);

  const explicit = resolveWrapperIdentity(['--session-id', 'conversation-a'], options());
  assert.equal(explicit.identity.conversationId, 'conversation-a');
  assert.equal(explicit.identity.parentConversationId, null);

  assert.equal(resolveWrapperIdentity(['--resume', 'conversation-a'], options()).identity.conversationId, 'conversation-a');
  assert.equal(resolveWrapperIdentity(['--resume', 'conversation-a'], options()).identity.operation, 'resume');
  assert.equal(resolveWrapperIdentity(['--continue'], options({ recentConversation: 'conversation-a' })).identity.operation, 'continue');

  const fork = resolveWrapperIdentity(['--resume', 'conversation-a', '--fork-session'], options());
  assert.equal(fork.identity.conversationId, ids[0]);
  assert.equal(fork.identity.parentConversationId, 'conversation-a');
  assert.equal(fork.identity.operation, 'fork');
  assert.deepEqual(fork.forwardedArgs.slice(-2), ['--session-id', ids[0]]);
});

test('wrapper client identity is stable, private, and safe under repeated creation', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm02-wrapper-client-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'state', 'client-id');
  const first = loadOrCreateWrapperClientId(file, { createId: () => ids[0] });
  const second = loadOrCreateWrapperClientId(file, { createId: () => ids[1] });
  assert.equal(first, ids[0]);
  assert.equal(second, ids[0]);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('wrapper rejects missing, duplicate, conflicting, and mismatched identities', () => {
  assert.throws(() => resolveWrapperIdentity(['--continue'], options()), /unresolved-resume/);
  assert.throws(() => resolveWrapperIdentity(['--resume', 'a', '--continue'], options()), /conflicting/);
  assert.throws(() => resolveWrapperIdentity(['--session-id', 'a', '--session-id', 'b'], options()), /duplicate/);
  assert.throws(() => resolveWrapperIdentity(['--fork-session'], options()), /fork-requires-source/);
  assert.throws(() => resolveWrapperIdentity(['--resume', 'a', '--session-id', 'b'], options()), /mismatch/);
});

test('recent-conversation registry is private, cwd-scoped, and atomically replaceable', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm02-wrapper-registry-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'state', 'sessions.json');
  writeRecentConversation(file, '/tmp/project-a', 'conversation-a');
  writeRecentConversation(file, '/tmp/project-b', 'conversation-b');
  assert.equal(readRecentConversation(file, '/tmp/project-a'), 'conversation-a');
  assert.equal(readRecentConversation(file, '/tmp/project-b'), 'conversation-b');
  assert.equal(readRecentConversation(file, '/tmp/project-c'), null);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
});

test('identity proxy replaces forged headers, preserves query/body/status, and injects parent linkage', async () => {
  const observed = [];
  const upstream = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    observed.push({ url: request.url, headers: request.headers, body: Buffer.concat(chunks).toString() });
    response.writeHead(201, { 'content-type': 'application/json', 'x-fixture': 'yes' });
    response.end('{"ok":true}');
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const port = upstream.address().port;
  const proxy = await startIdentityProxy({
    targetBaseUrl: `http://127.0.0.1:${port}/v1`,
    identity: { clientId: 'client-a', clientVersion: '0.2.93', conversationId: 'conversation-a', parentConversationId: 'source-a', turnId: 'turn-a', operation: 'fork' },
  });
  try {
    const response = await fetch(`${proxy.baseUrl}/responses?mode=test`, {
      method: 'POST',
      headers: { 'x-grok-pool-conversation-id': 'forged', 'content-type': 'application/json' },
      body: '{"synthetic":true}',
    });
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(observed[0].url, '/v1/responses?mode=test');
    assert.equal(observed[0].headers['x-grok-pool-conversation-id'], 'conversation-a');
    assert.equal(observed[0].headers['x-grok-pool-parent-conversation-id'], 'source-a');
    assert.equal(observed[0].headers['x-grok-pool-turn-id'], 'turn-a');
    assert.equal(observed[0].headers['x-grok-pool-conversation-operation'], 'fork');
    assert.equal(observed[0].headers['x-grok-pool-client-version'], '0.2.93');
    assert.equal(observed[0].body, '{"synthetic":true}');
  } finally {
    await proxy.close();
    upstream.closeAllConnections();
    await new Promise(resolve => upstream.close(resolve));
  }
});

test('identity proxy propagates client cancellation to the upstream socket', async () => {
  let closedAt = null;
  const upstream = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.flushHeaders();
    request.socket.once('close', () => { closedAt = performance.now(); });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const proxy = await startIdentityProxy({
    targetBaseUrl: `http://127.0.0.1:${upstream.address().port}/v1`,
    identity: { clientId: 'client-a', clientVersion: '0.2.93', conversationId: 'conversation-a', turnId: 'turn-a', operation: 'new' },
  });
  try {
    const controller = new AbortController();
    const started = performance.now();
    const response = await fetch(`${proxy.baseUrl}/responses`, { signal: controller.signal });
    controller.abort();
    await assert.rejects(response.text(), error => error.name === 'AbortError');
    const deadline = Date.now() + 500;
    while (closedAt === null && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    assert.notEqual(closedAt, null);
    assert.ok(closedAt - started < 500);
  } finally {
    await proxy.close();
    upstream.closeAllConnections();
    await new Promise(resolve => upstream.close(resolve));
  }
});
