import crypto from 'node:crypto';

import { normalizeProtocolError, adaptProtocolRequest } from '../protocol/adapter.mjs';
import { createConversationRequest } from '../protocol/conversation.mjs';
import { transportProtocolResponse } from '../protocol/transport.mjs';
import { usageObservationEvent } from '../accounting/observability.mjs';
import { createOperationalEvent, normalizeProtocolEvent } from '../observability/events.mjs';
import { decideRecovery } from '../recovery/decision-engine.mjs';
import { classifyRuntimeRoute, routeLimits } from './routing.mjs';

export const assembledGatewayContractVersion = 'grok-pool-assembled-gateway/v1';

export class GatewayError extends Error {
  constructor(code, message, { status = 500, details = {} } = {}) {
    super(message);
    this.name = 'GatewayError';
    this.code = code;
    this.status = status;
    this.details = Object.freeze({ ...details });
  }
}

const errorStatus = Object.freeze({
  'route-not-found': 404,
  'header-limit-exceeded': 431,
  'body-limit-exceeded': 413,
  'invalid-conversation-identity': 400,
  'protocol-incompatible': 400,
  'conversation-turn-active': 409,
  'no-eligible-account': 503,
  'bound-account-missing': 503,
  'session-owner-unavailable': 503,
  'admission-timeout': 503,
  'admission-cancelled': 499,
  'scheduler-overloaded': 503,
  'credential-not-found': 503,
  'access-token-expired': 503,
  'admission-closed': 503,
});

function typed(error, fallback = 'gateway-failure') {
  if (error instanceof GatewayError) return error;
  const code = typeof error?.code === 'string' ? error.code : fallback;
  return new GatewayError(code, 'request could not be completed', { status: errorStatus[code] ?? 500 });
}

function protocolPath(rawUrl) {
  const url = new URL(rawUrl, 'http://gateway.local');
  if (url.pathname === '/v1' || url.pathname.startsWith('/v1/')) url.pathname = url.pathname.slice(3) || '/';
  return `${url.pathname}${url.search}`;
}

function headerBytes(request) {
  if (Array.isArray(request.rawHeaders)) return request.rawHeaders.reduce((sum, value) => sum + Buffer.byteLength(String(value)) + 2, 0);
  return Object.entries(request.headers ?? {}).reduce((sum, [name, value]) => sum + Buffer.byteLength(name) + Buffer.byteLength(Array.isArray(value) ? value.join(',') : String(value)) + 4, 0);
}

async function boundedBody(request, limit, signal) {
  if (['GET', 'HEAD'].includes(request.method ?? 'GET')) return undefined;
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    if (signal.aborted) throw new GatewayError('admission-cancelled', 'request was cancelled', { status: 499 });
    bytes += chunk.length;
    if (bytes > limit) throw new GatewayError('body-limit-exceeded', 'request body is too large', { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

function writeError(response, error, requestId = null) {
  if (response.headersSent || response.destroyed) return;
  const body = JSON.stringify({ error: { code: error.code, requestId } });
  response.writeHead(error.status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store' });
  response.end(body);
}

function failureClass(result) {
  if (result.outcome === 'cancelled') return 'cancellation';
  if (result.outcome === 'client-disconnected') return 'client-disconnect';
  if (result.outcome?.includes('timeout')) return 'timeout';
  if (result.outcome) return 'network';
  const normalized = normalizeProtocolError({ status: result.status, kind: result.malformed ? 'malformed' : null, outputBoundary: result.outputBoundary });
  return ({
    authorization: 'authorization',
    'ownership-or-authorization': 'ownership',
    'rate-limit-or-exhaustion': 'rate-limit-or-exhaustion',
    'upstream-server': 'upstream-server',
    'protocol-malformed': 'malformed-stream',
  })[normalized.errorClass] ?? (result.status >= 400 ? 'upstream-server' : null);
}

function allAccounts(store) {
  const accounts = [];
  let afterId = '';
  while (true) {
    const page = store.listAccounts({ afterId, limit: 1000 });
    accounts.push(...page);
    if (page.length < 1000) break;
    afterId = page.at(-1).id;
  }
  return accounts;
}

export function defaultSchedulerInputs(store, { perAccountLimit = 4 } = {}) {
  return allAccounts(store).map(account => ({
    account,
    capabilities: [],
    capacity: { capacityClass: 'unknown', quality: 'unknown', freshness: 'unknown' },
    active: store.schedulerActiveCount(account.id),
    limit: perAccountLimit,
    recoveryEligible: false,
  }));
}

export class AssembledRequestGateway {
  constructor({
    runtime, store, sessionService, schedulerService, credentialVault, upstreamBaseUrl,
    config = runtime?.config, schedulerInputs = () => defaultSchedulerInputs(store, { perAccountLimit: schedulerService?.perAccountLimit }),
    eventIngestor = null, accountPseudonymizer = null, accountingLedger = null, fetchImpl = fetch,
    tokenAuth = 'xai-grok-cli', now = () => new Date(), maxFrameBytes = 1024 * 1024,
    credentialRefresher = null,
    quotaCollector = null,
  } = {}) {
    if (!runtime || !store || !sessionService || !schedulerService || !credentialVault || !config || typeof upstreamBaseUrl !== 'string') {
      throw new GatewayError('gateway-config-invalid', 'gateway dependencies are incomplete');
    }
    this.runtime = runtime;
    this.store = store;
    this.sessions = sessionService;
    this.scheduler = schedulerService;
    this.vault = credentialVault;
    this.upstreamBaseUrl = upstreamBaseUrl.replace(/\/$/, '');
    this.config = config;
    this.schedulerInputs = schedulerInputs;
    this.eventIngestor = eventIngestor;
    this.accountPseudonymizer = accountPseudonymizer;
    this.accountingLedger = accountingLedger;
    this.fetchImpl = fetchImpl;
    this.tokenAuth = tokenAuth;
    this.now = now;
    this.maxFrameBytes = maxFrameBytes;
    this.credentialRefresher = credentialRefresher;
    this.quotaCollector = quotaCollector;
  }

  // Access tokens are short-lived (~15 min); the stored one is routinely stale by the time a
  // request arrives. When the vault reports it expired, refresh through the OAuth service (the
  // call is deduplicated and transactional there) and retry once before failing the request.
  async #withAccessToken(accountId, operation) {
    try {
      return await this.vault.withAccessToken(accountId, operation);
    } catch (error) {
      if (error?.code !== 'access-token-expired' || !this.credentialRefresher) throw error;
      await this.credentialRefresher(accountId);
      return this.vault.withAccessToken(accountId, operation);
    }
  }

  // Stateless auxiliary passthrough (/models, /settings, /user, /feedback/config). These are
  // pre-flight config/user GETs that precede any /responses turn, so they cannot be attached to a
  // conversation turn. We select an eligible account through the scheduler policy WITHOUT claiming
  // an admission slot or creating a binding, swap the two credential headers, and stream the real
  // upstream response straight back. Because no request/turn/attempt rows exist, protocol events
  // are not ingested (they would violate the events table's foreign keys) — this path is
  // deliberately observability-light. Scheduler health is still recorded so a bad credential on
  // an account cools it off just as the model path would.
  async #handleStatelessAuxiliary({ request, response, conversation, body, path, runtimeAdmission, limits, started, pinnedAccountId = null }) {
    const selection = this.scheduler.selectStateless({
      inputs: await this.schedulerInputs({ context: conversation.context, identity: conversation.identity }),
      pinnedAccountId,
    });
    const attemptId = crypto.randomUUID();
    let result;
    await this.#withAccessToken(selection.accountId, async accessToken => {
      let adapted;
      try {
        adapted = adaptProtocolRequest({
          context: conversation.context, attemptId, method: request.method, url: path,
          headers: request.headers, body,
          selectedCredential: { authorization: `Bearer ${accessToken}`, tokenAuth: this.tokenAuth },
          now: () => this.now().toISOString(),
        });
      } catch (cause) {
        // Carry the adapter's reason. Swallowing it is why a rejected header reached the CLI as a
        // bare "unknown error", with nothing in the record naming the header responsible.
        throw new GatewayError('protocol-incompatible', `protocol request is incompatible: ${cause?.message ?? 'unknown'}`, { status: 400, details: { reason: cause?.message ?? 'unknown' } });
      }
      result = await transportProtocolResponse({
        target: `${this.upstreamBaseUrl}${adapted.wire.pathAndQuery}`,
        method: adapted.wire.method,
        headers: adapted.wire.headers,
        body: adapted.wire.body,
        downstream: response,
        clientRequest: request,
        requestSignal: runtimeAdmission.signal,
        fetchImpl: this.fetchImpl,
        requestTimeoutMs: limits.requestTimeoutMs,
        idleTimeoutMs: this.config.idleStreamTimeoutMs,
        maxFrameBytes: this.maxFrameBytes,
        now: () => this.now().toISOString(),
      });
    });
    const failed = Boolean(result.outcome || result.status >= 400 || result.malformed);
    try {
      if (!failed) this.scheduler.recordSuccess(selection.accountId);
      else {
        const classification = failureClass(result);
        if (['authorization', 'rate-limit-or-exhaustion', 'upstream-server', 'network', 'timeout'].includes(classification)) this.scheduler.recordFailure(selection.accountId, classification);
      }
    } catch {}
    return Object.freeze({ contractVersion: assembledGatewayContractVersion, requestId: conversation.context.requestId, attemptId, accountId: selection.accountId, result, durationMs: this.now().getTime() - started });
  }

  handle = async (request, response) => {
    const started = this.now().getTime();
    const requestController = new AbortController();
    const abortFromClient = () => requestController.abort(new GatewayError('admission-cancelled', 'client disconnected', { status: 499 }));
    request.once('aborted', abortFromClient);
    const requestTimer = setTimeout(() => {
      const error = new GatewayError('request-timeout', 'request deadline elapsed', { status: 504 });
      requestController.abort(error);
      if (!request.complete && !request.destroyed) request.destroy(error);
    }, this.config.requestTimeoutMs);
    let runtimeAdmission = null;
    let schedulerAdmission = null;
    let conversation = null;
    let attemptId = null;
    let requestCreated = false;
    let turnStarted = false;
    let sequence = 0;
    try {
      const url = new URL(request.url, 'http://gateway.local');
      const route = classifyRuntimeRoute(url.pathname);
      if (route.routeClass === 'management') throw new GatewayError('route-not-found', 'management route is outside this gateway', { status: 404 });
      const limits = routeLimits(this.config, route);
      if (headerBytes(request) > limits.headerBytes) throw new GatewayError('header-limit-exceeded', 'request headers are too large', { status: 431 });
      runtimeAdmission = this.runtime.admit({ routeClass: route.routeClass, signal: requestController.signal });
      const body = await boundedBody(request, limits.bodyBytes, runtimeAdmission.signal);
      const path = protocolPath(request.url);
      // Native (wrapper-less) identity inputs: conversation affinity comes from the CLI's own
      // headers; turn-scoped auxiliary requests name their conversation in the path (the CLI's
      // session id equals its conversation id) and attach to that conversation's latest turn.
      const native = { hasConversation: id => Boolean(this.sessions.history(id)) };
      // A session-scoped auxiliary path names its conversation (the CLI's session id is its
      // conversation id). That is all these routes need: the id resolves the account that owns
      // the upstream session. They no longer attach to a turn — they are not turns.
      if (route.auxScope === 'turn-scoped') {
        const sessionId = path.match(/^\/sessions\/([0-9a-f-]{36})\//i)?.[1]?.toLowerCase() ?? null;
        if (sessionId) native.conversationIdOverride = sessionId;
      }
      try {
        conversation = createConversationRequest({ headers: request.headers, requestId: runtimeAdmission.id, routeClass: route.routeClass, signal: runtimeAdmission.signal, now: () => started, timeoutMs: limits.requestTimeoutMs, native });
      } catch (error) {
        throw new GatewayError(error?.message === 'unsupported-client-version' ? 'protocol-incompatible' : 'invalid-conversation-identity', 'conversation identity is invalid', { status: 400 });
      }
      if (route.routeClass === 'model-auxiliary' || conversation.identity.ephemeral) {
        // Auxiliary passthrough: select an account, swap credentials, forward, stream back. No
        // turn, attempt, admission, recovery decision or event is persisted.
        //
        // Only /responses is a conversation. Everything else the CLI issues — config and user
        // GETs, telemetry, and the once-a-minute /sessions/{id}/signals post — is plumbing. On
        // the owner's real pool that plumbing was 97% of all recorded requests at ~12 events
        // each, which is what grew the database to 115 MB to serve 191 actual model requests,
        // and it dominated the error rate with failures that mean nothing to a conversation
        // (a signals poll the client abandons is not a failed turn). It also demanded an
        // accepted turn and answered 409 when it had none.
        //
        // Session-scoped routes stay pinned to the account that owns the upstream session
        // resource, which answers 403 for every other account. That pin is the one piece of
        // conversation state auxiliary traffic still needs, and it reads from the model-route
        // attempt ledger, so it survives auxiliary requests no longer being recorded.
        // The CLI's identity-less warmup /responses takes this path too: it belongs to no
        // conversation, so it is forwarded rather than persisted.
        const pinnedAccountId = route.auxScope === 'turn-scoped' && !conversation.identity.ephemeral
          ? this.store.conversationUpstreamOwner(conversation.identity.conversationId)
          : null;
        return await this.#handleStatelessAuxiliary({ request, response, conversation, body, path, runtimeAdmission, limits, started, pinnedAccountId });
      }
      // Only /responses reaches here: it is the conversation, and it alone gets a turn, an
      // admission slot, a persisted attempt, usage accounting and recovery.
      const existing = this.sessions.history(conversation.identity.conversationId);
      this.sessions.begin({
        clientId: conversation.identity.clientId,
        conversationId: conversation.identity.conversationId,
        turnId: conversation.identity.turnId,
        operation: conversation.identity.operation,
        parentConversationId: conversation.identity.parentConversationId,
        contextQuality: 'complete-cumulative-text-no-compaction',
        ownershipQuality: existing?.conversation.ownership_quality ?? 'observed-account-bound',
      });
      turnStarted = true;

      schedulerAdmission = this.scheduler.admit({
        conversationId: conversation.identity.conversationId,
        requestKey: conversation.context.requestId,
        inputs: await this.schedulerInputs({ context: conversation.context, identity: conversation.identity }),
      });
      const activeAdmission = schedulerAdmission.admission.state === 'active'
        ? schedulerAdmission.admission
        : await this.scheduler.awaitAdmission(schedulerAdmission.admission.id, { signal: runtimeAdmission.signal });
      attemptId = crypto.randomUUID();
      this.store.transaction(store => {
        store.createRequest({ id: conversation.context.requestId, turnId: conversation.identity.turnId, routeClass: route.routeClass, at: this.now().toISOString() });
        store.createAttempt({ id: attemptId, requestId: conversation.context.requestId, accountId: activeAdmission.account_id, ordinal: 1, outputBoundary: 'no-output', sideEffectState: 'none', at: this.now().toISOString() });
      });
      requestCreated = true;

      const ingest = event => {
        if (!this.eventIngestor) return;
        const accountPseudonym = this.accountPseudonymizer?.forAccount(activeAdmission.account_id) ?? null;
        this.eventIngestor.ingest(normalizeProtocolEvent(event, { sequence: sequence++, accountPseudonym }));
      };
      const emitOperational = ({ eventType, producer, sourceObservationId, data, account = true }) => {
        if (!this.eventIngestor) return;
        this.eventIngestor.ingest(createOperationalEvent({
          eventType, producer, sourceObservationId, sequence: sequence++, observedAt: this.now().toISOString(),
          requestId: conversation.context.requestId, turnId: conversation.identity.turnId,
          conversationId: conversation.identity.conversationId,
          accountPseudonym: account && this.accountPseudonymizer ? this.accountPseudonymizer.forAccount(activeAdmission.account_id) : null,
          data,
        }));
      };
      emitOperational({ eventType: 'runtime.request.admitted', producer: 'M01', sourceObservationId: `gateway-admitted:${conversation.context.requestId}`, account: false, data: { routeClass: route.routeClass, deadlineAt: conversation.context.deadlineAt, clientVersion: conversation.context.clientVersion.value } });
      const lifecycle = this.sessions.history(conversation.identity.conversationId).conversation;
      // Keyed on the request, not the turn: grok 0.2.103's agent loop makes several requests
      // (multiple /responses plus turn-scoped auxiliary) under one wrapper turn id, and each
      // observes the lifecycle. A turn-keyed observation id would collide on the second request.
      emitOperational({ eventType: 'conversation.lifecycle.changed', producer: 'M05', sourceObservationId: `gateway-conversation:${conversation.context.requestId}`, account: false, data: { operation: conversation.identity.operation, previousState: existing?.conversation.lifecycle_state ?? null, newState: lifecycle.lifecycle_state, contextQuality: lifecycle.context_quality, ownershipQuality: lifecycle.ownership_quality, version: lifecycle.version } });
      emitOperational({ eventType: 'scheduler.candidates.built', producer: 'M04', sourceObservationId: `gateway-candidates:${schedulerAdmission.admission.id}`, data: { candidateCount: schedulerAdmission.decision.candidates.length, excludedCount: schedulerAdmission.decision.exclusions.length, policyVersion: schedulerAdmission.decision.policyVersion } });
      emitOperational({ eventType: 'scheduler.selection.made', producer: 'M04', sourceObservationId: `gateway-selection:${schedulerAdmission.admission.id}`, data: { reasonCode: schedulerAdmission.decision.reasonCode, policyVersion: schedulerAdmission.decision.policyVersion, candidateCount: schedulerAdmission.decision.candidates.length } });
      const binding = this.store.getBinding(conversation.identity.conversationId);
      emitOperational({ eventType: 'scheduler.binding.changed', producer: 'M04', sourceObservationId: `gateway-binding:${schedulerAdmission.admission.id}`, data: { state: binding.state, reasonCode: schedulerAdmission.bindingCreated ? 'first-assignment' : 'durable-affinity', version: binding.version } });
      ingest(conversation.event);
      let result;
      let upstreamResponseHeaders = null;
      await this.#withAccessToken(activeAdmission.account_id, async accessToken => {
        let adapted;
        try {
          adapted = adaptProtocolRequest({
            context: conversation.context, attemptId, method: request.method, url: path,
            headers: request.headers, body,
            selectedCredential: { authorization: `Bearer ${accessToken}`, tokenAuth: this.tokenAuth },
            now: () => this.now().toISOString(),
          });
        } catch (cause) {
          // Carry the adapter's reason. Swallowing it is why a rejected header reached the CLI as a
          // bare "unknown error", with nothing in the record naming the header responsible.
          throw new GatewayError('protocol-incompatible', `protocol request is incompatible: ${cause?.message ?? 'unknown'}`, { status: 400, details: { reason: cause?.message ?? 'unknown' } });
        }
        for (const event of adapted.events) ingest(event);
        result = await transportProtocolResponse({
          target: `${this.upstreamBaseUrl}${adapted.wire.pathAndQuery}`,
          method: adapted.wire.method,
          headers: adapted.wire.headers,
          body: adapted.wire.body,
          downstream: response,
          clientRequest: request,
          requestSignal: runtimeAdmission.signal,
          context: conversation.context,
          attemptId,
          eventSink: ingest,
          fetchImpl: this.fetchImpl,
          requestTimeoutMs: limits.requestTimeoutMs,
          idleTimeoutMs: this.config.idleStreamTimeoutMs,
          maxFrameBytes: this.maxFrameBytes,
          onHeaders: headers => { upstreamResponseHeaders = headers; },
          now: () => this.now().toISOString(),
        });
      });
      const failed = Boolean(result.outcome || result.status >= 400 || result.malformed || result.duplicateTerminal);
      const classification = failureClass(result);
      const sideEffectState = result.outputBoundary === 'side-effect' ? 'observed' : 'none';
      this.store.transaction(store => {
        store.completeAttempt(attemptId, { state: failed ? (classification === 'cancellation' ? 'cancelled' : 'failed') : 'completed', failureClass: classification, outputBoundary: result.outputBoundary, sideEffectState, at: this.now().toISOString() });
        store.transitionRequest(conversation.context.requestId, 'admitted', failed ? (classification === 'cancellation' ? 'cancelled' : 'failed') : 'completed', this.now().toISOString());
      });
      if (result.usage && this.accountingLedger) {
        const usage = this.accountingLedger.ingestUsage({
          sourceObservationId: `gateway:${conversation.context.requestId}:${attemptId}`,
          attemptId,
          tokens: result.usage,
          source: 'protocol-sse',
          quality: 'authoritative',
          freshness: 'fresh',
          observedAt: this.now().toISOString(),
        });
        for (const row of usage.rows) {
          this.sessions.linkUsage({ conversationId: conversation.identity.conversationId, usageObservationId: row.id });
          if (this.eventIngestor && this.accountPseudonymizer) this.eventIngestor.ingest(usageObservationEvent(this.store.getUsageObservation(row.id), { sequence: sequence++, pseudonymizer: this.accountPseudonymizer }));
        }
      }
      // M07-T03: response-scoped rate-limit header ingestion (E03/V03 allowlist only).
      // Never blocks or alters the request path, and never feeds scheduler failure state.
      if (this.quotaCollector && upstreamResponseHeaders) {
        try {
          this.quotaCollector.ingestResponseHeaders({
            accountId: activeAdmission.account_id,
            headers: upstreamResponseHeaders,
            correlationId: `${conversation.context.requestId}:${attemptId}`,
            observedAt: this.now().toISOString(),
          });
        } catch {}
      }
      if (turnStarted) this.sessions.complete({ turnId: conversation.identity.turnId, outcome: failed ? (classification === 'cancellation' ? 'cancelled' : 'failed') : 'completed' });
      if (failed) {
        const history = this.sessions.history(conversation.identity.conversationId);
        result.recovery = decideRecovery({
          failureClass: classification,
          outputBoundary: result.outputBoundary,
          replaySafety: 'unknown',
          contextQuality: history.conversation.context_quality,
          ownershipQuality: history.conversation.ownership_quality,
          sideEffectState,
          attemptCount: 1,
          maxAttempts: 2,
          sourceEligible: true,
          targetEligible: false,
          probeEligible: false,
        });
        emitOperational({ eventType: 'recovery.decision.made', producer: 'M06', sourceObservationId: `gateway-recovery:${attemptId}`, data: { outcome: result.recovery.action, reasonCode: result.recovery.reasonCode, policyVersion: result.recovery.contractVersion, inputQuality: result.recovery.replaySafety === 'proven-safe' ? 'complete' : 'unknown' } });
        if (['authorization', 'rate-limit-or-exhaustion', 'upstream-server', 'network', 'timeout'].includes(classification)) this.scheduler.recordFailure(activeAdmission.account_id, classification);
      } else this.scheduler.recordSuccess(activeAdmission.account_id);
      emitOperational({ eventType: 'runtime.request.completed', producer: 'M01', sourceObservationId: `gateway-completed:${conversation.context.requestId}`, account: false, data: { outcome: failed ? 'failed' : 'completed', status: result.status, durationMs: this.now().getTime() - started } });
      return Object.freeze({ contractVersion: assembledGatewayContractVersion, requestId: conversation.context.requestId, attemptId, accountId: activeAdmission.account_id, result, durationMs: this.now().getTime() - started });
    } catch (rawError) {
      const error = typed(rawError instanceof GatewayError ? rawError : requestController.signal.aborted ? requestController.signal.reason : rawError);
      if (requestCreated && attemptId) {
        try {
          this.store.transaction(store => {
            store.completeAttempt(attemptId, { state: 'failed', failureClass: error.code, outputBoundary: 'no-output', sideEffectState: 'none', at: this.now().toISOString() });
            store.transitionRequest(conversation.context.requestId, 'admitted', 'failed', this.now().toISOString());
          });
        } catch {}
      }
      if (turnStarted) {
        try { this.sessions.complete({ turnId: conversation.identity.turnId, outcome: error.code === 'admission-cancelled' ? 'cancelled' : 'failed' }); } catch {}
      }
      writeError(response, error, conversation?.context.requestId ?? runtimeAdmission?.id ?? null);
      return Object.freeze({ contractVersion: assembledGatewayContractVersion, error: Object.freeze({ code: error.code, status: error.status }), requestId: conversation?.context.requestId ?? runtimeAdmission?.id ?? null });
    } finally {
      if (schedulerAdmission?.admission && ['active', 'queued'].includes(this.store.getSchedulerAdmission(schedulerAdmission.admission.id)?.state)) {
        try { this.scheduler.release(schedulerAdmission.admission.id); } catch {}
      }
      runtimeAdmission?.finish();
      clearTimeout(requestTimer);
      request.off('aborted', abortFromClient);
    }
  };
}
