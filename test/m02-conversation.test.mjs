import assert from 'node:assert/strict';
import test from 'node:test';

import {
  correlateAuxiliaryConversationSignal, createConversationRequest, parseWrapperConversationIdentity,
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
  assert.throws(() => createConversationRequest({ headers: { ...headers(), 'x-grok-pool-client-version': '9.9.9' }, requestId: ids.request, routeClass: 'model' }), /unsupported-client-version/);
});

test('auxiliary signal correlates only through validated context and has no binding authority', () => {
  const { context } = createConversationRequest({ headers: headers('resume'), requestId: ids.request, routeClass: 'model-auxiliary' });
  const event = correlateAuxiliaryConversationSignal({ context, path: `/sessions/${ids.upstream}/turn-deltas` });
  assert.equal(event.data.upstreamSessionId, ids.upstream);
  assert.equal(event.data.bindingAuthority, false);
  assert.equal(event.conversationId, ids.conversation);
  assert.throws(() => correlateAuxiliaryConversationSignal({ context, path: '/responses' }), /unsupported-auxiliary/);
});
