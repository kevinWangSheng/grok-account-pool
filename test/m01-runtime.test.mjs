import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';

import { loadRuntimeConfig, summarizeConfig } from '../src/runtime/config.mjs';
import { DataDirectoryLease, inspectSchemaVersion, writeSchemaFixture } from '../src/runtime/data-directory.mjs';
import { RuntimeError, safeError } from '../src/runtime/errors.mjs';
import { RuntimeLifecycle } from '../src/runtime/lifecycle.mjs';
import { classifyRuntimeRoute, routeLimits } from '../src/runtime/routing.mjs';

async function temporaryDirectory(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m01-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

test('configuration applies default file environment override precedence with source attribution', async t => {
  const root = await temporaryDirectory(t);
  const file = path.join(root, 'config.json');
  await fs.writeFile(file, JSON.stringify({ modelPort: 4100, managementPort: 4101, modelConcurrency: 10 }));
  const loaded = await loadRuntimeConfig({
    cwd: root,
    file,
    env: { GROK_POOL_MODEL_PORT: '4200', GROK_POOL_DATA_DIR: 'state' },
    overrides: { modelPort: 4300 },
  });
  assert.equal(loaded.values.modelPort, 4300);
  assert.equal(loaded.sources.modelPort, 'override');
  assert.equal(loaded.sources.managementPort, 'file');
  assert.equal(loaded.sources.dataDir, 'environment');
  assert.equal(loaded.sources.headerBytes, 'default');
  assert.equal(loaded.values.dataDir, path.join(root, 'state'));
  assert.deepEqual(summarizeConfig(loaded).modelPort, { value: 4300, source: 'override' });
});

test('configuration rejects unknown, malformed, conflicting, and out-of-range values without values in errors', async t => {
  const root = await temporaryDirectory(t);
  await assert.rejects(loadRuntimeConfig({ cwd: root, overrides: { surprise: true } }), error => error.code === 'config-unknown-key');
  await assert.rejects(loadRuntimeConfig({ cwd: root, overrides: { modelPort: 70000 } }), error => error.code === 'config-invalid-port');
  await assert.rejects(loadRuntimeConfig({ cwd: root, overrides: { modelPort: 4000, managementPort: 4000 } }), error => error.code === 'config-port-conflict');
  await assert.rejects(loadRuntimeConfig({ cwd: root, overrides: { schemaMinVersion: 2, schemaMaxVersion: 1 } }), error => error.code === 'config-schema-range');
  const bad = path.join(root, 'bad.json');
  await fs.writeFile(bad, '{secret-value');
  await assert.rejects(loadRuntimeConfig({ file: bad }), error => error.code === 'config-file-invalid' && !error.message.includes('secret-value'));
});

test('schema preflight distinguishes missing malformed old current and forward versions', async t => {
  const root = await temporaryDirectory(t);
  await assert.rejects(inspectSchemaVersion(root), error => error.code === 'schema-missing');
  await fs.writeFile(path.join(root, 'schema.json'), '{}');
  await assert.rejects(inspectSchemaVersion(root), error => error.code === 'schema-marker-invalid');
  await writeSchemaFixture(root, 1);
  assert.equal((await inspectSchemaVersion(root)).schemaVersion, 1);
  await assert.rejects(inspectSchemaVersion(root, { minVersion: 2, maxVersion: 2 }), error => error.code === 'schema-too-old');
  await writeSchemaFixture(root, 3);
  await assert.rejects(inspectSchemaVersion(root, { minVersion: 1, maxVersion: 2 }), error => error.code === 'schema-too-new');
});

test('writer lease is exclusive private and detects missing or replaced ownership', async t => {
  const root = await temporaryDirectory(t);
  const first = await new DataDirectoryLease(root).acquire();
  t.after(() => first.release());
  assert.equal((await fs.stat(root)).mode & 0o777, 0o700);
  assert.equal((await fs.stat(path.join(root, '.writer.lock'))).mode & 0o777, 0o600);
  await assert.rejects(new DataDirectoryLease(root).acquire(), error => error.code === 'writer-conflict');
  await fs.unlink(path.join(root, '.writer.lock'));
  await assert.rejects(first.assertHeld(), error => error.code === 'writer-lease-lost');
});

test('writer conflict is enforced across real processes', async t => {
  const root = await temporaryDirectory(t);
  const child = spawn(process.execPath, ['scripts/m01-lock-holder.mjs', root], { cwd: path.resolve('.'), stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });
  const [chunk] = await once(child.stdout, 'data');
  assert.equal(chunk.toString(), 'locked\n');
  await assert.rejects(new DataDirectoryLease(root).acquire(), error => error.code === 'writer-conflict');
  child.kill('SIGTERM');
  await once(child, 'exit');
  const next = await new DataDirectoryLease(root).acquire();
  await next.release();
});

// A killed process leaves its lock behind. Nothing reclaimed it, so a SIGKILL — or a
// `launchctl kickstart -k` — left the pool permanently unstartable, crash-looping under
// KeepAlive until someone deleted the file by hand.
test('a lease left by a dead process is reclaimed; one held by a live process is not', async t => {
  const root = await temporaryDirectory(t);
  const lockPath = path.join(root, '.writer.lock');

  // A live holder still wins — that is what the lock is for.
  const child = spawn(process.execPath, ['scripts/m01-lock-holder.mjs', root], { cwd: path.resolve('.'), stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null) child.kill('SIGKILL'); });
  const [chunk] = await once(child.stdout, 'data');
  assert.equal(chunk.toString(), 'locked\n');
  await assert.rejects(new DataDirectoryLease(root).acquire(), error => error.code === 'writer-conflict');

  // SIGKILL leaves the file behind with a pid that no longer exists.
  child.kill('SIGKILL');
  await once(child, 'exit');
  assert.ok(await fs.stat(lockPath).then(() => true, () => false), 'the killed process left its lock');

  const reclaimed = await new DataDirectoryLease(root).acquire();
  t.after(() => reclaimed.release());
  await reclaimed.assertHeld();
  assert.equal(JSON.parse(await fs.readFile(lockPath, 'utf8')).pid, process.pid);

  // A lock naming a live process is never taken, even by a fresh instance.
  await assert.rejects(new DataDirectoryLease(root).acquire(), error => error.code === 'writer-conflict');
});

test('an unreadable lease is treated as held rather than guessed away', async t => {
  const root = await temporaryDirectory(t);
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(path.join(root, '.writer.lock'), 'not-json', { mode: 0o600 });
  await assert.rejects(new DataDirectoryLease(root).acquire(), error => error.code === 'writer-conflict');
});

test('lifecycle starts dependencies in order and shuts down flush-stop in reverse before lease release', async t => {
  const root = await temporaryDirectory(t);
  await writeSchemaFixture(root, 6);
  const events = [];
  const modules = ['storage', 'events', 'protocol'].map(name => ({
    name,
    start: async () => events.push(`start:${name}`),
    flush: async () => events.push(`flush:${name}`),
    stop: async () => events.push(`stop:${name}`),
    check: async () => ({ ready: true }),
  }));
  const config = (await loadRuntimeConfig({ overrides: { dataDir: root, shutdownGraceMs: 20 } })).values;
  const runtime = new RuntimeLifecycle(config, { modules });
  assert.equal((await runtime.start()).ready, true);
  assert.equal((await runtime.checkHealth()).ready, true);
  const stopped = await runtime.shutdown();
  assert.equal(stopped.state, 'stopped');
  assert.deepEqual(events, [
    'start:storage', 'start:events', 'start:protocol',
    'flush:protocol', 'stop:protocol', 'flush:events', 'stop:events', 'flush:storage', 'stop:storage',
  ]);
  await assert.rejects(fs.stat(path.join(root, '.writer.lock')), error => error.code === 'ENOENT');
});

test('first boot lets the M09 schema preparer initialize only after the writer lease is held', async t => {
  const root = await temporaryDirectory(t);
  const config = (await loadRuntimeConfig({ overrides: { dataDir: root } })).values;
  let leaseHeld = false;
  const runtime = new RuntimeLifecycle(config, { schemaPreparer: async ({ dataDir, lease }) => {
    leaseHeld = await lease.assertHeld();
    await writeSchemaFixture(dataDir, 6);
  } });
  await runtime.start();
  assert.equal(leaseHeld, true);
  assert.equal(runtime.status().ready, true);
  await runtime.shutdown();
});

test('partial startup rolls back started modules and writer lease without false readiness', async t => {
  const root = await temporaryDirectory(t);
  await writeSchemaFixture(root, 6);
  const events = [];
  const config = (await loadRuntimeConfig({ overrides: { dataDir: root } })).values;
  const runtime = new RuntimeLifecycle(config, { modules: [
    { name: 'first', start: async () => events.push('start:first'), stop: async () => events.push('stop:first') },
    { name: 'broken', start: async () => { throw new Error('synthetic-private-detail'); } },
  ] });
  await assert.rejects(runtime.start(), /synthetic-private-detail/);
  assert.deepEqual(runtime.status(), { state: 'failed', ready: false, activeRequests: 0, failure: { code: 'startup-failure', message: 'runtime operation failed', details: {} } });
  assert.deepEqual(events, ['start:first', 'stop:first']);
  const lease = await new DataDirectoryLease(root).acquire();
  await lease.release();
});

test('health separates liveness readiness degraded module state and lost writer lease', async t => {
  const root = await temporaryDirectory(t);
  await writeSchemaFixture(root, 6);
  let moduleReady = true;
  const config = (await loadRuntimeConfig({ overrides: { dataDir: root } })).values;
  const runtime = new RuntimeLifecycle(config, { modules: [{ name: 'dependency', check: async () => ({ ready: moduleReady }) }] });
  await runtime.start();
  moduleReady = false;
  const degraded = await runtime.checkHealth();
  assert.deepEqual({ live: degraded.live, ready: degraded.ready, degraded: degraded.degraded }, { live: true, ready: false, degraded: true });
  await runtime.shutdown();

  const second = new RuntimeLifecycle(config);
  await second.start();
  await fs.unlink(path.join(root, '.writer.lock'));
  const lost = await second.checkHealth();
  assert.equal(lost.ready, false);
  assert.equal(lost.problems[0].code, 'writer-lease-lost');
  await second.shutdown();
});

test('drain closes admission waits for completed work and cancels work beyond deadline', async t => {
  const root = await temporaryDirectory(t);
  await writeSchemaFixture(root, 6);
  const config = (await loadRuntimeConfig({ overrides: { dataDir: root, shutdownGraceMs: 30 } })).values;
  const runtime = new RuntimeLifecycle(config);
  await runtime.start();
  const completes = runtime.admit({ routeClass: 'model' });
  const forced = runtime.admit({ routeClass: 'model-auxiliary' });
  setTimeout(completes.finish, 5);
  const shuttingDown = runtime.shutdown();
  assert.throws(() => runtime.admit({ routeClass: 'management' }), error => error.code === 'admission-closed');
  const result = await shuttingDown;
  assert.equal(result.forcedRequests, 1);
  assert.equal(forced.signal.aborted, true);
  assert.equal(result.activeRequests, 0);
});

test('model and management routes retain separate protection and limit profiles', async () => {
  const config = (await loadRuntimeConfig({ overrides: { modelConcurrency: 31, managementConcurrency: 7 } })).values;
  const model = classifyRuntimeRoute('/v1/responses');
  const auxiliary = classifyRuntimeRoute('/settings');
  const management = classifyRuntimeRoute('/api/accounts');
  const health = classifyRuntimeRoute('/health/ready');
  assert.deepEqual(model, { routeClass: 'model', protection: 'model-client', limitProfile: 'model' });
  assert.equal(auxiliary.routeClass, 'model-auxiliary');
  assert.equal(management.protection, 'management');
  assert.equal(health.protection, 'health');
  assert.equal(routeLimits(config, model).concurrency, 31);
  assert.equal(routeLimits(config, management).concurrency, 7);
  assert.throws(() => classifyRuntimeRoute('/unknown'), error => error.code === 'route-not-found');
});

test('grok 0.2.103 /v1-prefixed auxiliary routes classify as stateless model-auxiliary', async () => {
  for (const pathname of [
    '/v1/user', '/v1/settings', '/v1/feedback/config', '/v1/models', '/v1/traces',
    '/v1/bundle/archive', '/v1/subagents/bundle',
    '/user', '/settings', '/feedback/config', '/models', '/traces', '/bundle/archive', '/subagents/bundle',
    // grok 0.2.112 additions, observed on live traffic; both are account-scoped, not session-scoped.
    '/v1/billing', '/billing', '/v1/mcp/tools/list', '/mcp/tools/list',
  ]) {
    const route = classifyRuntimeRoute(pathname);
    assert.equal(route.routeClass, 'model-auxiliary', pathname);
    assert.equal(route.auxScope, 'stateless', pathname);
  }
  // Turn-scoped auxiliary (session signals/turn-deltas) stays turn-scoped, not stateless.
  for (const pathname of ['/v1/sessions/abc/signals', '/v1/sessions/abc/turn-deltas']) {
    const scoped = classifyRuntimeRoute(pathname);
    assert.equal(scoped.routeClass, 'model-auxiliary', pathname);
    assert.equal(scoped.auxScope, 'turn-scoped', pathname);
  }
  // The model route carries no auxScope.
  assert.equal(classifyRuntimeRoute('/v1/responses').auxScope, undefined);
});

test('runtime diagnostics redact untyped errors and retain typed non-secret details', () => {
  assert.deepEqual(safeError(new Error('credential-canary')), { code: 'runtime-failure', message: 'runtime operation failed', details: {} });
  assert.deepEqual(safeError(new RuntimeError('known', 'safe', { phase: 'startup' })), { code: 'known', message: 'safe', details: { phase: 'startup' } });
});
