import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createProtocolObserver, _test } from '../src/protocol/observer.mjs';

test('body summary keeps shape and hashes candidate IDs without recording values', () => {
  const body = Buffer.from(JSON.stringify({
    conversation_id: 'conversation-secret',
    input: [{ role: 'user', content: 'private prompt' }],
    metadata: { traceId: 'trace-secret' },
  }));

  const summary = _test.bodySummary(body, 'application/json', Buffer.from('salt'));
  const serialized = JSON.stringify(summary);

  assert.equal(summary.kind, 'json');
  assert.equal(summary.shape.fields.input.type, 'array');
  assert.equal(summary.identifiers.length, 2);
  assert.doesNotMatch(serialized, /conversation-secret|trace-secret|private prompt/);
});

test('header summary removes credentials and hashes correlation headers', () => {
  const summary = _test.headerSummary({
    authorization: 'Bearer secret',
    cookie: 'session=secret',
    'x-session-id': 'session-secret',
    'content-type': 'application/json',
  }, Buffer.from('salt'));

  const serialized = JSON.stringify(summary);
  assert.deepEqual(summary.names, ['content-type', 'x-session-id']);
  assert.equal(summary.identifiers.length, 1);
  assert.doesNotMatch(serialized, /Bearer|session-secret|session=secret/);
});

test('query summary templates session paths and hashes the original ID', () => {
  const summary = _test.querySummary(
    '/sessions/session-secret/turn-deltas?request_id=request-secret',
    Buffer.from('salt'),
  );
  const serialized = JSON.stringify(summary);

  assert.equal(summary.path, '/sessions/:session_id/turn-deltas');
  assert.equal(summary.pathIdentifiers.length, 1);
  assert.equal(summary.identifiers.length, 1);
  assert.doesNotMatch(serialized, /session-secret|request-secret/);
});

test('observer is disabled without an explicit path', () => {
  const observer = createProtocolObserver();
  assert.equal(observer.enabled, false);
  const request = observer.startRequest({});
  request.captureResponse({ headers: new Headers() });
  request.observeChunk(Buffer.from('synthetic'));
  request.finish({ status: 200 });
});

test('observer writes mode 600 JSONL request and response events', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grok-protocol-'));
  const filePath = path.join(dir, 'events.jsonl');
  let clock = 1_700_000_000_000;
  const observer = createProtocolObserver({ filePath, now: () => clock });

  const request = observer.startRequest({
    method: 'POST',
    url: '/v1/responses?request_id=query-secret',
    headers: { 'content-type': 'application/json', authorization: 'Bearer secret' },
    body: Buffer.from('{"session_id":"body-secret","input":"private prompt"}'),
    sessionKey: 'default',
    accountId: 'account-secret',
  });
  clock += 25;
  request.finish({ status: 200 });

  const contents = fs.readFileSync(filePath, 'utf8');
  const events = contents.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(events.map(e => e.type), ['run-start', 'request', 'response']);
  assert.equal(events[2].durationMs, 25);
  assert.equal(events[1].route.sessionKeyKind, 'default');
  assert.doesNotMatch(contents, /query-secret|body-secret|private prompt|account-secret|Bearer secret/);
  assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);
});

test('observer records response structure and SSE event names without data content', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grok-protocol-response-'));
  const filePath = path.join(dir, 'events.jsonl');
  const observer = createProtocolObserver({ filePath });
  const request = observer.startRequest({ method: 'POST', url: '/responses', headers: {}, body: null });
  request.captureResponse({ headers: new Headers({ 'content-type': 'text/event-stream', 'x-request-id': 'response-secret' }) });
  request.observeChunk(Buffer.from('event: response.delta\ndata: {"type":"content.delta","text":"private output"}\n'));
  request.observeChunk(Buffer.from('\ndata: [DONE]\n\n'));
  request.finish({ status: 200 });

  const contents = fs.readFileSync(filePath, 'utf8');
  const response = contents.trim().split('\n').map(JSON.parse).at(-1);
  assert.equal(response.response.contentType, 'text/event-stream');
  assert.deepEqual(response.response.eventNames, ['content.delta', 'response.delta']);
  assert.doesNotMatch(contents, /private output|response-secret/);
  fs.rmSync(dir, { recursive: true });
});
