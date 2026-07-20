import crypto from 'node:crypto';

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

// Native identity headers the grok CLI stamps on its own requests (verified against live
// 0.2.106 traffic): x-grok-conv-id / x-grok-session-id carry the CLI's session UUID on every
// turn request, x-grok-user-id is the caller's account UUID, x-grok-client-identifier is a
// fixed product string ("grok-shell"). These let the pool derive conversation affinity without
// the launch wrapper, so pointing the CLI's chat-proxy base URL at the gateway is enough.
const NATIVE_HEADERS = Object.freeze({
  conversationId: 'x-grok-conv-id',
  sessionId: 'x-grok-session-id',
  userId: 'x-grok-user-id',
  clientIdentifier: 'x-grok-client-identifier',
  clientVersion: 'x-grok-client-version',
});

// Deterministic UUID from a seed, shaped to satisfy the pool's UUID contract (version nibble 8,
// RFC variant) so hashed identities pass the same validation as random UUIDs.
export function deriveUuid(seed) {
  const digest = crypto.createHash('sha256').update(String(seed)).digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-8${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

export function hasWrapperConversationIdentity(headers) {
  const value = headerValue(headers, HEADERS.conversationId, { optional: true });
  return value !== null;
}

// Derive conversation identity from the CLI's own headers. `conversationId` may be resolved
// from the request path (turn-scoped auxiliary) instead of headers; when the CLI sends no
// conversation id at all (the identity-less warmup /responses it fires once per launch), the
// identity is marked ephemeral so the gateway forwards it without persisting a conversation.
export function parseNativeConversationIdentity(headers, {
  conversationIdOverride = null, turnId = crypto.randomUUID(), hasConversation = () => false,
} = {}) {
  const rawConversation = conversationIdOverride
    ?? headerValue(headers, NATIVE_HEADERS.conversationId, { optional: true })
    ?? headerValue(headers, NATIVE_HEADERS.sessionId, { optional: true });
  const clientSeed = headerValue(headers, NATIVE_HEADERS.userId, { optional: true })
    ?? headerValue(headers, NATIVE_HEADERS.clientIdentifier, { optional: true })
    ?? 'anonymous';
  const clientVersion = headerValue(headers, NATIVE_HEADERS.clientVersion, { optional: true }) ?? 'unknown';
  const ephemeral = !rawConversation;
  const conversationId = ephemeral ? crypto.randomUUID() : uuid(rawConversation, 'conversation-id');
  return Object.freeze({
    clientId: deriveUuid(`grok-pool-native-client\0${clientSeed}`),
    clientVersion,
    conversationId,
    parentConversationId: null,
    turnId: uuid(turnId, 'turn-id'),
    operation: !ephemeral && hasConversation(conversationId) ? 'continue' : 'new',
    source: 'native',
    ephemeral,
  });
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
  native = null,
}) {
  // Wrapper identity wins when present (it carries richer operation/fork semantics); otherwise
  // fall back to the CLI's native headers so a directly-pointed CLI is served, not rejected.
  const identity = hasWrapperConversationIdentity(headers)
    ? Object.freeze({ ...parseWrapperConversationIdentity(headers), source: 'wrapper', ephemeral: false })
    : parseNativeConversationIdentity(headers, native ?? {});
  const clientVersion = { value: identity.clientVersion, source: identity.source === 'wrapper' ? 'wrapper-launch' : 'request-header' };
  const context = createRequestContext({
    requestId, turnId: identity.turnId, conversationId: identity.conversationId,
    routeClass, clientVersion, signal, now, timeoutMs,
  });
  const compatibility = compatibilityForClient(clientVersion.value);
  if (compatibility.action === 'reject') throw new Error('unsupported-client-version');
  const event = createProtocolEvent({
    context, eventType: 'protocol.conversation.signal', compatibility,
    sourceObservationId: `${identity.source}:${identity.turnId}:${identity.operation}`,
    observedAt: context.receivedAt,
    data: {
      clientId: identity.clientId,
      operation: identity.operation,
      parentConversationId: identity.parentConversationId,
      source: identity.source === 'wrapper' ? 'accepted-wrapper' : 'accepted-native',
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
