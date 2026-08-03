import crypto from 'node:crypto';

import { assertNoSecrets } from '../security/redaction.mjs';
import { validateRequestContext } from '../runtime/request-context.mjs';

export const protocolContractVersion = 'grok-cli-pool-protocol/v1';
// grok CLI builds whose wire protocol has been verified end-to-end against the pool. The set
// is env-extensible (GROK_POOL_SUPPORTED_CLIENTS, comma-separated) so a newly shipped CLI can
// be accepted without a code change once its protocol is confirmed. Resolved per call so tests
// and operators can set the env var after this module is imported.
// 0.2.112 is included on the strength of the owner's own pool: thousands of requests over
// weeks, and src/runtime/routing.mjs already classifies the routes it added (/billing, /mcp/*).
// Leaving it out meant the only verified way to run the current CLI was an env var, and a
// restart without that var rejected every request with protocol-incompatible.
const BASE_SUPPORTED_CLIENTS = ['0.2.93', '0.2.103', '0.2.106', '0.2.112', '0.2.118'];
function supportedClients() {
  const extra = (process.env.GROK_POOL_SUPPORTED_CLIENTS ?? '')
    .split(',').map(value => value.trim()).filter(Boolean);
  return new Set([...BASE_SUPPORTED_CLIENTS, ...extra]);
}
const REQUEST_CREDENTIALS = new Set([
  'authorization', 'cookie', 'proxy-authorization', 'x-xai-token-auth',
  // Caller-identity headers. The pool replaces the account by swapping authorization +
  // x-xai-token-auth, so upstream must derive identity from the swapped token — the caller's
  // own identity headers are stripped. grok 0.2.103 adds x-grok-user-id alongside the older
  // x-userid; both are the caller's identity and are stripped for the same reason.
  'x-email', 'x-userid', 'x-teamid', 'x-grok-user-id',
]);
const OWNED_IDENTITY = new Set([
  'x-grok-pool-client-id', 'x-grok-pool-conversation-id',
  'x-grok-pool-parent-conversation-id', 'x-grok-pool-turn-id',
  'x-grok-pool-conversation-operation', 'x-grok-pool-client-version',
]);
const REQUEST_HOP_BY_HOP = new Set(['connection', 'content-length', 'host', 'proxy-connection', 'transfer-encoding', 'upgrade']);
const RESPONSE_REMOVED = new Set(['connection', 'content-encoding', 'content-length', 'proxy-authenticate', 'set-cookie', 'transfer-encoding', 'upgrade']);
const KNOWN_SAFE_REQUEST = new Set([
  'accept', 'accept-encoding', 'accept-language', 'cache-control', 'content-type', 'pragma',
  'sec-fetch-mode', 'traceparent', 'tracestate', 'user-agent',
  'x-grok-model-override', 'x-request-id',
  'x-compaction-at', 'x-grok-agent-id', 'x-grok-client-identifier', 'x-grok-client-version',
  'x-grok-conv-id', 'x-grok-req-id', 'x-grok-session-id', 'x-grok-turn-idx',
  // grok 0.2.103 additions. x-grok-client-mode is a client hint (e.g. "headless").
  // x-authenticateresponse is a per-request client value the CLI attaches for response
  // authentication; it is not a pool-owned credential, so it is forwarded verbatim like the
  // other correlation headers (listed here so it is not caught by the credential-like guard).
  'x-grok-client-mode', 'x-authenticateresponse',
  // grok 0.2.118 additions, observed on /responses.
  'x-compactions-remaining', 'x-grok-doom-loop-check',
]);
const CREDENTIAL_LIKE = /(?:auth|cookie|credential|secret|token|api[-_]?key|private[-_]?key)/i;
const EVENT_TYPES = new Set([
  'protocol.request.observed', 'protocol.attempt.started', 'protocol.response.headers',
  'protocol.stream.boundary', 'protocol.stream.completed', 'protocol.cancelled',
  'protocol.disconnected', 'protocol.error.normalized', 'protocol.compatibility.changed',
  'protocol.conversation.signal', 'protocol.usage.observed',
]);
const FORBIDDEN_EVENT_FIELD = /^(?:authorization|cookie|credential|prompt|responseBody|toolArguments?|toolResults?|accountId|refreshToken|accessToken|privateKey)$/i;

function assertSafeEventData(value) {
  if (Array.isArray(value)) {
    for (const child of value) assertSafeEventData(child);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_EVENT_FIELD.test(key)) throw new Error(`forbidden-protocol-event-field:${key}`);
      assertSafeEventData(child);
    }
  }
}

function lowerHeaders(headers = {}) {
  const entries = headers instanceof Headers ? [...headers.entries()] : Object.entries(headers);
  return entries.map(([name, value]) => [name.toLowerCase(), Array.isArray(value) ? value.join(', ') : String(value)]);
}

export function classifyProtocolRoute(rawUrl) {
  const url = new URL(rawUrl, 'http://protocol.local');
  let pathname = url.pathname;
  if (pathname === '/v1' || pathname.startsWith('/v1/')) pathname = pathname.slice(3) || '/';
  if (pathname === '/responses') return { group: 'model', routeClass: 'model' };
  if (/^\/(?:models|settings|user|feedback\/config|traces|billing)$/.test(pathname)
    || pathname.startsWith('/bundle/') || pathname.startsWith('/subagents/') || pathname.startsWith('/mcp/')
    || /^\/sessions\/[^/]+\/(?:signals|turn-deltas)$/.test(pathname)) {
    return { group: 'auxiliary', routeClass: 'model-auxiliary' };
  }
  throw new Error('unsupported-protocol-route');
}

// An unverified build is a fact to report, not a reason to refuse service. Rejecting it meant
// every CLI auto-update took the whole pool down — 400 protocol-incompatible on every request
// until someone edited this list or set an env var, with no signal saying why. The owner's CLI
// updated itself to 0.2.118 and the pool stopped serving it entirely.
//
// The protocol this pool speaks is the stable part (two credential headers, /responses, an SSE
// passthrough); a new CLI build is far more likely to work than not. So unverified versions are
// served and surfaced as `unverified` on the compatibility endpoint and in request events, where
// the operator can see them. GROK_POOL_REJECT_UNVERIFIED_CLIENTS=1 restores fail-closed.
export function compatibilityForClient(version) {
  if (version == null || version === 'unknown') {
    return Object.freeze({ status: 'unknown', action: 'warn-undetectable', reason: 'client-version-undetectable' });
  }
  if (supportedClients().has(version)) {
    return Object.freeze({ status: 'conditional', action: 'allow', reason: 'accepted-version-row' });
  }
  if (process.env.GROK_POOL_REJECT_UNVERIFIED_CLIENTS === '1') {
    return Object.freeze({ status: 'unsupported', action: 'reject', reason: 'client-version-unverified' });
  }
  return Object.freeze({ status: 'unverified', action: 'allow', reason: 'client-version-unverified' });
}

function eventId({ requestId, attemptId, eventType, sourceObservationId = null }) {
  const digest = crypto.createHash('sha256')
    .update([protocolContractVersion, requestId, attemptId ?? '-', eventType, sourceObservationId ?? crypto.randomUUID()].join('\0'))
    .digest('hex').slice(0, 32);
  return `evt_${digest}`;
}

export function createProtocolEvent({
  context, attemptId = null, eventType, compatibility, upstreamVersion = { value: 'unknown', source: 'unknown' },
  sourceObservationId = null, observedAt = new Date().toISOString(), data = {},
}) {
  validateRequestContext(context);
  if (!EVENT_TYPES.has(eventType)) throw new Error('invalid-protocol-event-type');
  if (attemptId !== null && !/^[0-9a-f-]{36}$/i.test(attemptId)) throw new Error('invalid-event-attemptId');
  if (!compatibility || !['conditional', 'unverified', 'unsupported', 'unknown'].includes(compatibility.status)) {
    throw new Error('invalid-event-compatibility');
  }
  assertSafeEventData(data);
  const event = {
    contractVersion: protocolContractVersion,
    eventId: eventId({ requestId: context.requestId, attemptId, eventType, sourceObservationId }),
    eventType,
    observedAt,
    requestId: context.requestId,
    attemptId,
    turnId: context.turnId,
    conversationId: context.conversationId,
    clientVersion: context.clientVersion,
    upstreamVersion,
    compatibility,
    data,
  };
  assertNoSecrets(JSON.stringify(event), 'protocol event');
  return Object.freeze(event);
}

// A header the pool has not seen before is not a reason to refuse the request. The CLI would
// have sent it straight to the same upstream without us, so forwarding it exposes nothing new,
// while rejecting it breaks every conversation until someone edits this file — which is exactly
// what grok 0.2.118 did by adding x-compactions-remaining and x-grok-doom-loop-check.
//
// Credential-like names are still refused: those are the ones that could leak an identity the
// pool is supposed to be replacing, and the pool owns that swap. Unlisted names are forwarded
// and reported on the request event so a new client build is visible rather than silent.
function acceptedRequestHeaders(headers, acceptedExtensions) {
  const forwarded = {};
  const removed = [];
  const unlisted = [];
  for (const [name, value] of lowerHeaders(headers)) {
    if (REQUEST_CREDENTIALS.has(name) || OWNED_IDENTITY.has(name) || REQUEST_HOP_BY_HOP.has(name)) {
      removed.push(name);
      continue;
    }
    if (KNOWN_SAFE_REQUEST.has(name) || acceptedExtensions.has(name)) {
      forwarded[name] = value;
      continue;
    }
    if (CREDENTIAL_LIKE.test(name)) throw new Error('rejected-credential-like-header');
    forwarded[name] = value;
    unlisted.push(name);
  }
  return { forwarded, removed: [...new Set(removed)].sort(), unlisted: [...new Set(unlisted)].sort() };
}

export function adaptProtocolRequest({
  context, attemptId, method, url: rawUrl, headers = {}, body,
  selectedCredential, acceptedExtensions = [], now = () => new Date().toISOString(),
}) {
  validateRequestContext(context);
  const route = classifyProtocolRoute(rawUrl);
  if (context.routeClass !== route.routeClass) throw new Error('request-route-class-mismatch');
  const compatibility = compatibilityForClient(context.clientVersion.value);
  if (compatibility.action === 'reject') throw new Error('unsupported-client-version');
  if (!selectedCredential?.authorization || !selectedCredential?.tokenAuth) throw new Error('missing-selected-credential');
  const accepted = new Set(acceptedExtensions.map(name => name.toLowerCase()));
  const { forwarded, removed, unlisted } = acceptedRequestHeaders(headers, accepted);
  forwarded.authorization = selectedCredential.authorization;
  forwarded['x-xai-token-auth'] = selectedCredential.tokenAuth;
  const url = new URL(rawUrl, 'http://protocol.local');
  const wire = {
    method,
    pathAndQuery: `${url.pathname}${url.search}`,
    headers: forwarded,
    body: body === undefined || body === null ? undefined : Buffer.from(body),
  };
  const requestEvent = createProtocolEvent({
    context, eventType: 'protocol.request.observed', compatibility, observedAt: now(),
    data: { method, path: url.pathname, queryNames: [...url.searchParams.keys()].sort(), routeGroup: route.group, bodyBytes: wire.body?.length ?? 0, removedHeaders: removed, unlistedHeaders: unlisted },
  });
  const attemptEvent = createProtocolEvent({
    context, attemptId, eventType: 'protocol.attempt.started', compatibility, observedAt: now(),
    data: { ordinal: 1, routeGroup: route.group },
  });
  const compatibilityEvent = createProtocolEvent({
    context, eventType: 'protocol.compatibility.changed', compatibility, observedAt: now(),
    data: { status: compatibility.status, action: compatibility.action, reason: compatibility.reason },
  });
  return { wire, compatibility, events: [compatibilityEvent, requestEvent, attemptEvent] };
}

function safeResponseHeaders(headers) {
  const forwarded = {};
  const removed = [];
  for (const [name, value] of lowerHeaders(headers)) {
    if (RESPONSE_REMOVED.has(name) || CREDENTIAL_LIKE.test(name)) removed.push(name);
    else forwarded[name] = value;
  }
  return { forwarded, removed: [...new Set(removed)].sort() };
}

export function normalizeProtocolError({ status = null, kind = null, outputBoundary = 'no-output' } = {}) {
  let errorClass;
  if (kind === 'timeout') errorClass = 'timeout';
  else if (kind === 'cancelled') errorClass = 'cancelled';
  else if (kind === 'disconnect') errorClass = 'transport-disconnect';
  else if (kind === 'malformed') errorClass = 'protocol-malformed';
  else if (status === 401) errorClass = 'authorization';
  else if (status === 403) errorClass = 'ownership-or-authorization';
  else if (status === 429) errorClass = 'rate-limit-or-exhaustion';
  else if (status >= 500) errorClass = 'upstream-server';
  else if (status >= 400) errorClass = 'upstream-client';
  else errorClass = 'unknown';
  return Object.freeze({ errorClass, status, outputBoundary, retryDecision: 'not-owned-by-m02' });
}

function usageObservation(body, observedAt) {
  let usage = null;
  try {
    const parsed = JSON.parse(body.toString('utf8'));
    usage = parsed?.usage ?? parsed?.response?.usage ?? null;
  } catch {}
  const definitions = [
    ['inputTokens', usage?.input_tokens], ['outputTokens', usage?.output_tokens],
    ['reasoningTokens', usage?.output_tokens_details?.reasoning_tokens ?? usage?.reasoning_tokens],
    ['cachedTokens', usage?.input_tokens_details?.cached_tokens ?? usage?.cached_tokens],
    ['totalTokens', usage?.total_tokens],
  ];
  const metrics = {};
  for (const [name, observedValue] of definitions) {
    const value = Number.isFinite(observedValue) ? observedValue : null;
    metrics[name] = { value, unit: 'tokens', source: value === null ? 'missing' : 'response-body', quality: value === null ? 'unknown' : 'authoritative', observedAt };
  }
  return metrics;
}

export function adaptNonStreamResponse({
  context, attemptId, status, headers = {}, body = Buffer.alloc(0),
  sourceObservationId, now = () => new Date().toISOString(), malformed = false,
}) {
  validateRequestContext(context);
  const compatibility = compatibilityForClient(context.clientVersion.value);
  const bodyBuffer = Buffer.from(body);
  const responseHeaders = safeResponseHeaders(headers);
  const observedAt = now();
  const events = [createProtocolEvent({
    context, attemptId, eventType: 'protocol.response.headers', compatibility, observedAt,
    data: { status, headerNames: Object.keys(responseHeaders.forwarded).sort(), removedHeaders: responseHeaders.removed, bodyBytes: bodyBuffer.length },
  })];
  const usage = usageObservation(bodyBuffer, observedAt);
  events.push(createProtocolEvent({
    context, attemptId, eventType: 'protocol.usage.observed', compatibility,
    sourceObservationId, observedAt, data: { sourceObservationId: sourceObservationId ?? 'unknown', metrics: usage },
  }));
  if (status >= 400 || malformed) {
    events.push(createProtocolEvent({
      context, attemptId, eventType: 'protocol.error.normalized', compatibility, observedAt,
      data: normalizeProtocolError({ status, kind: malformed ? 'malformed' : null }),
    }));
  }
  return { wire: { status, headers: responseHeaders.forwarded, body: bodyBuffer }, events, usage };
}
