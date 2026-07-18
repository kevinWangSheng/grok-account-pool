import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  FakeClock, LiveEventConsumer, assertPhase2Coverage, completePhase2Manifest, corruptFile,
  consumeSse, createIsolatedWorkspace, oauthFixtureRoutes, phase2HarnessCatalog, requestJson, runConcurrency, runCrashChild,
  runLoad, seededAccounts, setFilePermissions, startProgrammableService,
} from '../src/evidence/phase2-harness.mjs';

test('isolated workspace protects keys and cleans registered resources after failure', async () => {
  const workspace = createIsolatedWorkspace();
  let closed = false;
  workspace.register({ async close() { closed = true; } });
  assert.equal(fs.statSync(workspace.root).mode & 0o777, 0o700);
  assert.equal(fs.statSync(workspace.keyPath).mode & 0o777, 0o600);
  assert.equal(workspace.report().registeredResources, 1);
  const cleanup = await workspace.cleanup();
  assert.equal(closed, true);
  assert.deepEqual(cleanup, { cleaned: true, resourceErrors: [], leaks: 0 });
});

test('seeded fixtures reproduce every required account size without fixed slots', () => {
  for (const count of [0, 1, 2, 10, 100, 1_000]) {
    assert.deepEqual(seededAccounts(count, { seed: 42 }), seededAccounts(count, { seed: 42 }));
    assert.equal(seededAccounts(count).length, count);
  }
  assert.notDeepEqual(seededAccounts(10, { seed: 1 }), seededAccounts(10, { seed: 2 }));
  assert.ok(phase2HarnessCatalog.accountStates.includes('authorization-invalid'));
  assert.ok(phase2HarnessCatalog.storageStates.includes('corrupt'));
});

test('fake clock orders equal and nested timers deterministically and supports cancellation', () => {
  const clock = new FakeClock(1_000);
  const events = [];
  const cancelled = clock.setTimeout(() => events.push('cancelled'), 1);
  clock.clearTimeout(cancelled);
  clock.setTimeout(() => {
    events.push('first');
    clock.setTimeout(() => events.push('nested'), 0);
  }, 10);
  clock.setTimeout(() => events.push('second'), 10);
  clock.tick(10);
  assert.deepEqual(events, ['first', 'second', 'nested']);
  assert.equal(clock.now(), 1_010);
  assert.equal(clock.pendingTimers, 0);
});

test('programmable OAuth service handles issue, replay, refresh, deny, and revoke over real HTTP', async () => {
  const service = await startProgrammableService({ routes: oauthFixtureRoutes({ clock: () => 123 }) });
  try {
    const post = (route, body) => fetch(`${service.origin}${route}`, { method: 'POST', body: JSON.stringify(body) });
    const authorization = await (await post('/oauth/authorize', { state: 'state-a' })).json();
    assert.deepEqual(authorization, { code: 'synthetic-code-state-a', state: 'state-a', issuedAt: 123 });
    assert.equal((await post('/oauth/token', { grant_type: 'authorization_code', code: authorization.code })).status, 200);
    assert.equal((await post('/oauth/token', { grant_type: 'authorization_code', code: authorization.code })).status, 400);
    assert.equal((await post('/oauth/token', { grant_type: 'refresh_token', refresh_token: 'synthetic' })).status, 200);
    assert.equal((await post('/oauth/authorize', { state: 'state-b', denied: true })).status, 403);
    assert.deepEqual(await (await post('/oauth/revoke', {})).json(), { revoked: true });
    assert.ok(service.observations.every(observation => observation.label === 'simulated'));
  } finally { await service.close(); }
});

test('reusable HTTP clients parse JSON and streamed SSE with resource bounds', async () => {
  const service = await startProgrammableService({ routes: {
    'POST /json': async ({ body }) => ({ status: 201, body: { echoed: JSON.parse(body).value } }),
    'GET /events': async () => ({ contentType: 'text/event-stream', chunks: [
      { data: 'data: {"sequence":1}\n\n' }, { data: 'data: {"sequence":2}\n\ndata: [DONE]\n\n' },
    ] }),
  }});
  try {
    assert.deepEqual(await requestJson(`${service.origin}/json`, { method: 'POST', body: { value: 3 } }).then(({ status, body }) => ({ status, body })), { status: 201, body: { echoed: 3 } });
    const seen = [];
    const result = await consumeSse(`${service.origin}/events`, { onEvent: event => seen.push(event.sequence) });
    assert.deepEqual(seen, [1, 2]);
    assert.equal(result.events, 2);
    await assert.rejects(consumeSse(`${service.origin}/events`, { maxBytes: 1 }), /resource-bound/);
  } finally { await service.close(); }
});

test('concurrency and bounded load drivers report results and failures', async () => {
  const concurrent = await runConcurrency({ count: 12, operation: async index => index * 2 });
  assert.deepEqual({ requested: concurrent.requested, fulfilled: concurrent.fulfilled, rejected: concurrent.rejected }, { requested: 12, fulfilled: 12, rejected: 0 });
  const load = await runLoad({ requests: 25, concurrency: 4, operation: async index => { if (index === 7) throw new Error('synthetic'); } });
  assert.equal(load.requests, 25);
  assert.equal(load.failures, 1);
  assert.ok(load.latencyMs.p99 <= load.latencyMs.max);
});

test('crash orchestration kills at every declared transaction checkpoint and leaves recovery markers', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm13-crash-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const checkpoint of phase2HarnessCatalog.failurePoints.filter(point => point.includes('commit'))) {
    const result = await runCrashChild({ checkpoint, directory: path.join(root, checkpoint) });
    assert.equal(result.marker.checkpoint, checkpoint);
    assert.equal(result.exit.signal, 'SIGKILL');
  }
  await assert.rejects(runCrashChild({ checkpoint: 'undeclared', directory: root }), /unknown checkpoint/);
});

test('corruption and permission controls produce inspectable storage failures', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm13-corrupt-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'store.bin');
  fs.writeFileSync(file, Buffer.from([1, 2, 3]), { mode: 0o600 });
  assert.deepEqual(corruptFile(file, { offset: 1 }), { filePath: file, offset: 1, bytesChanged: 1 });
  assert.deepEqual([...fs.readFileSync(file)], [1, 255, 3]);
  assert.equal(setFilePermissions(file, 0o000), 0);
  assert.equal(setFilePermissions(file, 0o600), 0o600);
});

test('live event consumer preserves ordering and enforces its backlog bound', () => {
  const consumer = new LiveEventConsumer({ maxBuffered: 2 });
  consumer.push('data: {"sequence":1}\n\ndata: {"sequence":2}\n\n');
  assert.deepEqual(consumer.drain().map(event => event.sequence), [1, 2]);
  consumer.push('data: {"sequence":3}\n\ndata: {"sequence":4}\n\n');
  assert.throws(() => consumer.push('data: {"sequence":5}\n\n'), /backpressure/);
});

test('assembled coverage accepts M01-M09 and rejects omissions, labels, thresholds, and canaries', () => {
  assert.deepEqual(assertPhase2Coverage(completePhase2Manifest), { ok: true, errors: [], modules: 9, suites: 6 });
  const incomplete = assertPhase2Coverage({ modules: ['M01'], suites: [], evidenceKinds: ['simulated'], thresholdsDeclared: false });
  assert.equal(incomplete.ok, false);
  assert.ok(incomplete.errors.includes('missing module M09'));
  assert.ok(incomplete.errors.includes('missing real/mock evidence labels'));
  assert.ok(incomplete.errors.includes('performance thresholds not declared'));
  assert.throws(() => assertPhase2Coverage({ ...completePhase2Manifest, note: 'Authorization: Bearer syntheticsecret123' }), /bearer-token/);
});
