import { Transform } from 'node:stream';

import {
  createEndpointRegistry, loadManagementContract, matchOperation, responseSchema,
  validateOperationRequest, validateSchema,
} from './contract.mjs';
import { correlationId, ManagementError, problemDocument, toManagementError } from './errors.mjs';
import { RequestProtection, validateMutationHeaders } from './protection.mjs';

const NAMESPACE = '/api/management/v1';
const MUTATIONS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function securityHeaders(correlation) {
  return {
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'cross-origin-resource-policy': 'same-origin',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'x-correlation-id': correlation,
  };
}

function send(response, status, body, correlation, { contentType = 'application/json', headers = {}, rawBody = false } = {}) {
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(rawBody ? String(body ?? '') : JSON.stringify(body));
  response.writeHead(status, { ...securityHeaders(correlation), 'content-type': `${contentType}; charset=utf-8`, 'content-length': bytes.length, ...headers });
  response.end(bytes);
}

// A full socket buffer parks the next write until it drains. If the client disconnects while
// it is parked, `drain` can never fire — the socket is gone — so waiting on it alone never
// returns, and every caller above it is stranded with it. The wait ends on whichever comes
// first: the buffer draining (true, keep writing) or the response going away (false, stop).
function drained(response) {
  return new Promise(resolve => {
    const settle = outcome => {
      response.off('drain', onDrain); response.off('close', onGone); response.off('error', onGone);
      resolve(outcome);
    };
    function onDrain() { settle(true); }
    function onGone() { settle(false); }
    response.once('drain', onDrain); response.once('close', onGone); response.once('error', onGone);
  });
}

async function sendStream(response, status, stream, correlation, { contentType = 'text/event-stream', headers = {}, afterResponse = null } = {}) {
  response.writeHead(status, {
    ...securityHeaders(correlation), 'content-type': `${contentType}; charset=utf-8`,
    'cache-control': 'no-store, no-transform', connection: 'keep-alive', ...headers,
  });
  response.flushHeaders?.();
  // Open the body before the first event. A subscription resumed at the newest
  // cursor sends nothing until the pool does something, and an EventSource that
  // waits for body bytes before reporting `open` (Safari) would show that quiet
  // stream as permanently connecting. Comment frames are ignored by every SSE
  // client, so this costs the event contract nothing.
  if (contentType === 'text/event-stream') response.write(': open\n\n');
  if (afterResponse) response.once('finish', afterResponse);
  const closeStream = () => stream?.close?.();
  response.once('close', closeStream);
  try {
    for await (const item of stream) {
      if (response.destroyed) break;
      const type = item?.kind === 'gap' ? 'stream.gap' : item?.eventType ?? 'resource.changed';
      const cursor = item?.cursor ?? item?.latestCursor ?? 0;
      const sequence = Number(cursor);
      const payload = JSON.stringify({
        version: 'v1', cursor: String(cursor), sequence: Number.isSafeInteger(sequence) ? sequence : 0,
        type, occurredAt: item?.observedAt ?? new Date().toISOString(),
        resource: item?.kind === 'gap' ? { kind: 'gap', reason: item.reason, latestCursor: item.latestCursor }
          : { kind: 'event', eventId: item?.eventId, correlation: item?.correlation, accountPseudonym: item?.accountPseudonym, data: item?.data ?? {} },
      });
      const frame = `${cursor == null ? '' : `id: ${cursor}\n`}data: ${payload}\n\n`;
      if (!response.write(frame) && !await drained(response)) break;
    }
    if (!response.destroyed) response.end();
  } finally { response.off('close', closeStream); stream?.close?.(); }
}

async function readBody(request, maxBytes) {
  const declared = Number(request.headers['content-length'] ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) throw new ManagementError('request-too-large', 'management request body exceeds the configured limit');
  const chunks = []; let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new ManagementError('request-too-large', 'management request body exceeds the configured limit');
    chunks.push(chunk);
  }
  if (!bytes) return undefined;
  if (!String(request.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) throw new ManagementError('invalid-content-type', 'management request body must use application/json');
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new ManagementError('invalid-request', 'management request body is not valid JSON', { fields: [{ path: 'body', code: 'invalid-json' }] }); }
}

function defaultHandlers({ contract, protection, runtime, productVersion }) {
  const registry = createEndpointRegistry(contract);
  return Object.freeze({
    getCompatibility: async () => ({
      status: 200,
      body: {
        apiVersion: 'v1', schemaVersion: contract.info.version, productVersion,
        status: 'supported', namespace: NAMESPACE,
        capabilities: { transport: 'executable', domainApis: 'pending' },
      },
    }),
    getProtection: async () => ({ status: 200, body: { ...protection.issue(), origin: protection.origin } }),
    getOpenApi: async () => ({ status: 200, body: contract }),
    getEndpointRegistry: async () => ({ status: 200, body: registry }),
    getTransportHealth: async () => ({
      status: 200,
      body: {
        status: runtime?.status?.().state === 'ready' ? 'healthy' : 'degraded',
        ready: runtime?.status?.().ready === true,
        transport: 'ready',
        activeRequests: runtime?.status?.().activeRequests ?? 0,
      },
    }),
  });
}

export function createManagementHandler({
  origin, runtime, config, contract = loadManagementContract(), protectionKey,
  handlers = {}, productVersion = '0.1.0', now = () => new Date(), auditSink = null,
} = {}) {
  const protection = new RequestProtection({ key: protectionKey, origin, now });
  const allHandlers = { ...defaultHandlers({ contract, protection, runtime, productVersion }), ...handlers };
  let active = 0;
  let activeStreams = 0;
  let rateWindowStarted = now().getTime();
  let rateWindowCount = 0;

  return async function managementHandler(request, response) {
    const requestCorrelationId = correlationId(request.headers['x-correlation-id']);
    const requestController = new AbortController();
    const timer = setTimeout(() => requestController.abort(new ManagementError('request-timeout', 'management request deadline elapsed')), config.requestTimeoutMs);
    const abort = () => requestController.abort(new ManagementError('request-cancelled', 'management client disconnected', { status: 499 }));
    request.once('aborted', abort);
    let admission = null;
    // Tracked separately from `admission`: the slot is taken before the runtime hands
    // one out, and runtime.admit() throws when the runtime is not ready — which used to
    // leave the slot counted and never returned. Eight of those and every management
    // request 429s for the life of the process, with nothing in flight to explain it.
    let admitted = false;
    let streaming = false;
    // The same 429 arrived a second way, and the finally block could not prevent it: an await
    // inside the try that never settles never reaches the finally at all. A `drain` on a
    // socket the client had already dropped did exactly that, one slot per disconnect,
    // permanently. So the release is also tied to the response ending — the slot comes back
    // when the client does, whatever the handler is still waiting on. Idempotent, so the
    // normal path through the finally and this backstop cannot double-count.
    const releaseSlots = () => {
      if (admitted) { admitted = false; active -= 1; }
      if (streaming) { streaming = false; activeStreams -= 1; }
    };
    response.once('close', releaseSlots);
    let matchedOperation = null;
    let mutation = false;
    let mutationContext = null;
    try {
      protection.assertLoopback(request);
      const url = new URL(request.url, origin);
      if (url.pathname.startsWith('/api/management/') && !url.pathname.startsWith(`${NAMESPACE}/`)) throw new ManagementError('unsupported-api-version', 'management API version is not supported');
      if (!url.pathname.startsWith(`${NAMESPACE}/`)) throw new ManagementError('route-not-found', 'route is outside the management API namespace');
      const relativePath = url.pathname.slice(NAMESPACE.length) || '/';
      const match = matchOperation(contract, relativePath, request.method);
      if (!match) throw new ManagementError('route-not-found', 'management endpoint does not exist');
      matchedOperation = match.operation;
      mutation = MUTATIONS.has(request.method);
      protection.assertOrigin(request, { mutation });
      const currentTime = now().getTime();
      if (currentTime - rateWindowStarted >= (config.managementRateWindowMs ?? 60_000)) { rateWindowStarted = currentTime; rateWindowCount = 0; }
      if (rateWindowCount >= (config.managementRateLimit ?? 600)) throw new ManagementError('management-rate-limited', 'management request rate limit reached', { details: { limit: config.managementRateLimit ?? 600 } });
      rateWindowCount += 1;
      if (active >= config.managementConcurrency) throw new ManagementError('management-overloaded', 'management concurrency limit reached', { details: { limit: config.managementConcurrency } });
      active += 1;
      admitted = true;
      admission = runtime?.admit?.({ routeClass: 'management', signal: requestController.signal }) ?? { id: requestCorrelationId, signal: requestController.signal, finish() {} };
      const body = await readBody(request, config.managementBodyBytes);
      if (mutation) {
        const headers = validateMutationHeaders(request);
        const token = protection.verifyMutation(request);
        mutationContext = Object.freeze({ ...headers, tokenNonce: token.nonce, correlationId: requestCorrelationId, admissionId: admission.id, routeClass: 'management' });
        await auditSink?.(Object.freeze({ operationId: match.operation.operationId, outcome: 'attempted', ...mutationContext }));
      }
      validateOperationRequest(contract, match, request, url, body);
      const handler = allHandlers[match.operation.operationId];
      if (!handler) throw new ManagementError('endpoint-not-executable', 'domain endpoint is not executable until its owning M10 task runs', { details: { implementationTask: match.operation['x-implementation-task'] } });
      const result = await handler(Object.freeze({ request, url, body, pathParameters: match.pathParameters, correlationId: requestCorrelationId, mutationContext, signal: admission.signal }));
      const status = result?.status ?? 200;
      const responseBody = result?.body ?? null;
      const schema = responseSchema(contract, match.operation, status, result?.contentType ?? 'application/json');
      const fields = schema && !result?.stream ? validateSchema(contract, schema, responseBody, 'response') : [];
      if (fields.length) throw new ManagementError('response-schema-violation', 'management handler response violates the canonical contract', { status: 500, fields });
      if (mutationContext) await auditSink?.(Object.freeze({ operationId: match.operation.operationId, outcome: 'committed', ...mutationContext }));
      if (result?.stream) {
        // A stream is not a request. It lives as long as the operator leaves the page open,
        // so holding a slot from a limiter sized for calls that finish in milliseconds means
        // `managementConcurrency` open tabs lock out every other management call — the same
        // 429, just with the connections still alive to explain it. Streams are counted
        // separately and far more generously, and the request deadline stops applying: a
        // subscription that outlives requestTimeoutMs is doing its job, not hanging.
        const streamLimit = config.managementStreamConcurrency ?? 32;
        if (activeStreams >= streamLimit) throw new ManagementError('management-overloaded', 'management stream concurrency limit reached', { details: { limit: streamLimit } });
        activeStreams += 1;
        streaming = true;
        clearTimeout(timer);
        if (admitted) { admitted = false; active -= 1; }
        await sendStream(response, status, result.stream, requestCorrelationId, result);
      } else {
        if (result?.afterResponse) response.once('finish', result.afterResponse);
        send(response, status, responseBody, requestCorrelationId, result);
      }
    } catch (caught) {
      const error = requestController.signal.aborted && requestController.signal.reason ? toManagementError(requestController.signal.reason) : toManagementError(caught);
      if (mutation && matchedOperation && auditSink) {
        try {
          await auditSink(Object.freeze({
            operationId: matchedOperation.operationId, outcome: 'rejected', correlationId: requestCorrelationId,
            actor: mutationContext?.actor ?? 'unknown', code: error.code,
          }));
        } catch {}
      }
      if (!response.headersSent) send(response, error.status, problemDocument(error, requestCorrelationId), requestCorrelationId, { contentType: 'application/problem+json', headers: error.status === 405 && error.details.allowed ? { allow: error.details.allowed.join(', ') } : {} });
      else response.destroy();
    } finally {
      clearTimeout(timer); request.off('aborted', abort); response.off('close', releaseSlots);
      // Return the slots before finish(): a throw out of finish() must not strand them.
      releaseSlots();
      admission?.finish?.();
    }
  };
}

export function contentFreeBodyMeter(limit) {
  let bytes = 0;
  return new Transform({ transform(chunk, _encoding, callback) { bytes += chunk.length; callback(bytes > limit ? new ManagementError('request-too-large', 'request exceeds limit') : null, chunk); } });
}

export function attachManagementClientError(server) {
  server.on('clientError', (_error, socket) => {
    if (!socket.writable) return;
    const requestCorrelationId = correlationId();
    const body = JSON.stringify(problemDocument(new ManagementError('invalid-request', 'management HTTP request is malformed', { status: 400 }), requestCorrelationId));
    socket.end([
      'HTTP/1.1 400 Bad Request', 'Connection: close', 'Cache-Control: no-store',
      'Content-Type: application/problem+json; charset=utf-8', 'X-Content-Type-Options: nosniff',
      `X-Correlation-Id: ${requestCorrelationId}`, `Content-Length: ${Buffer.byteLength(body)}`, '', body,
    ].join('\r\n'));
  });
  return server;
}
