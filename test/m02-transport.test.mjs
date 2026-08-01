import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { StreamBoundaryTracker, transportProtocolResponse } from '../src/protocol/transport.mjs';
import { createRequestContext } from '../src/runtime/request-context.mjs';

const context = () => createRequestContext({
  requestId: '00000000-0000-4000-8000-000000000201',
  conversationId: '00000000-0000-4000-8000-000000000202',
  turnId: '00000000-0000-4000-8000-000000000203',
  routeClass: 'model', clientVersion: { value: '0.2.93', source: 'fixture' },
});

// Regression: an ordinary grok 0.2.112 stream carries several `*.completed` part events before
// the single response-level terminal. Counting those as terminals tripped duplicateTerminal and
// recorded successful, fully-billed responses as failures — the entire observed error rate on
// the real pool. The event names below are the ones the live stream actually emits.
test('a real multi-part stream has exactly one terminal and is not a duplicate', () => {
  const tracker = new StreamBoundaryTracker();
  const frames = [
    'response.created', 'response.in_progress', 'response.output_item.added',
    'response.content_part.added', 'response.reasoning_summary_part.added',
    'response.reasoning_summary_part.completed', 'response.content_part.done',
    'response.output_item.completed', 'response.completed',
  ];
  for (const type of frames) tracker.observe(Buffer.from(`data: {"type":${JSON.stringify(type)}}\n\n`));
  tracker.observe(Buffer.from('data: {"type":"response.output_text.delta","delta":"hi"}\n\n'));
  const summary = tracker.finish();
  assert.equal(summary.terminalEvents, 1);
  assert.equal(summary.duplicateTerminal, false, 'part-level completions are not terminals');
  assert.equal(summary.malformed, false);

  // A genuinely duplicated response-level terminal is still caught.
  const duplicated = new StreamBoundaryTracker();
  duplicated.observe(Buffer.from('data: {"type":"response.completed"}\n\ndata: {"type":"response.completed"}\n\n'));
  assert.equal(duplicated.finish().duplicateTerminal, true);
});

test('stream tracker classifies text, tool, terminal, duplicates, malformed, and bounded frames without retaining content', () => {
  const text = new StreamBoundaryTracker();
  text.observe(Buffer.from('data: {"type":"response.output_text.delta","delta":"private"}\n\n'));
  text.observe(Buffer.from('data: {"type":"response.completed"}\n\ndata: [DONE]\n\n'));
  assert.deepEqual(text.finish(), {
    outputBoundary: 'partial-output', terminalEvents: 1, duplicateTerminal: false, malformed: false,
    eventNames: ['response.completed', 'response.output_text.delta'],
  });
  assert.doesNotMatch(JSON.stringify(text.summary()), /private/);

  const tool = new StreamBoundaryTracker();
  tool.observe(Buffer.from('event: tool\ndata: {"type":"function_call"}\n\n'));
  assert.equal(tool.finish().outputBoundary, 'side-effect');
  const malformed = new StreamBoundaryTracker();
  malformed.observe(Buffer.from('data: {broken}\n\n'));
  assert.equal(malformed.finish().malformed, true);
  const bounded = new StreamBoundaryTracker({ maxFrameBytes: 4 });
  assert.throws(() => bounded.observe(Buffer.from('12345')), /frame-too-large/);
});

test('production transport emits content-free completion events and preserves exact SSE bytes', async () => {
  const payload = 'data: {"type":"response.output_text.delta","delta":"private"}\n\ndata: {"type":"response.completed"}\n\n';
  const upstream = http.createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'x-safe': 'yes' });
    response.end(payload);
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const events = [];
  const proxy = http.createServer(async (request, response) => {
    await transportProtocolResponse({
      target: `http://127.0.0.1:${upstream.address().port}/responses`, method: request.method,
      headers: {}, downstream: response, clientRequest: request, context: context(),
      attemptId: '00000000-0000-4000-8000-000000000204', eventSink: event => events.push(event),
    });
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${proxy.address().port}/responses`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-safe'), 'yes');
    assert.equal(await response.text(), payload);
    assert.deepEqual(events.map(event => event.eventType), ['protocol.response.headers', 'protocol.stream.completed']);
    assert.doesNotMatch(JSON.stringify(events), /private/);
    assert.equal(events.at(-1).data.outputBoundary, 'partial-output');
  } finally {
    proxy.closeAllConnections(); upstream.closeAllConnections();
    await new Promise(resolve => proxy.close(resolve));
    await new Promise(resolve => upstream.close(resolve));
  }
});

test('production transport enforces idle timeout and closes upstream without terminal fabrication', async () => {
  let upstreamClosed = false;
  const upstream = http.createServer((request, response) => {
    request.socket.once('close', () => { upstreamClosed = true; });
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.flushHeaders();
    setTimeout(() => { if (!response.destroyed) response.end('data: [DONE]\n\n'); }, 500);
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const proxy = http.createServer(async (request, response) => {
    await transportProtocolResponse({
      target: `http://127.0.0.1:${upstream.address().port}/responses`, method: 'GET', headers: {},
      downstream: response, clientRequest: request, idleTimeoutMs: 30, requestTimeoutMs: 200,
    });
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${proxy.address().port}/responses`);
    await assert.rejects(response.text(), /terminated|fetch failed/i);
    const deadline = Date.now() + 300;
    while (!upstreamClosed && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(upstreamClosed, true);
  } finally {
    proxy.closeAllConnections(); upstream.closeAllConnections();
    await new Promise(resolve => proxy.close(resolve));
    await new Promise(resolve => upstream.close(resolve));
  }
});
