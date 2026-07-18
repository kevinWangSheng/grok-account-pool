import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { assertNoSecrets } from './redaction.mjs';

const ACCOUNT_STATES = Object.freeze([
  'pending-authorization', 'active', 'disabled', 'draining', 'cooldown', 'circuit-open',
  'exhausted', 'authorization-invalid', 'removed', 'recovery-probe-eligible',
]);

const FAILURE_POINTS = Object.freeze([
  'before-request', 'before-headers', 'before-first-content', 'after-partial-text', 'at-tool-boundary',
  'after-terminal', 'client-cancellation', 'client-disconnect', 'malformed-stream', 'idle-timeout',
  'http-4xx', 'http-429', 'http-5xx', 'token-before-commit', 'token-after-commit', 'assignment-before-commit',
  'turn-before-commit', 'accounting-before-commit', 'migration-before-commit',
  'backup-before-commit', 'restore-before-commit',
]);

function mulberry32(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let next = value;
    next = Math.imul(next ^ next >>> 15, next | 1);
    next ^= next + Math.imul(next ^ next >>> 7, next | 61);
    return ((next ^ next >>> 14) >>> 0) / 4294967296;
  };
}

export function seededAccounts(count, { seed = 13, states = ACCOUNT_STATES } = {}) {
  if (!Number.isSafeInteger(count) || count < 0) throw new TypeError('count must be a non-negative integer');
  if (!Number.isSafeInteger(seed)) throw new TypeError('seed must be an integer');
  if (!Array.isArray(states) || states.length === 0) throw new TypeError('states must be a non-empty array');
  const random = mulberry32(seed);
  return Array.from({ length: count }, (_, index) => ({
    id: `synthetic-${String(index).padStart(4, '0')}`,
    state: states[Math.floor(random() * states.length)],
    priority: Math.floor(random() * 5),
    weight: 1 + Math.floor(random() * 10),
    concurrencyLimit: 1 + Math.floor(random() * 4),
    quota: random() < 0.2 ? null : Math.floor(random() * 10_000),
    evidenceKind: 'simulated',
  }));
}

export class FakeClock {
  #now;
  #nextId = 1;
  #timers = new Map();

  constructor(start = 0) {
    if (!Number.isFinite(start)) throw new TypeError('start must be finite');
    this.#now = start;
  }

  now = () => this.#now;

  setTimeout = (callback, delay = 0) => {
    if (typeof callback !== 'function' || !Number.isFinite(delay) || delay < 0) {
      throw new TypeError('invalid timer');
    }
    const id = this.#nextId++;
    this.#timers.set(id, { at: this.#now + delay, callback, id });
    return id;
  };

  clearTimeout = id => this.#timers.delete(id);

  tick(milliseconds) {
    if (!Number.isFinite(milliseconds) || milliseconds < 0) throw new TypeError('milliseconds must be non-negative');
    const target = this.#now + milliseconds;
    while (true) {
      const due = [...this.#timers.values()]
        .filter(timer => timer.at <= target)
        .sort((left, right) => left.at - right.at || left.id - right.id)[0];
      if (!due) break;
      this.#timers.delete(due.id);
      this.#now = due.at;
      due.callback();
    }
    this.#now = target;
  }

  get pendingTimers() { return this.#timers.size; }
}

export function createIsolatedWorkspace({ prefix = 'grok-phase2-', baseDirectory = os.tmpdir() } = {}) {
  const root = fs.mkdtempSync(path.join(path.resolve(baseDirectory), prefix));
  fs.chmodSync(root, 0o700);
  const directories = Object.fromEntries(['store', 'keys', 'evidence', 'backup', 'restore'].map(name => {
    const directory = path.join(root, name);
    fs.mkdirSync(directory, { mode: 0o700 });
    return [name, directory];
  }));
  const keyPath = path.join(directories.keys, 'master.key');
  fs.writeFileSync(keyPath, Buffer.alloc(32, 0xa5), { mode: 0o600 });
  fs.chmodSync(keyPath, 0o600);
  const resources = new Set();
  let cleaned = false;

  return {
    root,
    directories,
    keyPath,
    register(resource) {
      if (!resource || typeof resource.close !== 'function') throw new TypeError('resource must expose close()');
      resources.add(resource);
      return resource;
    },
    async cleanup() {
      const errors = [];
      for (const resource of [...resources].reverse()) {
        try { await resource.close(); } catch (error) { errors.push(error.message); }
      }
      resources.clear();
      fs.rmSync(root, { recursive: true, force: true });
      cleaned = true;
      return { cleaned: !fs.existsSync(root), resourceErrors: errors, leaks: errors.length };
    },
    report() {
      return { rootExists: fs.existsSync(root), registeredResources: resources.size, cleaned };
    },
  };
}

export async function startProgrammableService({ routes, label = 'simulated' }) {
  if (!routes || typeof routes !== 'object') throw new TypeError('routes are required');
  const observations = [];
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://fixture.local');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const key = `${request.method} ${url.pathname}`;
    const handler = routes[key];
    observations.push({ key, queryNames: [...url.searchParams.keys()].sort(), bodyBytes: body.length, label });
    if (!handler) {
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end('{"error":"fixture-route-not-found"}');
      return;
    }
    const result = await handler({ request, url, body, observation: observations.at(-1) });
    const status = result?.status ?? 200;
    response.writeHead(status, { 'content-type': result?.contentType ?? 'application/json', ...result?.headers });
    for (const chunk of result?.chunks ?? []) {
      if (chunk.delayMs) await new Promise(resolve => setTimeout(resolve, chunk.delayMs));
      response.write(chunk.data);
      if (chunk.disconnect) { response.destroy(); return; }
    }
    if (result?.body !== undefined) {
      response.end(typeof result.body === 'string' ? result.body : JSON.stringify(result.body));
    } else response.end();
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  return {
    origin: `http://127.0.0.1:${address.port}`,
    label,
    observations,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}

export async function requestJson(url, { method = 'GET', body, headers = {}, signal } = {}) {
  const response = await fetch(url, {
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const text = await response.text();
  let parsed = null;
  if (text) {
    try { parsed = JSON.parse(text); } catch { throw new Error(`invalid-json-response:${response.status}`); }
  }
  return { status: response.status, headers: response.headers, body: parsed };
}

export async function consumeSse(url, { signal, onEvent = () => {}, maxBytes = 64 * 1024 * 1024 } = {}) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`http-status:${response.status}`);
  if (!response.body) throw new Error('missing-response-body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let bytes = 0;
  let events = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) { await reader.cancel('resource-bound'); throw new Error('sse-resource-bound'); }
    pending += decoder.decode(value, { stream: true });
    const frames = pending.split(/\r?\n\r?\n/);
    pending = frames.pop();
    for (const frame of frames) {
      const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
      if (!data || data === '[DONE]') continue;
      const event = JSON.parse(data);
      events += 1;
      await onEvent(event);
    }
  }
  return { status: response.status, bytes, events };
}

export function oauthFixtureRoutes({ clock = () => Date.now() } = {}) {
  const codes = new Set();
  let generation = 0;
  return {
    'POST /oauth/authorize': async ({ body }) => {
      const input = JSON.parse(body || '{}');
      if (input.denied) return { status: 403, body: { error: 'access_denied' } };
      if (!input.state) return { status: 400, body: { error: 'missing_state' } };
      const code = `synthetic-code-${input.state}`;
      codes.add(code);
      return { body: { code, state: input.state, issuedAt: clock() } };
    },
    'POST /oauth/token': async ({ body }) => {
      const input = JSON.parse(body || '{}');
      if (input.grant_type === 'authorization_code') {
        if (!codes.delete(input.code)) return { status: 400, body: { error: 'invalid_grant' } };
      } else if (input.grant_type !== 'refresh_token') return { status: 400, body: { error: 'unsupported_grant_type' } };
      generation += 1;
      return { body: { access_token: `synthetic-access-${generation}`, refresh_token: `synthetic-refresh-${generation}`, expires_in: 3600 } };
    },
    'POST /oauth/revoke': async () => ({ body: { revoked: true } }),
  };
}

export async function runConcurrency({ count, operation }) {
  if (!Number.isSafeInteger(count) || count < 0) throw new TypeError('count must be a non-negative integer');
  const startedAt = performance.now();
  const settled = await Promise.allSettled(Array.from({ length: count }, (_, index) => operation(index)));
  return {
    requested: count,
    fulfilled: settled.filter(result => result.status === 'fulfilled').length,
    rejected: settled.filter(result => result.status === 'rejected').length,
    durationMs: performance.now() - startedAt,
    values: settled.map(result => result.status === 'fulfilled' ? result.value : null),
  };
}

export async function runLoad({ requests, concurrency, operation }) {
  if (![requests, concurrency].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw new TypeError('requests and concurrency must be positive integers');
  }
  const latencies = [];
  let cursor = 0;
  let failures = 0;
  const startedAt = performance.now();
  async function worker() {
    while (cursor < requests) {
      const index = cursor++;
      const start = performance.now();
      try { await operation(index); } catch { failures += 1; }
      latencies.push(performance.now() - start);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, requests) }, worker));
  latencies.sort((a, b) => a - b);
  const percentile = fraction => latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * fraction) - 1)];
  return {
    requests, concurrency, failures,
    durationMs: performance.now() - startedAt,
    latencyMs: { p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: latencies.at(-1) },
  };
}

export function corruptFile(filePath, { offset = 0, bytes = Buffer.from([0xff]) } = {}) {
  const descriptor = fs.openSync(filePath, 'r+');
  try { fs.writeSync(descriptor, bytes, 0, bytes.length, offset); } finally { fs.closeSync(descriptor); }
  return { filePath, offset, bytesChanged: bytes.length };
}

export function setFilePermissions(filePath, mode) {
  fs.chmodSync(filePath, mode);
  return fs.statSync(filePath).mode & 0o777;
}

export async function runCrashChild({ checkpoint, directory, timeoutMs = 2_000 }) {
  if (!FAILURE_POINTS.includes(checkpoint)) throw new Error(`unknown checkpoint: ${checkpoint}`);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const marker = path.join(directory, 'checkpoint.json');
  const source = [
    "const fs = require('node:fs');",
    `fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ checkpoint: ${JSON.stringify(checkpoint)}, pid: process.pid }));`,
    `process.stdout.write(${JSON.stringify(`${checkpoint}\n`)});`,
    "setInterval(() => {}, 1000);",
  ].join('');
  const child = spawn(process.execPath, ['-e', source], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  const ready = await Promise.race([
    new Promise(resolve => child.stdout.once('data', resolve)).then(() => true),
    new Promise(resolve => setTimeout(() => resolve(false), timeoutMs)),
  ]);
  if (!ready) { child.kill('SIGKILL'); throw new Error('crash child did not reach checkpoint'); }
  child.kill('SIGKILL');
  const exit = await new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
  const record = JSON.parse(fs.readFileSync(marker, 'utf8'));
  return { checkpoint, stdout: stdout.trim(), exit, marker: record };
}

export class LiveEventConsumer extends EventEmitter {
  #events = [];
  #pending = '';
  #maxBuffered;

  constructor({ maxBuffered = 1_000 } = {}) {
    super();
    this.#maxBuffered = maxBuffered;
  }

  push(chunk) {
    this.#pending += Buffer.from(chunk).toString('utf8');
    const frames = this.#pending.split(/\r?\n\r?\n/);
    this.#pending = frames.pop();
    for (const frame of frames) {
      const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
      if (!data || data === '[DONE]') continue;
      const event = JSON.parse(data);
      if (this.#events.length >= this.#maxBuffered) throw new Error('live-event-backpressure-limit');
      this.#events.push(event);
      this.emit('event', event);
    }
  }

  drain() { const result = this.#events; this.#events = []; return result; }
  get buffered() { return this.#events.length; }
}

export const phase2HarnessCatalog = Object.freeze({
  accountCounts: [0, 1, 2, 10, 100, 'declared-stress-count'],
  accountStates: ACCOUNT_STATES,
  conversationFlows: ['new', 'continue', 'resume', 'fork', 'complete', 'overlapping-turn', 'duplicate-request', 'restart-recovery', 'account-owned', 'reconstructable', 'non-reconstructable'],
  protocolFlows: ['non-stream', 'sse', 'tool-events', 'cancel', 'disconnect', 'malformed', 'unknown-version', 'extension-fields', 'auxiliary'],
  capacitySources: ['authoritative', 'derived', 'estimated', 'unknown', 'fresh', 'stale', 'missing', 'duplicate', 'late', 'contradictory'],
  storageStates: ['empty', 'populated', 'interrupted-transaction', 'old-schema', 'partially-restored', 'corrupt', 'missing-key', 'wrong-key', 'locked-writer', 'backup-per-schema'],
  failurePoints: FAILURE_POINTS,
  evidenceKinds: ['simulated', 'real'],
});

export function assertPhase2Coverage(manifest) {
  const requiredModules = Array.from({ length: 9 }, (_, index) => `M${String(index + 1).padStart(2, '0')}`);
  const requiredSuites = ['gateway-protocol', 'account-token-security', 'scheduling-affinity', 'failure-replay-migration', 'quota-usage-observability', 'persistence-recovery'];
  const errors = [];
  for (const module of requiredModules) if (!manifest.modules?.includes(module)) errors.push(`missing module ${module}`);
  for (const suite of requiredSuites) if (!manifest.suites?.includes(suite)) errors.push(`missing suite ${suite}`);
  if (!manifest.evidenceKinds?.includes('simulated') || !manifest.evidenceKinds?.includes('real')) errors.push('missing real/mock evidence labels');
  if (!manifest.thresholdsDeclared) errors.push('performance thresholds not declared');
  const serialized = JSON.stringify(manifest);
  assertNoSecrets(serialized, 'phase2 coverage manifest');
  return { ok: errors.length === 0, errors, modules: requiredModules.length, suites: requiredSuites.length };
}

export const completePhase2Manifest = Object.freeze({
  modules: Array.from({ length: 9 }, (_, index) => `M${String(index + 1).padStart(2, '0')}`),
  suites: ['gateway-protocol', 'account-token-security', 'scheduling-affinity', 'failure-replay-migration', 'quota-usage-observability', 'persistence-recovery'],
  evidenceKinds: ['simulated', 'real'],
  thresholdsDeclared: true,
});
