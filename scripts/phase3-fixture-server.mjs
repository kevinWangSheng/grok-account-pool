import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createManagementHandler } from '../src/management/transport.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = path.join(root, 'dist', 'web');
const port = Number(process.env.PHASE3_FIXTURE_PORT ?? 4173);
const origin = `http://127.0.0.1:${port}`;
const transportRuntime = {
  status: () => ({ state: 'ready', ready: true, activeRequests: 0 }),
  admit: () => ({ id: 'fixture-management-admission', signal: new AbortController().signal, finish() {} }),
};
const t01Handler = createManagementHandler({
  origin, runtime: transportRuntime, protectionKey: Buffer.alloc(32, 0x54),
  config: { requestTimeoutMs: 5_000, managementRateWindowMs: 60_000, managementRateLimit: 1_000, managementConcurrency: 32, managementBodyBytes: 1024 * 1024 },
  productVersion: '0.1.0-t01-fixture',
});
const t01Paths = new Set(['/compatibility', '/protection', '/openapi.json', '/registry', '/transport/health']);

const baseAccounts = [
  { id: 'acct_northstar', label: 'Northstar', state: 'enabled', health: 'healthy', revision: 'rev-11', quota: { source: 'upstream', quality: 'authoritative', freshness: 'fresh', observedAt: '2026-07-17T12:55:00.000Z', value: 84 } },
  { id: 'acct_lantern', label: 'Lantern', state: 'cooldown', health: 'degraded', revision: 'rev-04', quota: { source: 'derived-ledger', quality: 'derived', freshness: 'delayed', observedAt: '2026-07-17T12:48:00.000Z', value: 39 } },
  { id: 'acct_waypoint', label: 'Waypoint', state: 'reauthorize', health: 'invalid', revision: 'rev-08', quota: { source: 'none', quality: 'unknown', freshness: 'missing', observedAt: null, value: null } },
];

function json(response, status, body, contentType = 'application/json') {
  response.writeHead(status, { 'content-type': `${contentType}; charset=utf-8`, 'cache-control': 'no-store', 'x-fixture-kind': 'simulated', 'x-content-type-options': 'nosniff' });
  response.end(JSON.stringify(body));
}

function problem(response, status, code, title, retryable = status >= 500) {
  json(response, status, { type: `https://grok-pool.local/problems/${code}`, title, status, code, correlationId: 'corr_simulated', retryable }, 'application/problem+json');
}

function fixtureState(request, url) { return request.headers['x-simulated-fixture'] ?? url.searchParams.get('fixture') ?? 'normal'; }

function api(request, response, url) {
  const state = fixtureState(request, url);
  if (url.pathname.endsWith('/dashboard')) {
    if (state === 'error') return problem(response, 500, 'snapshot-failed', 'Dashboard snapshot failed', false);
    if (state === 'conflict') return problem(response, 409, 'snapshot-conflict', 'Dashboard snapshot changed concurrently');
    if (state === 'forbidden') return problem(response, 403, 'request-protection-rejected', 'Management request protection rejected access');
    if (state === 'terminal') return problem(response, 410, 'terminal', 'Dashboard snapshot is no longer available');
    if (state === 'disconnected') return problem(response, 503, 'network-disconnected', 'Management transport disconnected');
    if (state === 'retrying') return problem(response, 503, 'dependency-unavailable', 'Dashboard dependency is retryable');
  }
  if (url.pathname.endsWith('/compatibility')) return json(response, 200, { apiVersion: state === 'incompatible' ? 'v2' : 'v1', productVersion: '0.1.0-fixture', status: state === 'incompatible' ? 'incompatible' : 'supported' });
  if (url.pathname.endsWith('/health')) return json(response, 200, { status: state === 'stale' ? 'degraded' : 'healthy', ready: state !== 'stale', dependencies: [{ name: 'fixture-store', status: state === 'stale' ? 'delayed' : 'healthy' }] });
  if (url.pathname.endsWith('/dashboard')) return json(response, 200, { snapshotId: 'snap_fixture_0042', accounts: { total: state === 'empty' ? 0 : 3, active: state === 'empty' ? 0 : 1, attention: state === 'empty' ? 0 : 2 }, requests: { lastHour: state === 'empty' ? 0 : 286, errorRate: state === 'empty' ? 0 : 2.4 }, sessions: { active: state === 'empty' ? 0 : 17 }, capacity: { source: state === 'stale' ? 'derived-ledger' : state === 'unknown' ? 'none' : 'upstream', quality: state === 'stale' ? 'estimated' : state === 'unknown' ? 'unknown' : 'authoritative', freshness: state === 'stale' ? 'stale' : state === 'unknown' ? 'missing' : 'fresh', observedAt: state === 'unknown' ? null : '2026-07-17T12:55:00.000Z', value: state === 'empty' ? 0 : state === 'unknown' ? null : 68 } });
  if (url.pathname.endsWith('/accounts')) {
    if (state === 'partial') return problem(response, 503, 'partial-unavailable', 'Account collection is temporarily unavailable');
    return json(response, 200, { items: state === 'empty' ? [] : baseAccounts, nextCursor: null, snapshotId: 'snap_fixture_0042' });
  }
  if (url.pathname.endsWith('/events')) {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-fixture-kind': 'simulated' });
    const cursor = url.searchParams.get('cursor');
    const event = (sequence, type = 'snapshot.ready') => `data: {"version":"v1","cursor":"fixture-${sequence}","sequence":${sequence},"type":"${type}","occurredAt":"2026-07-17T12:55:00.000Z","resource":{"kind":"synthetic"}}\n\n`;
    if (state === 'live-gap') { response.write(event(0)); response.write(event(2, 'stream.gap')); }
    else if (state === 'live-duplicate') { response.write(event(0)); response.write(event(0)); response.write(event(1)); }
    else if (state === 'live-overflow') { response.write(event(0)); response.write(event(1, 'stream.overflow')); }
    else response.write(event(cursor ? Number(cursor.split('-').at(-1) ?? 0) + 1 : 0));
    // Keep the normal subscription open like production. Repeatedly closing it makes
    // EventSource reconnect in a tight loop and can starve unrelated WebKit actions.
    if (state.startsWith('live-')) setTimeout(() => response.end(), 100);
    return;
  }
  return problem(response, 404, 'route-not-found', 'Fixture route not found');
}

const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };

function staticFile(response, pathname) {
  const requested = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = path.resolve(webRoot, requested);
  if (!filePath.startsWith(`${webRoot}${path.sep}`) && filePath !== webRoot) return problem(response, 400, 'unsafe-path', 'Unsafe asset path');
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) filePath = path.join(webRoot, 'index.html');
  const extension = path.extname(filePath);
  response.writeHead(200, {
    'content-type': contentTypes[extension] ?? 'application/octet-stream',
    'cache-control': extension === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
    'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
  });
  fs.createReadStream(filePath).pipe(response);
}

export function createPhase3FixtureServer() {
  return http.createServer((request, response) => {
    const url = new URL(request.url, 'http://fixture.local');
    if (url.pathname.startsWith('/api/management/v1/')) {
      const relative = url.pathname.slice('/api/management/v1'.length);
      const state = fixtureState(request, url);
      if (relative === '/compatibility' && state === 'incompatible') return json(response, 200, { apiVersion: 'v2', schemaVersion: '2.0.0', productVersion: '0.1.0-fixture', status: 'incompatible', namespace: '/api/management/v2', capabilities: { transport: 'executable', domainApis: 'pending' } });
      if (relative === '/openapi.json' && state === 'schema-mismatch') return json(response, 200, { openapi: '3.0.0', info: { version: '0.0.0' }, servers: [{ url: '/api/management/v0' }] });
      if (relative === '/protection' && state === 'forbidden') return problem(response, 403, 'request-protection-rejected', 'Management request protection rejected access');
      if (t01Paths.has(relative)) return void t01Handler(request, response);
      return api(request, response, url);
    }
    return staticFile(response, url.pathname);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!fs.existsSync(path.join(webRoot, 'index.html'))) throw new Error('Missing dist/web; run npm run web:build first');
  const server = createPhase3FixtureServer();
  server.listen(port, '127.0.0.1', () => process.stdout.write(`phase3 fixture http://127.0.0.1:${port}\n`));
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)));
}
