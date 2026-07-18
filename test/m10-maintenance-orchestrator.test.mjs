import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  MaintenanceRestoreOrchestrator,
  acknowledgeRestoreAfterResponse,
} from '../src/runtime/maintenance-orchestrator.mjs';
import { InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';
import { createConsistentBackup, restoreBackup } from '../src/storage/maintenance.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const at = '2026-07-17T20:00:00.000Z';

function settingValue(store) {
  return JSON.parse(store.getSetting('fixture-state').value_json);
}

async function fixture(t, { startApplication } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-restore-handoff-'));
  const dataDir = path.join(root, 'data');
  const bundleDir = path.join(root, 'backup');
  const keyProvider = new InMemoryMasterKeyProvider();
  const events = [];
  let activeApplication = null;

  async function openApplication() {
    const store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
    let stopped = false;
    return {
      store,
      runtime: { status: () => ({ state: stopped ? 'stopped' : 'ready', ready: !stopped }) },
      async shutdown() {
        if (stopped) return { state: 'stopped' };
        events.push('shutdown');
        await store.close();
        stopped = true;
        return { state: 'stopped' };
      },
    };
  }

  activeApplication = await openApplication();
  activeApplication.store.setSetting('fixture-state', { value: 'before' }, { at });
  const backup = await createConsistentBackup({ store: activeApplication.store, destination: bundleDir, keyProvider, now: () => new Date(at) });
  const current = activeApplication.store.getSetting('fixture-state');
  activeApplication.store.setSetting('fixture-state', { value: 'after' }, { expectedVersion: current.version, at });

  const orchestrator = new MaintenanceRestoreOrchestrator({
    dataDir,
    keyProvider,
    getApplication: () => activeApplication,
    setApplication: value => { activeApplication = value; },
    startApplication: startApplication ?? (async () => {
      events.push('start');
      return openApplication();
    }),
    restore: async input => {
      events.push('restore');
      return restoreBackup(input);
    },
    now: () => new Date(at),
  });

  t.after(async () => {
    try { await activeApplication?.shutdown?.(); } catch {}
    await fs.rm(root, { recursive: true, force: true });
  });
  return {
    root, dataDir, bundleDir, backupId: backup.manifest.backupId, keyProvider, events,
    orchestrator,
    application: () => activeApplication,
    setApplication: value => { activeApplication = value; },
    openApplication,
  };
}

async function prepare(fx, suffix = '1') {
  return fx.orchestrator.prepareRestore({
    bundleDir: fx.bundleDir,
    backupId: fx.backupId,
    restoreId: `restore-${suffix}`,
    effect: 'replace-current-state-and-restart',
  });
}

test('restore handoff waits for response acknowledgement, releases the writer lease, restores, and rebuilds the application', async t => {
  const fx = await fixture(t);
  const pending = await prepare(fx);
  assert.equal(pending.pending, true);
  assert.equal(pending.phase, 'pending-response');
  assert.equal(fx.application().runtime.status().ready, true);
  assert.deepEqual(settingValue(fx.application().store), { value: 'after' });
  assert.equal(JSON.stringify(pending).includes(fx.root), false);
  assert.equal((await fs.stat(path.join(fx.dataDir, '.maintenance-restore-handoff.json'))).mode & 0o077, 0);

  await assert.rejects(fx.orchestrator.executePending(), error => error.code === 'response-ack-required');
  assert.equal(fx.application().runtime.status().ready, true);

  await fx.orchestrator.acknowledgeResponse(pending.handoffId);
  const completed = await fx.orchestrator.executePending();
  assert.equal(completed.phase, 'completed');
  assert.equal(fx.application().runtime.status().ready, true);
  assert.deepEqual(settingValue(fx.application().store), { value: 'before' });
  assert.deepEqual(fx.events.slice(0, 3), ['shutdown', 'restore', 'start']);
});

test('a restore validation failure restarts the prior state and records a terminal recovered failure', async t => {
  const fx = await fixture(t);
  const pending = await prepare(fx, 'failure');
  await fs.appendFile(path.join(fx.bundleDir, 'database.sqlite'), Buffer.from('tamper'));
  await fx.orchestrator.acknowledgeResponse(pending.handoffId);
  await assert.rejects(fx.orchestrator.executePending(), error => error.code === 'maintenance-handoff-failed');

  assert.equal(fx.application().runtime.status().ready, true);
  assert.deepEqual(settingValue(fx.application().store), { value: 'after' });
  const failed = await fx.orchestrator.status();
  assert.equal(failed.phase, 'failed');
  assert.equal(failed.recovered, true);
  assert.equal((await fx.orchestrator.resume()).phase, 'failed');
  assert.deepEqual(fx.events, ['shutdown', 'restore', 'start']);
});

test('restart failure remains durable and resume starts the already-restored application without restoring twice', async t => {
  let attempts = 0;
  let fx;
  fx = await fixture(t, { startApplication: async () => {
    attempts += 1;
    fx.events.push(`start-${attempts}`);
    if (attempts <= 2) throw Object.assign(new Error('injected restart failure'), { code: 'injected-restart-failure' });
    return fx.openApplication();
  } });
  const pending = await prepare(fx, 'restart');
  await fx.orchestrator.acknowledgeResponse(pending.handoffId);
  await assert.rejects(fx.orchestrator.executePending(), error => error.code === 'maintenance-handoff-failed');
  assert.equal((await fx.orchestrator.status()).phase, 'restart-failed');
  assert.equal(fx.application(), null);

  const completed = await fx.orchestrator.resume();
  assert.equal(completed.phase, 'completed');
  assert.equal(fx.application().runtime.status().ready, true);
  assert.deepEqual(settingValue(fx.application().store), { value: 'before' });
  assert.equal(fx.events.filter(event => event === 'restore').length, 1);
  assert.deepEqual(fx.events, ['shutdown', 'restore', 'start-1', 'start-2', 'start-3']);
});

test('HTTP finish hook cannot acknowledge or execute the handoff before the confirmation response is flushed', async () => {
  const response = new EventEmitter();
  const calls = [];
  const orchestrator = {
    async acknowledgeResponse(handoffId) { calls.push(`ack:${handoffId}`); },
    async executePending() { calls.push('execute'); },
  };
  acknowledgeRestoreAfterResponse(response, orchestrator, 'handoff-1');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, []);
  response.emit('finish');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['ack:handoff-1', 'execute']);
});
