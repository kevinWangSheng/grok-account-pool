import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { startActualPoolFixture } from '../src/evidence/actual-pool-fixture.mjs';

const identity = '00000000-0000-4000-8000-000000000001';
const identityHeaders = (operation = 'new') => ({
  'x-grok-pool-client-id': '00000000-0000-4000-8000-000000000002',
  'x-grok-pool-conversation-id': identity,
  'x-grok-pool-turn-id': '00000000-0000-4000-8000-000000000003',
  'x-grok-pool-conversation-operation': operation,
  'x-grok-pool-client-version': '0.2.93',
});

test('actual pool enforces owner-only permissions on the credential-bearing prototype store', async () => {
  const fixture = await startActualPoolFixture({ upstreamHandler: async ({ response }) => response.end('ok'), storeMode: 0o644 });
  try {
    assert.equal(fs.statSync(`${fixture.root}/accounts.json`).mode & 0o777, 0o600);
  } finally { await fixture.close(); }
});

test('actual pool uses synthetic OIDC/store and preserves status, safe headers, bytes, order, and wrapper identity', async () => {
  const fixture = await startActualPoolFixture({ upstreamHandler: async ({ response }) => {
    response.writeHead(206, { 'content-type': 'text/event-stream', 'x-fixture-safe': 'yes', connection: 'close' });
    response.write('data: {"type":"one"}\n\n');
    response.end('data: [DONE]\n\n');
  }});
  try {
    const response = await fetch(`${fixture.origin}/v1/responses?fixture=success`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...identityHeaders() },
      body: '{"synthetic":true}',
    });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('x-fixture-safe'), 'yes');
    assert.equal(await response.text(), 'data: {"type":"one"}\n\ndata: [DONE]\n\n');
    assert.equal(fixture.upstreamObservations[0].path, '/v1/responses');
    assert.equal(fixture.upstreamObservations[0].conversationId, null);
    assert.equal(fixture.upstreamObservations[0].authorizationPresent, true);
    for (const name of ['x-grok-pool-client-id', 'x-grok-pool-conversation-id', 'x-grok-pool-turn-id', 'x-grok-pool-conversation-operation', 'x-grok-pool-client-version']) {
      assert.equal(fixture.upstreamObservations[0].headerNames.includes(name), false);
    }
    assert.equal(fixture.authObservations.filter(item => item.path === '/token').length, 1);
  } finally { await fixture.close(); }
});

test('actual pool consumes client account identity and rejects unsupported wrapper version before upstream', async () => {
  const fixture = await startActualPoolFixture({ upstreamHandler: async ({ response }) => response.end('unreachable') });
  try {
    const unsupported = await fetch(`${fixture.origin}/v1/responses`, {
      headers: { ...identityHeaders(), 'x-grok-pool-client-version': '9.9.9', 'x-email': 'client-identity', 'x-userid': 'client-user' },
    });
    assert.equal(unsupported.status, 400);
    assert.equal(fixture.authObservations.length, 0);
    assert.equal(fixture.upstreamObservations.length, 0);
  } finally { await fixture.close(); }
});

test('actual pool rejects malformed wrapper identity before token or upstream dispatch', async () => {
  const fixture = await startActualPoolFixture({ upstreamHandler: async ({ response }) => response.end('unreachable') });
  try {
    const response = await fetch(`${fixture.origin}/v1/responses`, { headers: { 'x-grok-pool-conversation-id': 'forged' } });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'invalid_conversation_identity' });
    assert.equal(fixture.authObservations.length, 0);
    assert.equal(fixture.upstreamObservations.length, 0);
  } finally { await fixture.close(); }
});

test('actual pool failure matrix preserves non-stream, status, malformed, tool, and terminal bytes', async () => {
  const fixture = await startActualPoolFixture({ upstreamHandler: async ({ response, url }) => {
    const scenario = url.searchParams.get('scenario');
    if (scenario === 'non-stream') {
      response.writeHead(202, { 'content-type': 'application/json', 'x-fixture-safe': 'yes' });
      response.end('{"result":"synthetic"}');
    } else if (scenario === 'status') {
      response.writeHead(429, { 'content-type': 'application/json', 'retry-after': '3' });
      response.end('{"error":"rate-limited"}');
    } else if (scenario === 'malformed') {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end('not-sse\ndata: {broken-json}\n\n');
    } else if (scenario === 'tool') {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end('event: tool\ndata: {"type":"tool.call"}\n\ndata: [DONE]\n\n');
    } else if (scenario === 'terminal') {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end('data: {"type":"response.completed"}\n\ndata: {"type":"response.completed"}\n\n');
    } else response.writeHead(404).end();
  }});
  const request = scenario => fetch(`${fixture.origin}/v1/responses?scenario=${scenario}`, { headers: identityHeaders() });
  try {
    const nonStream = await request('non-stream');
    assert.equal(nonStream.status, 202);
    assert.equal(nonStream.headers.get('x-fixture-safe'), 'yes');
    assert.deepEqual(await nonStream.json(), { result: 'synthetic' });
    const status = await request('status');
    assert.equal(status.status, 429);
    assert.equal(status.headers.get('retry-after'), '3');
    assert.deepEqual(await status.json(), { error: 'rate-limited' });
    assert.equal(await (await request('malformed')).text(), 'not-sse\ndata: {broken-json}\n\n');
    assert.equal(await (await request('tool')).text(), 'event: tool\ndata: {"type":"tool.call"}\n\ndata: [DONE]\n\n');
    const terminal = await (await request('terminal')).text();
    assert.equal((terminal.match(/response.completed/g) ?? []).length, 2);
  } finally { await fixture.close(); }
});

test('actual pool terminates a partial upstream disconnect without fabricating completion', async () => {
  const fixture = await startActualPoolFixture({ upstreamHandler: async ({ response }) => {
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.write('data: partial\n\n');
    await new Promise(resolve => setImmediate(resolve));
    response.destroy();
  }});
  try {
    const controller = new AbortController();
    const response = await fetch(`${fixture.origin}/v1/responses?scenario=partial`, {
      headers: identityHeaders(), signal: controller.signal,
    });
    const reader = response.body.getReader();
    const first = await reader.read();
    assert.match(Buffer.from(first.value).toString(), /partial/);
    const started = performance.now();
    const timer = setTimeout(() => controller.abort(), 600);
    await assert.rejects(reader.read(), /terminated|aborted/i);
    clearTimeout(timer);
    assert.ok(performance.now() - started < 500);
    assert.doesNotMatch(Buffer.from(first.value).toString(), /completed|\[DONE\]/);
  } finally { await fixture.close(); }
});
