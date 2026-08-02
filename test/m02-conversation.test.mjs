import assert from 'node:assert/strict';
import test from 'node:test';

import {
  correlateAuxiliaryConversationSignal, createConversationRequest, deriveUuid,
  parseNativeConversationIdentity, parseWrapperConversationIdentity,
} from '../src/protocol/conversation.mjs';

const ids = {
  request: '00000000-0000-4000-8000-000000000301',
  client: '00000000-0000-4000-8000-000000000302',
  conversation: '00000000-0000-4000-8000-000000000303',
  turn: '00000000-0000-4000-8000-000000000304',
  parent: '00000000-0000-4000-8000-000000000305',
  upstream: '00000000-0000-4000-8000-000000000306',
};
const headers = (operation = 'new', extra = {}) => ({
  'x-grok-pool-client-id': ids.client,
  'x-grok-pool-conversation-id': ids.conversation,
  'x-grok-pool-turn-id': ids.turn,
  'x-grok-pool-conversation-operation': operation,
  'x-grok-pool-client-version': '0.2.93',
  ...extra,
});

test('conversation intake creates context and stable content-free signal before selection', () => {
  const result = createConversationRequest({ headers: headers(), requestId: ids.request, routeClass: 'model', now: () => 1_700_000_000_000 });
  assert.equal(result.identity.operation, 'new');
  assert.equal(result.context.conversationId, ids.conversation);
  assert.equal(result.context.turnId, ids.turn);
  assert.equal(result.event.eventType, 'protocol.conversation.signal');
  assert.equal(result.event.attemptId, null);
  assert.equal(result.event.data.clientId, ids.client);
  assert.doesNotMatch(JSON.stringify(result.event), /prompt|responseBody|default/);
  const duplicate = createConversationRequest({ headers: headers(), requestId: ids.request, routeClass: 'model', now: () => 1_700_000_000_000 });
  assert.equal(duplicate.event.eventId, result.event.eventId);
});

test('fork requires a distinct parent while new/resume/continue reject parent injection', () => {
  const fork = parseWrapperConversationIdentity(headers('fork', { 'x-grok-pool-parent-conversation-id': ids.parent }));
  assert.equal(fork.parentConversationId, ids.parent);
  assert.throws(() => parseWrapperConversationIdentity(headers('fork')), /fork-missing-parent/);
  assert.throws(() => parseWrapperConversationIdentity(headers('fork', { 'x-grok-pool-parent-conversation-id': ids.conversation })), /parent-matches/);
  for (const operation of ['new', 'resume', 'continue']) {
    assert.throws(() => parseWrapperConversationIdentity(headers(operation, { 'x-grok-pool-parent-conversation-id': ids.parent })), /unexpected-parent/);
  }
});

test('missing, duplicate, malformed, forged-operation, and unsupported-version inputs fail explicitly', () => {
  for (const name of ['x-grok-pool-client-id', 'x-grok-pool-conversation-id', 'x-grok-pool-turn-id', 'x-grok-pool-conversation-operation', 'x-grok-pool-client-version']) {
    const input = headers(); delete input[name];
    assert.throws(() => parseWrapperConversationIdentity(input), /missing-wrapper-header/);
  }
  assert.throws(() => parseWrapperConversationIdentity({ ...headers(), 'x-grok-pool-client-id': [ids.client, ids.parent] }), /duplicate-wrapper-header/);
  assert.throws(() => parseWrapperConversationIdentity(headers('forged')), /invalid-wrapper-operation/);
  assert.throws(() => parseWrapperConversationIdentity({ ...headers(), 'x-grok-pool-conversation-id': 'default' }), /invalid-wrapper-conversation-id/);
  // An unverified build is served by default; fail-closed is opt-in and still exact.
  process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS = '1';
  try {
    assert.throws(() => createConversationRequest({ headers: { ...headers(), 'x-grok-pool-client-version': '9.9.9' }, requestId: ids.request, routeClass: 'model' }), /unsupported-client-version/);
  } finally { delete process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS; }
  assert.equal(createConversationRequest({ headers: { ...headers(), 'x-grok-pool-client-version': '9.9.9' }, requestId: ids.request, routeClass: 'model' }).identity.clientVersion, '9.9.9');
});

test('auxiliary signal correlates only through validated context and has no binding authority', () => {
  const { context } = createConversationRequest({ headers: headers('resume'), requestId: ids.request, routeClass: 'model-auxiliary' });
  const event = correlateAuxiliaryConversationSignal({ context, path: `/sessions/${ids.upstream}/turn-deltas` });
  assert.equal(event.data.upstreamSessionId, ids.upstream);
  assert.equal(event.data.bindingAuthority, false);
  assert.equal(event.conversationId, ids.conversation);
  assert.throws(() => correlateAuxiliaryConversationSignal({ context, path: '/responses' }), /unsupported-auxiliary/);
});

const nativeHeaders = (extra = {}) => ({
  'x-grok-client-version': '0.2.106',
  'x-grok-client-identifier': 'grok-shell',
  'x-grok-user-id': ids.client,
  'x-grok-conv-id': ids.conversation,
  'x-grok-session-id': ids.conversation,
  ...extra,
});

test('native identity derives conversation affinity from the CLI headers with a stable client id', () => {
  const first = parseNativeConversationIdentity(nativeHeaders(), { turnId: ids.turn });
  assert.equal(first.conversationId, ids.conversation);
  assert.equal(first.turnId, ids.turn);
  assert.equal(first.clientVersion, '0.2.106');
  assert.equal(first.operation, 'new');
  assert.equal(first.ephemeral, false);
  assert.equal(first.source, 'native');
  const second = parseNativeConversationIdentity(nativeHeaders(), { hasConversation: id => id === ids.conversation });
  assert.equal(second.operation, 'continue');
  assert.equal(second.clientId, first.clientId);
  assert.match(first.clientId, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(deriveUuid('same-seed'), deriveUuid('same-seed'));
  assert.notEqual(deriveUuid('seed-a'), deriveUuid('seed-b'));
});

test('native identity without a conversation id is ephemeral; malformed ids and versions fail closed', () => {
  const warmup = parseNativeConversationIdentity(nativeHeaders({ 'x-grok-conv-id': '', 'x-grok-session-id': '' }));
  assert.equal(warmup.ephemeral, true);
  assert.equal(warmup.operation, 'new');
  assert.throws(() => parseNativeConversationIdentity(nativeHeaders({ 'x-grok-conv-id': 'not-a-uuid' })), /invalid-wrapper-conversation-id/);
  process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS = '1';
  try {
    assert.throws(() => createConversationRequest({ headers: nativeHeaders({ 'x-grok-client-version': '9.9.9' }), requestId: ids.request, routeClass: 'model' }), /unsupported-client-version/);
  } finally { delete process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS; }
  const { identity, context } = createConversationRequest({ headers: nativeHeaders(), requestId: ids.request, routeClass: 'model' });
  assert.equal(identity.source, 'native');
  assert.equal(context.clientVersion.source, 'request-header');
});

test('wrapper headers take precedence over native headers in createConversationRequest', () => {
  const combined = { ...nativeHeaders({ 'x-grok-conv-id': ids.upstream, 'x-grok-session-id': ids.upstream }), ...headers('resume') };
  const { identity } = createConversationRequest({ headers: combined, requestId: ids.request, routeClass: 'model' });
  assert.equal(identity.source, 'wrapper');
  assert.equal(identity.conversationId, ids.conversation);
  assert.equal(identity.operation, 'resume');
});
