import { compatibilityForClient, createProtocolEvent } from './adapter.mjs';
import { createRequestContext, validateRequestContext } from '../runtime/request-context.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEADERS = Object.freeze({
  clientId: 'x-grok-pool-client-id',
  conversationId: 'x-grok-pool-conversation-id',
  parentConversationId: 'x-grok-pool-parent-conversation-id',
  turnId: 'x-grok-pool-turn-id',
  operation: 'x-grok-pool-conversation-operation',
  clientVersion: 'x-grok-pool-client-version',
});

function headerValue(headers, name, { optional = false } = {}) {
  const source = headers instanceof Headers ? headers.get(name) : Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1];
  if (Array.isArray(source)) throw new Error(`duplicate-wrapper-header:${name}`);
  if (source == null || source === '') {
    if (optional) return null;
    throw new Error(`missing-wrapper-header:${name}`);
  }
  return String(source);
}

function uuid(value, name) {
  if (!UUID.test(value)) throw new Error(`invalid-wrapper-${name}`);
  return value.toLowerCase();
}

export function parseWrapperConversationIdentity(headers) {
  const identity = {
    clientId: uuid(headerValue(headers, HEADERS.clientId), 'client-id'),
    conversationId: uuid(headerValue(headers, HEADERS.conversationId), 'conversation-id'),
    turnId: uuid(headerValue(headers, HEADERS.turnId), 'turn-id'),
    operation: headerValue(headers, HEADERS.operation),
    clientVersion: headerValue(headers, HEADERS.clientVersion),
    parentConversationId: headerValue(headers, HEADERS.parentConversationId, { optional: true }),
  };
  if (!['new', 'resume', 'continue', 'fork'].includes(identity.operation)) throw new Error('invalid-wrapper-operation');
  if (identity.parentConversationId !== null) identity.parentConversationId = uuid(identity.parentConversationId, 'parent-conversation-id');
  if (identity.operation === 'fork') {
    if (!identity.parentConversationId) throw new Error('fork-missing-parent');
    if (identity.parentConversationId === identity.conversationId) throw new Error('fork-parent-matches-conversation');
  } else if (identity.parentConversationId !== null) throw new Error('unexpected-parent-conversation');
  return Object.freeze(identity);
}

export function createConversationRequest({
  headers, requestId, routeClass,
  signal, now = () => Date.now(), timeoutMs,
}) {
  const identity = parseWrapperConversationIdentity(headers);
  const clientVersion = { value: identity.clientVersion, source: 'wrapper-launch' };
  const context = createRequestContext({
    requestId, turnId: identity.turnId, conversationId: identity.conversationId,
    routeClass, clientVersion, signal, now, timeoutMs,
  });
  const compatibility = compatibilityForClient(clientVersion.value);
  if (compatibility.action === 'reject') throw new Error('unsupported-client-version');
  const event = createProtocolEvent({
    context, eventType: 'protocol.conversation.signal', compatibility,
    sourceObservationId: `wrapper:${identity.turnId}:${identity.operation}`,
    observedAt: context.receivedAt,
    data: {
      clientId: identity.clientId,
      operation: identity.operation,
      parentConversationId: identity.parentConversationId,
      source: 'accepted-wrapper',
    },
  });
  return { identity, context, event };
}

export function correlateAuxiliaryConversationSignal({ context, path, observedAt = new Date().toISOString() }) {
  validateRequestContext(context);
  const match = path.match(/^\/sessions\/([^/]+)\/(signals|turn-deltas)$/);
  if (!match) throw new Error('unsupported-auxiliary-conversation-path');
  const upstreamSessionId = uuid(match[1], 'upstream-session-id');
  const compatibility = compatibilityForClient(context.clientVersion.value);
  return createProtocolEvent({
    context, eventType: 'protocol.conversation.signal', compatibility,
    sourceObservationId: `auxiliary:${upstreamSessionId}:${match[2]}`,
    observedAt,
    data: { operation: 'auxiliary-correlation', auxiliaryType: match[2], upstreamSessionId, bindingAuthority: false },
  });
}

export const conversationIdentityHeaders = HEADERS;
