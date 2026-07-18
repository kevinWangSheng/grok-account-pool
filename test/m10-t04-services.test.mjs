import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { M10T04DomainService } from '../src/management/domains/t04-service.mjs';
import { ManagementObservabilityService } from '../src/observability/management-service.mjs';
import { LiveEventHub } from '../src/observability/query.mjs';
import { InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';
import { ManagementMaintenanceService } from '../src/storage/maintenance-service.mjs';
import { ManagementSettingsService } from '../src/storage/settings-service.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const at = '2026-07-17T20:00:00.000Z';

async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-t04-'));
  const store = await Phase2Store.open({ dataDir: path.join(root, 'data'), now: () => new Date(at) });
  const keyProvider = new InMemoryMasterKeyProvider();
  const liveHub = new LiveEventHub({ ringSize: options.ringSize ?? 4, subscriberBacklog: options.subscriberBacklog ?? 2, latestCursor: options.latestCursor ?? 0 });
  const secretWrites = [];
  const settings = new ManagementSettingsService({ store, secretWriter: async write => secretWrites.push(write), secretConfigured: () => secretWrites.length > 0, now: () => new Date(at) });
  const maintenance = new ManagementMaintenanceService({ store, keyProvider, backupRoot: path.join(root, 'backups'), confirmationKey: 't04-confirmation-key-32-bytes-value', restoreExecutor: options.restoreExecutor, now: options.now ?? (() => new Date(at)) });
  const observability = new ManagementObservabilityService({ store, liveHub });
  const runtime = { status: () => ({ state: 'ready', ready: true }), checkHealth: async () => ({ live: true, ready: true, degraded: false, activeRequests: 0, problems: [] }) };
  const domain = new M10T04DomainService({ settings, maintenance, observability, runtime, compatibility: { productVersion: '0.1.0', protocolVersion: 'grok-cli-0.2.93' }, now: () => new Date(at) });
  t.after(async () => { await store.close(); await fs.rm(root, { recursive: true, force: true }); });
  return { root, store, keyProvider, liveHub, secretWrites, settings, maintenance, observability, domain };
}

test('settings expose typed defaults and sources, enforce CAS, restart reporting, idempotency, and write-only secrets', async t => {
  const fx = await fixture(t);
  const initial = fx.settings.read();
  assert.equal(initial.revision, 0); assert.equal(initial.items.find(item => item.name === 'management.pageSize').value, 50);
  const updated = await fx.settings.update({ changes: { 'management.pageSize': 100, 'runtime.requestTimeoutMs': 180000, 'oauth.clientSecret': 'synthetic-write-only-value' }, expectedRevision: 0, idempotencyKey: 'settings-update-00000001' });
  assert.equal(updated.revision, 1); assert.deepEqual(updated.restartRequired.sort(), ['oauth.clientSecret', 'runtime.requestTimeoutMs']);
  const secret = updated.items.find(item => item.name === 'oauth.clientSecret'); assert.equal(secret.configured, true); assert.equal('value' in secret, false);
  assert.equal(JSON.stringify(updated).includes('synthetic-write-only-value'), false); assert.equal(fx.secretWrites.length, 1);
  const replay = await fx.settings.update({ changes: { 'management.pageSize': 100, 'runtime.requestTimeoutMs': 180000, 'oauth.clientSecret': 'synthetic-write-only-value' }, expectedRevision: 0, idempotencyKey: 'settings-update-00000001' });
  assert.equal(replay.replayed, true); assert.equal(fx.secretWrites.length, 1);
  await assert.rejects(fx.settings.update({ changes: { 'management.pageSize': 25 }, expectedRevision: 1, idempotencyKey: 'settings-update-00000001' }), error => error.code === 'idempotency-conflict');
  await assert.rejects(fx.settings.update({ changes: { 'management.pageSize': 10 }, expectedRevision: 0, idempotencyKey: 'settings-update-00000002' }), error => error.code === 'compare-and-set-conflict');
  await assert.rejects(fx.settings.update({ changes: { 'management.pageSize': 0 }, expectedRevision: 1, idempotencyKey: 'settings-update-00000003' }), error => error.code === 'setting-invalid');
});

test('backup catalog, safe metadata, restore preflight and blocked live restore are durable and truthful', async t => {
  const fx = await fixture(t);
  const backup = await fx.maintenance.createBackup({ actor: 'test-verifier' });
  assert.equal(backup.status, 'succeeded'); assert.equal(backup.download.available, true);
  assert.equal(JSON.stringify(backup).includes(fx.root), false); assert.equal(JSON.stringify(backup).includes('authentication'), false);
  const preflight = await fx.maintenance.preflightRestore({ backupId: backup.backupId, actor: 'test-verifier' });
  assert.equal(preflight.status, 'preflight-passed'); assert.equal(typeof preflight.confirmation, 'string');
  const blocked = await fx.maintenance.confirmRestore({ confirmation: preflight.confirmation, actor: 'test-verifier', idempotencyKey: 'restore-confirm-00000001' });
  assert.equal(blocked.status, 'blocked'); assert.equal(blocked.reasonCode, 'runtime-restart-orchestrator-required');
  assert.equal(fx.maintenance.status(preflight.restoreId).status, 'blocked');
  const replay = await fx.maintenance.confirmRestore({ confirmation: preflight.confirmation, actor: 'test-verifier', idempotencyKey: 'restore-confirm-00000001' });
  assert.equal(replay.replayed, true); assert.equal(replay.status, 'blocked');
  const catalogRow = fx.store.getSetting('maintenance-catalog'); assert.equal(JSON.stringify(catalogRow).includes(fx.root), false);
});

test('restore confirmation validates tamper/expiry and delegates only to an explicit restart orchestrator', async t => {
  let executed;
  const fx = await fixture(t, { restoreExecutor: async input => { executed = input; return { recovered: true }; } });
  const backup = await fx.maintenance.createBackup(); const preflight = await fx.maintenance.preflightRestore({ backupId: backup.backupId });
  await assert.rejects(fx.maintenance.confirmRestore({ confirmation: `${preflight.confirmation}x`, idempotencyKey: 'restore-confirm-00000002' }), error => error.code === 'restore-confirmation-invalid');
  const result = await fx.maintenance.confirmRestore({ confirmation: preflight.confirmation, idempotencyKey: 'restore-confirm-00000003' });
  assert.equal(result.status, 'succeeded'); assert.equal(result.recovered, true); assert.equal(executed.backupId, backup.backupId);

  let now = Date.parse(at); const expiredFx = await fixture(t, { now: () => new Date(now) });
  const expiredBackup = await expiredFx.maintenance.createBackup(); const expiring = await expiredFx.maintenance.preflightRestore({ backupId: expiredBackup.backupId, ttlMs: 1000 }); now += 1001;
  await assert.rejects(expiredFx.maintenance.confirmRestore({ confirmation: expiring.confirmation, idempotencyKey: 'restore-confirm-00000004' }), error => error.code === 'restore-confirmation-expired');
});

test('audit query and durable live resume preserve order and explicit backlog gaps', async t => {
  const fx = await fixture(t, { latestCursor: 2, ringSize: 2, subscriberBacklog: 1 });
  for (let index = 0; index < 2; index += 1) {
    fx.store.ingestEvent({ eventId: crypto.randomUUID(), eventType: 'runtime.request.admitted', sequence: index, observedAt: new Date(Date.parse(at) + index).toISOString(), payload: { producer: 'M01', data: { status: 'synthetic' } } });
    fx.store.appendAudit({ auditId: crypto.randomUUID(), actorType: 'verifier', action: `fixture.${index}`, targetType: 'system', targetPseudonym: `system-${index}`, observedAt: new Date(Date.parse(at) + index).toISOString(), payload: { status: 'synthetic' } });
  }
  const page = fx.observability.auditPage({ limit: 1 }); assert.equal(page.items.length, 1); assert.ok(page.nextCursor);
  assert.equal(fx.observability.auditPage({ limit: 2, cursor: page.nextCursor }).items.length, 1);
  const resumed = fx.observability.subscribe({ afterCursor: 0 });
  assert.equal((await resumed.next()).value.cursor, 1); assert.equal((await resumed.next()).value.cursor, 2); resumed.close();
  const slow = fx.observability.subscribe({ afterCursor: 2 });
  fx.liveHub.publish({ eventId: crypto.randomUUID(), eventType: 'runtime.request.admitted', observedAt: at, correlation: {}, accountPseudonym: null }, 3);
  fx.liveHub.publish({ eventId: crypto.randomUUID(), eventType: 'runtime.request.admitted', observedAt: at, correlation: {}, accountPseudonym: null }, 4);
  assert.equal((await slow.next()).value.kind, 'gap');
});

test('T04 facade distinguishes compatibility/health/readiness and emits path-free diagnostics', async t => {
  const fx = await fixture(t);
  assert.equal(fx.domain.compatibility().status, 'supported'); assert.equal((await fx.domain.health()).status, 'healthy'); assert.equal((await fx.domain.readiness()).ready, true);
  const diagnostics = await fx.domain.diagnostics(); const download = await fx.domain.diagnosticDownload();
  assert.equal(diagnostics.observability.eventCount, 0); assert.match(download.filename, /^grok-pool-diagnostics-/); assert.equal(download.mediaType, 'application/json');
  assert.equal(download.body.includes(fx.root), false); assert.equal(download.body.includes('t04-confirmation-key'), false);
  assert.ok(Object.keys(fx.domain.handlerCandidates()).includes('confirmRestore'));
});
