import assert from 'node:assert/strict';
import test from 'node:test';

import {
  adaptNonStreamResponse, adaptProtocolRequest, classifyProtocolRoute, compatibilityForClient,
  createProtocolEvent, normalizeProtocolError, protocolContractVersion,
} from '../src/protocol/adapter.mjs';
import { createAttemptContext, createRequestContext, requestContextVersion } from '../src/runtime/request-context.mjs';

const requestId = '00000000-0000-4000-8000-000000000101';
const attemptId = '00000000-0000-4000-8000-000000000102';
const conversationId = '00000000-0000-4000-8000-000000000103';
const turnId = '00000000-0000-4000-8000-000000000104';
const context = (overrides = {}) => createRequestContext({
  requestId, conversationId, turnId, routeClass: 'model',
  clientVersion: { value: '0.2.93', source: 'wrapper-launch' }, now: () => 1_700_000_000_000,
  ...overrides,
});

test('reviewed request context validates identity, deadline, route, and attempts without content', () => {
  const value = context();
  assert.equal(value.contractVersion, requestContextVersion);
  assert.equal(value.conversationId, conversationId);
  assert.equal(Object.hasOwn(value, 'body'), false);
  assert.deepEqual(createAttemptContext(value, { attemptId, ordinal: 2 }), { request: value, attemptId, ordinal: 2 });
  assert.throws(() => context({ conversationId: 'default' }), /invalid-conversationId/);
  assert.throws(() => context({ routeClass: 'unknown' }), /invalid-routeClass/);
  assert.throws(() => context({ timeoutMs: 0 }), /invalid-timeoutMs/);
});

test('adapter preserves method path query and body while replacing only owned headers', () => {
  const body = Buffer.from('{"synthetic":true}');
  const result = adaptProtocolRequest({
    context: context(), attemptId, method: 'POST', url: '/responses?mode=fixture', body,
    headers: {
      authorization: 'client-value', cookie: 'client-cookie', connection: 'keep-alive', 'content-length': String(body.length),
      'content-type': 'application/json', 'x-extension-safe': 'yes', 'x-grok-pool-conversation-id': conversationId,
      'x-email': 'client-account-identity', 'x-userid': 'client-user-identity',
      'x-grok-session-id': conversationId, 'x-grok-turn-idx': '0',
    },
    acceptedExtensions: ['x-extension-safe'],
    selectedCredential: { authorization: 'selected-value', tokenAuth: 'xai-grok-cli' },
    now: () => '2026-07-17T00:00:00.000Z',
  });
  assert.equal(result.wire.method, 'POST');
  assert.equal(result.wire.pathAndQuery, '/responses?mode=fixture');
  assert.deepEqual(result.wire.body, body);
  assert.deepEqual(result.wire.headers, {
    'content-type': 'application/json', 'x-extension-safe': 'yes',
    'x-grok-session-id': conversationId, 'x-grok-turn-idx': '0',
    authorization: 'selected-value', 'x-xai-token-auth': 'xai-grok-cli',
  });
  const serializedEvents = JSON.stringify(result.events);
  assert.doesNotMatch(serializedEvents, /client-value|client-cookie|client-account|client-user|selected-value|synthetic/);
  assert.deepEqual(result.events.map(event => event.eventType), ['protocol.compatibility.changed', 'protocol.request.observed', 'protocol.attempt.started']);
  assert.ok(result.events.every(event => event.contractVersion === protocolContractVersion));
});

test('adapter rejects unknown routes, route mismatch, credentials, unsafe extensions, and versions', () => {
  assert.throws(() => classifyProtocolRoute('/unknown'), /unsupported/);
  const base = { context: context(), attemptId, method: 'POST', url: '/responses', selectedCredential: { authorization: 'selected', tokenAuth: 'marker' } };
  assert.throws(() => adaptProtocolRequest({ ...base, context: context({ routeClass: 'model-auxiliary' }) }), /route-class-mismatch/);
  assert.throws(() => adaptProtocolRequest({ ...base, headers: { 'x-secret-extension': 'value' } }), /credential-like/);
  // An unlisted, non-credential header is forwarded and reported, not rejected: refusing it
  // broke every conversation the moment grok 0.2.118 added two new headers to /responses.
  const unlisted = adaptProtocolRequest({ ...base, headers: { 'x-grok-doom-loop-check': 'on', 'x-brand-new': 'v' } });
  assert.equal(unlisted.wire.headers['x-brand-new'], 'v', 'the unlisted header still reaches upstream');
  assert.equal(unlisted.wire.headers['x-grok-doom-loop-check'], 'on');
  const observed = unlisted.events.find(event => event.eventType === 'protocol.request.observed');
  assert.deepEqual(observed.data.unlistedHeaders, ['x-brand-new'], 'only the unknown one is reported as unlisted');
  process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS = '1';
  try {
    assert.throws(() => adaptProtocolRequest({ ...base, context: context({ clientVersion: { value: '9.9.9', source: 'fixture' } }) }), /unsupported-client/);
  } finally { delete process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS; }
  assert.deepEqual(compatibilityForClient(null), { status: 'unknown', action: 'warn-undetectable', reason: 'client-version-undetectable' });
});

test('adapter classifies every accepted model and auxiliary route', () => {
  assert.deepEqual(classifyProtocolRoute('/responses'), { group: 'model', routeClass: 'model' });
  for (const route of ['/models', '/settings', '/user', '/feedback/config', '/bundle/archive', '/subagents/bundle', '/traces', '/sessions/id/signals', '/sessions/id/turn-deltas']) {
    assert.deepEqual(classifyProtocolRoute(route), { group: 'auxiliary', routeClass: 'model-auxiliary' });
  }
  // grok 0.2.103 keeps the /v1 API prefix; classification normalizes it away.
  for (const route of ['/v1/responses']) assert.deepEqual(classifyProtocolRoute(route), { group: 'model', routeClass: 'model' });
  for (const route of ['/v1/models', '/v1/settings', '/v1/user', '/v1/user?include=subscription', '/v1/feedback/config', '/v1/billing', '/v1/billing?format=credits', '/v1/mcp/tools/list']) {
    assert.deepEqual(classifyProtocolRoute(route), { group: 'auxiliary', routeClass: 'model-auxiliary' });
  }
});

// A CLI that updates itself must never take the pool down. Rejecting unverified builds meant
// every auto-update answered 400 to every request until someone edited the list — which is
// exactly what happened when the owner's CLI moved to 0.2.118.
test('an unverified client build is served and reported, not refused', () => {
  assert.equal(compatibilityForClient('99.0.0').action, 'allow');
  assert.equal(compatibilityForClient('99.0.0').status, 'unverified');
  assert.equal(compatibilityForClient('99.0.0').reason, 'client-version-unverified');
  // A verified build is still distinguishable from a merely-tolerated one.
  assert.equal(compatibilityForClient('0.2.118').status, 'conditional');

  // Fail-closed remains available for anyone who wants it.
  const previous = process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS;
  process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS = '1';
  try {
    assert.equal(compatibilityForClient('99.0.0').action, 'reject');
    assert.equal(compatibilityForClient('0.2.118').action, 'allow');
  } finally {
    if (previous === undefined) delete process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS;
    else process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS = previous;
  }
});

test('supported client set accepts 0.2.103 and is env-extensible', () => {
  assert.equal(compatibilityForClient('0.2.93').action, 'allow');
  assert.equal(compatibilityForClient('0.2.103').action, 'allow');
  const previous = process.env.GROK_POOL_SUPPORTED_CLIENTS;
  process.env.GROK_POOL_SUPPORTED_CLIENTS = '0.3.0, 0.3.1';
  try {
    assert.equal(compatibilityForClient('0.3.0').action, 'allow');
    assert.equal(compatibilityForClient('0.3.1').action, 'allow');
    assert.equal(compatibilityForClient('0.2.103').action, 'allow');
  } finally {
    if (previous === undefined) delete process.env.GROK_POOL_SUPPORTED_CLIENTS;
    else process.env.GROK_POOL_SUPPORTED_CLIENTS = previous;
  }
});

test('non-stream adapter preserves status safe headers body and removes framing and credentials', () => {
  const body = Buffer.from('{"result":"synthetic","usage":{"input_tokens":3,"input_tokens_details":{"cached_tokens":1},"output_tokens":2,"output_tokens_details":{"reasoning_tokens":1},"total_tokens":5}}');
  const result = adaptNonStreamResponse({
    context: context(), attemptId, status: 202,
    headers: { 'content-type': 'application/json', 'content-length': String(body.length), 'set-cookie': 'synthetic', 'x-safe': 'yes' },
    body, sourceObservationId: 'fixture-usage-1', now: () => '2026-07-17T00:00:00.000Z',
  });
  assert.equal(result.wire.status, 202);
  assert.deepEqual(result.wire.body, body);
  assert.deepEqual(result.wire.headers, { 'content-type': 'application/json', 'x-safe': 'yes' });
  assert.equal(result.usage.inputTokens.value, 3);
  assert.equal(result.usage.outputTokens.value, 2);
  assert.equal(result.usage.reasoningTokens.value, 1);
  assert.equal(result.usage.cachedTokens.value, 1);
  assert.equal(result.events.at(-1).eventType, 'protocol.usage.observed');
  assert.doesNotMatch(JSON.stringify(result.events), /synthetic/);
});

test('usage event identity is stable for duplicate source observations and missing stays unknown', () => {
  const args = { context: context(), attemptId, status: 204, sourceObservationId: 'same-observation', now: () => '2026-07-17T00:00:00.000Z' };
  const first = adaptNonStreamResponse(args);
  const second = adaptNonStreamResponse(args);
  assert.equal(first.events[1].eventId, second.events[1].eventId);
  assert.ok(Object.values(first.usage).every(metric => metric.value === null && metric.quality === 'unknown'));
});

test('HTTP, malformed, timeout, cancellation, and disconnect errors are typed without replay policy', () => {
  assert.equal(normalizeProtocolError({ status: 401 }).errorClass, 'authorization');
  assert.equal(normalizeProtocolError({ status: 403 }).errorClass, 'ownership-or-authorization');
  assert.equal(normalizeProtocolError({ status: 429 }).errorClass, 'rate-limit-or-exhaustion');
  assert.equal(normalizeProtocolError({ status: 500 }).errorClass, 'upstream-server');
  for (const kind of ['timeout', 'cancelled', 'disconnect', 'malformed']) {
    assert.notEqual(normalizeProtocolError({ kind }).errorClass, 'unknown');
  }
  assert.equal(normalizeProtocolError({ status: 500 }).retryDecision, 'not-owned-by-m02');
  const malformed = adaptNonStreamResponse({ context: context(), attemptId, status: 200, body: '{broken', malformed: true });
  assert.equal(malformed.events.at(-1).data.errorClass, 'protocol-malformed');
});

test('event schema rejects secret canaries and invalid versions/types', () => {
  const compatibility = compatibilityForClient('0.2.93');
  assert.throws(() => createProtocolEvent({ context: context(), eventType: 'unknown', compatibility }), /event-type/);
  assert.throws(() => createProtocolEvent({ context: context(), eventType: 'protocol.request.observed', compatibility, data: { note: 'Authorization: Bearer syntheticsecret123' } }), /bearer-token/);
  for (const field of ['prompt', 'responseBody', 'toolArgument', 'toolResult', 'accountId', 'refreshToken']) {
    assert.throws(() => createProtocolEvent({ context: context(), eventType: 'protocol.request.observed', compatibility, data: { [field]: 'synthetic' } }), /forbidden-protocol-event-field/);
  }
});
