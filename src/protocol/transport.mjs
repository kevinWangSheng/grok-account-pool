import { compatibilityForClient, createProtocolEvent, normalizeProtocolError } from './adapter.mjs';

const REMOVED_RESPONSE_HEADERS = new Set(['connection', 'content-encoding', 'content-length', 'proxy-authenticate', 'set-cookie', 'transfer-encoding', 'upgrade']);

function responseHeaders(upstreamHeaders) {
  const result = {};
  upstreamHeaders.forEach((value, name) => {
    if (!REMOVED_RESPONSE_HEADERS.has(name.toLowerCase())) result[name] = value;
  });
  return result;
}

export class StreamBoundaryTracker {
  #decoder = new TextDecoder();
  #pending = '';
  #maxFrameBytes;
  #content = false;
  #sideEffect = false;
  #terminal = 0;
  #doneMarkers = 0;
  #malformed = false;
  #eventNames = new Set();
  #usage = null;

  constructor({ maxFrameBytes = 1024 * 1024 } = {}) { this.#maxFrameBytes = maxFrameBytes; }

  observe(chunk) {
    this.#pending += this.#decoder.decode(chunk, { stream: true });
    if (Buffer.byteLength(this.#pending) > this.#maxFrameBytes) throw new Error('sse-frame-too-large');
    const frames = this.#pending.split(/\r?\n\r?\n/);
    this.#pending = frames.pop();
    for (const frame of frames) this.#observeFrame(frame);
  }

  finish() {
    this.#pending += this.#decoder.decode();
    if (this.#pending.trim()) { this.#malformed = true; this.#observeFrame(this.#pending); }
    this.#pending = '';
    return this.summary();
  }

  #observeFrame(frame) {
    const eventName = frame.split(/\r?\n/).find(line => line.startsWith('event:'))?.slice(6).trim();
    if (eventName) this.#eventNames.add(eventName);
    const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
    if (!data) { if (frame.trim()) this.#malformed = true; return; }
    if (data === '[DONE]') { this.#doneMarkers += 1; return; }
    try {
      const parsed = JSON.parse(data);
      const type = typeof parsed?.type === 'string' ? parsed.type : null;
      if (type) this.#eventNames.add(type);
      if (type && /(?:tool|function_call)/i.test(type)) this.#sideEffect = true;
      if (type && /(?:output_text\.delta|content\.delta|text\.delta)/i.test(type)) this.#content = true;
      // Only the response-level terminal counts. The stream also carries per-part completions
      // (`response.output_item.completed`, `response.reasoning_summary_part.completed`, …); an
      // unanchored /completed$/ counted every one of them, so an ordinary successful stream
      // reached #terminal >= 2, tripped duplicateTerminal, and was recorded as a failure while
      // returning 200 with full usage. Anchor the match to the whole type.
      if (type && /^(?:response\.)?completed$/i.test(type)) this.#terminal += 1;
      const usage = parsed?.usage ?? parsed?.response?.usage;
      if (usage && typeof usage === 'object' && !Array.isArray(usage)) {
        const values = {
          input: usage.input_tokens,
          output: usage.output_tokens,
          reasoning: usage.output_tokens_details?.reasoning_tokens ?? usage.reasoning_tokens,
          cached: usage.input_tokens_details?.cached_tokens ?? usage.cached_tokens,
          total: usage.total_tokens,
        };
        const observed = Object.fromEntries(Object.entries(values).filter(([, value]) => Number.isSafeInteger(value) && value >= 0));
        if (Object.keys(observed).length) this.#usage = Object.freeze(observed);
      }
    } catch { this.#malformed = true; }
  }

  summary() {
    return Object.freeze({
      outputBoundary: this.#sideEffect ? 'side-effect' : this.#content ? 'partial-output' : 'no-output',
      terminalEvents: Math.max(this.#terminal, this.#doneMarkers > 0 ? 1 : 0),
      duplicateTerminal: this.#terminal > 1 || this.#doneMarkers > 1,
      malformed: this.#malformed,
      eventNames: [...this.#eventNames].sort(),
      ...(this.#usage ? { usage: this.#usage } : {}),
    });
  }
}

function waitForDrain(downstream, signal) {
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error('aborted'));
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      downstream.off('drain', onDrain);
      downstream.off('close', onClose);
      signal.removeEventListener('abort', onAbort);
    };
    const onDrain = () => { cleanup(); resolve(); };
    const onClose = () => { cleanup(); reject(new Error('client-disconnected')); };
    const onAbort = () => { cleanup(); reject(signal.reason ?? new Error('aborted')); };
    downstream.once('drain', onDrain);
    downstream.once('close', onClose);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function eventEmitter({ context, attemptId, eventSink, now }) {
  if (!context || !eventSink) return () => {};
  const compatibility = compatibilityForClient(context.clientVersion.value);
  return (eventType, data) => eventSink(createProtocolEvent({ context, attemptId, eventType, compatibility, observedAt: now(), data }));
}

export async function transportProtocolResponse({
  target, method, headers, body, downstream, clientRequest = null, requestSignal = null,
  context = null, attemptId = null, eventSink = null, fetchImpl = fetch,
  requestTimeoutMs = 30_000, idleTimeoutMs = 60_000, maxFrameBytes = 1024 * 1024,
  beforePipe = async () => {}, onHeaders = () => {}, onChunk = () => {}, now = () => new Date().toISOString(),
}) {
  const controller = new AbortController();
  let abortClass = null;
  let requestTimer;
  let idleTimer;
  let reader = null;
  let bytes = 0;
  let completed = false;
  const tracker = new StreamBoundaryTracker({ maxFrameBytes });
  const emit = eventEmitter({ context, attemptId, eventSink, now });
  const abort = (classification, error = new Error(classification)) => {
    if (!controller.signal.aborted) { abortClass = classification; controller.abort(error); }
  };
  const onClientAbort = () => abort('client-disconnected');
  const onDownstreamClose = () => { if (!completed && !downstream.writableEnded) abort('client-disconnected'); };
  const onRequestAbort = () => abort('cancelled', requestSignal.reason ?? new Error('cancelled'));
  clientRequest?.once('aborted', onClientAbort);
  downstream.once('close', onDownstreamClose);
  requestSignal?.addEventListener('abort', onRequestAbort, { once: true });
  requestTimer = setTimeout(() => abort('request-timeout'), requestTimeoutMs);

  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => abort('idle-timeout'), idleTimeoutMs);
  };

  try {
    const upstream = await fetchImpl(target, { method, headers, body, signal: controller.signal, redirect: 'manual' });
    clearTimeout(requestTimer);
    await beforePipe(upstream);
    const outgoingHeaders = responseHeaders(upstream.headers);
    onHeaders(upstream.headers);
    emit('protocol.response.headers', { status: upstream.status, headerNames: Object.keys(outgoingHeaders).sort() });
    downstream.writeHead(upstream.status, outgoingHeaders);
    downstream.flushHeaders?.();
    if (!upstream.body) {
      downstream.end();
      completed = true;
      emit('protocol.stream.completed', { bytes: 0, outputBoundary: 'no-output', terminalEvents: 0 });
      return { status: upstream.status, bytes: 0, ...tracker.summary() };
    }
    reader = upstream.body.getReader();
    resetIdle();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      resetIdle();
      bytes += value.byteLength;
      const contentType = upstream.headers.get('content-type')?.split(';', 1)[0].toLowerCase();
      if (contentType === 'text/event-stream') tracker.observe(value);
      onChunk(value);
      if (!downstream.write(Buffer.from(value))) await waitForDrain(downstream, controller.signal);
    }
    clearTimeout(idleTimer);
    const summary = upstream.headers.get('content-type')?.startsWith('text/event-stream') ? tracker.finish() : tracker.summary();
    downstream.end();
    completed = true;
    if (summary.malformed || summary.duplicateTerminal) {
      emit('protocol.error.normalized', {
        ...normalizeProtocolError({ status: upstream.status, kind: summary.malformed ? 'malformed' : null, outputBoundary: summary.outputBoundary }),
        duplicateTerminal: summary.duplicateTerminal,
      });
    } else emit('protocol.stream.completed', { bytes, outputBoundary: summary.outputBoundary, terminalEvents: summary.terminalEvents });
    return { status: upstream.status, bytes, ...summary };
  } catch (error) {
    const summary = tracker.summary();
    await reader?.cancel(error).catch(() => {});
    const kind = abortClass === 'cancelled' ? 'cancelled'
      : abortClass === 'client-disconnected' ? 'disconnect'
        : abortClass?.includes('timeout') ? 'timeout' : 'disconnect';
    const type = kind === 'cancelled' ? 'protocol.cancelled' : kind === 'disconnect' ? 'protocol.disconnected' : 'protocol.error.normalized';
    emit(type, normalizeProtocolError({ kind, outputBoundary: summary.outputBoundary }));
    if (!downstream.destroyed) downstream.destroy(error);
    return { status: null, bytes, ...summary, outcome: abortClass ?? 'upstream-disconnect' };
  } finally {
    clearTimeout(requestTimer);
    clearTimeout(idleTimer);
    clientRequest?.off('aborted', onClientAbort);
    downstream.off('close', onDownstreamClose);
    requestSignal?.removeEventListener('abort', onRequestAbort);
  }
}
