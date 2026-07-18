import crypto from 'node:crypto';

export const requestContextVersion = 'grok-pool-request-context/v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROUTE_CLASSES = new Set(['model', 'model-auxiliary', 'management']);

function identity(value, field) {
  if (value === 'unknown') return value;
  if (value === 'default' || !UUID.test(value)) throw new Error(`invalid-${field}`);
  return value.toLowerCase();
}

export function createRequestContext({
  requestId = crypto.randomUUID(),
  turnId = 'unknown',
  conversationId = 'unknown',
  routeClass,
  clientVersion = { value: 'unknown', source: 'unknown' },
  signal = new AbortController().signal,
  now = () => Date.now(),
  timeoutMs = 120_000,
} = {}) {
  if (!UUID.test(requestId)) throw new Error('invalid-requestId');
  if (!ROUTE_CLASSES.has(routeClass)) throw new Error('invalid-routeClass');
  if (!(signal instanceof AbortSignal)) throw new Error('invalid-signal');
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('invalid-timeoutMs');
  if (!clientVersion || typeof clientVersion.value !== 'string' || typeof clientVersion.source !== 'string') {
    throw new Error('invalid-clientVersion');
  }
  const received = now();
  const context = {
    contractVersion: requestContextVersion,
    requestId: requestId.toLowerCase(),
    turnId: identity(turnId, 'turnId'),
    conversationId: identity(conversationId, 'conversationId'),
    routeClass,
    receivedAt: new Date(received).toISOString(),
    deadlineAt: new Date(received + timeoutMs).toISOString(),
    clientVersion: Object.freeze({ value: clientVersion.value, source: clientVersion.source }),
    signal,
  };
  return Object.freeze(context);
}

export function createAttemptContext(requestContext, { attemptId = crypto.randomUUID(), ordinal = 1 } = {}) {
  validateRequestContext(requestContext);
  if (!UUID.test(attemptId)) throw new Error('invalid-attemptId');
  if (!Number.isSafeInteger(ordinal) || ordinal < 1) throw new Error('invalid-attemptOrdinal');
  return Object.freeze({ request: requestContext, attemptId: attemptId.toLowerCase(), ordinal });
}

export function validateRequestContext(context) {
  if (!context || context.contractVersion !== requestContextVersion) throw new Error('unsupported-request-context');
  if (!UUID.test(context.requestId)) throw new Error('invalid-requestId');
  identity(context.turnId, 'turnId');
  identity(context.conversationId, 'conversationId');
  if (!ROUTE_CLASSES.has(context.routeClass)) throw new Error('invalid-routeClass');
  if (!(context.signal instanceof AbortSignal)) throw new Error('invalid-signal');
  if (!(Date.parse(context.deadlineAt) > Date.parse(context.receivedAt))) throw new Error('invalid-deadline');
  return context;
}
