import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { AccountService } from '../src/accounts/service.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const at = '2026-07-17T13:00:00.000Z';
const pseudonymKey = 'synthetic-pseudonym-key-32-bytes';
const id = index => `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;

async function fixture(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m03-'));
  const store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  const service = new AccountService({ store, pseudonymKey, now: () => new Date(at) });
  t.after(async () => { await store.close(); await fs.rm(dataDir, { recursive: true, force: true }); });
  return { dataDir, store, service };
}

function register(service, index, overrides = {}) {
  return service.register({
    id: id(index), upstreamIdentityHash: index.toString(16).padStart(64, '0'),
    idempotencyKey: `register-synthetic-${index}`, ...overrides,
  });
}

function control(service, index, operation, expectedVersion, value, suffix = '') {
  return service.control({
    accountId: id(index), operation, expectedVersion, value,
    idempotencyKey: `${operation}-synthetic-${index}-${expectedVersion}${suffix}`,
    reasonCode: `test.${operation}`,
  });
}

test('account collection supports exact 0 1 2 10 and 100 cardinalities without fixed slots', async t => {
  const { service } = await fixture(t);
  assert.equal(service.list().length, 0);
  for (let index = 1; index <= 100; index += 1) {
    register(service, index, { authorizationState: index % 2 ? 'unknown' : 'authorized' });
    if ([1, 2, 10, 100].includes(index)) assert.equal(service.list({ limit: 1000 }).length, index);
  }
  assert.equal(new Set(service.list({ limit: 1000 }).map(account => account.id)).size, 100);
});

test('enable disable drain and remove follow the complete safe transition table', async t => {
  const { service } = await fixture(t);
  register(service, 1);
  assert.equal(control(service, 1, 'drain', 1).account.administrative_state, 'draining');
  assert.throws(() => control(service, 1, 'drain', 2, undefined, '-again'), error => error.code === 'invalid-transition');
  assert.equal(control(service, 1, 'enable', 2).account.administrative_state, 'enabled');
  assert.equal(control(service, 1, 'disable', 3).account.administrative_state, 'disabled');
  assert.throws(() => control(service, 1, 'disable', 4, undefined, '-again'), error => error.code === 'invalid-transition');
  const removed = control(service, 1, 'remove', 4);
  assert.equal(removed.account.administrative_state, 'removed');
  assert.equal(removed.result.vaultCleanupEffect, 'delete-required-by-m03-t02-m09-t02');
  assert.throws(() => control(service, 1, 'enable', 5), error => error.code === 'account-removed');
});

test('drain and disable preserve bindings while remove fails until M05 releases them', async t => {
  const { store, service } = await fixture(t);
  register(service, 1);
  const conversationId = id(500);
  store.createConversation({ id: conversationId, clientId: id(501), at });
  store.bindConversation({ conversationId, accountId: id(1), at });
  const drained = control(service, 1, 'drain', 1);
  assert.equal(drained.result.bindingEffect, 'preserve-existing-block-new');
  const disabled = control(service, 1, 'disable', 2);
  assert.equal(disabled.result.bindingEffect, 'preserve-existing-manual-block-new');
  assert.throws(() => control(service, 1, 'remove', 3), error => error.code === 'account-has-bindings');
  store.bindConversation({ conversationId, accountId: id(1), expectedVersion: 1, state: 'released', at });
  assert.equal(control(service, 1, 'remove', 3, undefined, '-after-release').account.administrative_state, 'removed');
});

test('label priority and weight validate boundaries and mutate atomically by version', async t => {
  const { store, service } = await fixture(t);
  register(service, 1);
  assert.equal(control(service, 1, 'set-label', 1, 'primary').account.label, 'primary');
  assert.equal(control(service, 1, 'set-priority', 2, -1000).account.priority, -1000);
  assert.equal(control(service, 1, 'set-weight', 3, 0.01).account.weight, 0.01);
  for (const [operation, value, version] of [['set-label', 'x'.repeat(201), 4], ['set-priority', 1001, 4], ['set-weight', 0, 4]]) {
    assert.throws(() => control(service, 1, operation, version, value, `-${operation}`), error => error.code.startsWith('invalid-'));
  }
  assert.equal(store.getAccount(id(1)).version, 4);
});

test('same idempotency key replays one result and never appends a second audit', async t => {
  const { store, service } = await fixture(t);
  const first = register(service, 1);
  const replay = register(service, 1);
  assert.equal(first.replayed, false);
  assert.equal(replay.replayed, true);
  assert.equal(replay.auditId, first.auditId);
  assert.equal(store.rawForVerification('SELECT count(*) AS count FROM accounts')[0].count, 1);
  assert.equal(store.rawForVerification('SELECT count(*) AS count FROM audit_events')[0].count, 1);
  assert.throws(() => service.control({ accountId: id(1), operation: 'drain', expectedVersion: 1, idempotencyKey: 'register-synthetic-1', reasonCode: 'test.drain' }), error => error.code === 'idempotency-conflict');
});

test('conflicting concurrent-intent controls have one CAS winner and coherent audit', async t => {
  const { store, service } = await fixture(t);
  register(service, 1);
  const winner = control(service, 1, 'drain', 1, undefined, '-winner');
  assert.equal(winner.account.version, 2);
  assert.throws(() => control(service, 1, 'disable', 1, undefined, '-loser'), error => error.code === 'compare-and-set-conflict');
  assert.equal(store.getAccount(id(1)).administrative_state, 'draining');
  assert.equal(store.rawForVerification('SELECT count(*) AS count FROM audit_events')[0].count, 2);
});

test('audits are pseudonymous content-free and contain complete state effects', async t => {
  const { store, service } = await fixture(t);
  const outcome = register(service, 1, { label: 'private display label' });
  const audit = store.getAudit(outcome.auditId);
  assert.match(audit.target_pseudonym, /^acct-[0-9a-f]{16}$/);
  assert.equal(audit.payload_json.includes(id(1)), false);
  assert.equal(audit.payload_json.includes('private display label'), false);
  assert.equal(audit.payload_json.includes('upstream_identity'), false);
  const payload = JSON.parse(audit.payload_json);
  assert.deepEqual({ previous: payload.previousAdministrativeState, next: payload.newAdministrativeState, admission: payload.schedulerAdmission }, { previous: null, next: 'enabled', admission: 'administratively-allowed' });
});

test('duplicate upstream identity and invalid operations leave collection unchanged', async t => {
  const { store, service } = await fixture(t);
  register(service, 1);
  assert.throws(() => register(service, 2, { upstreamIdentityHash: '1'.padStart(64, '0') }), error => error.code === 'storage-conflict');
  assert.throws(() => service.control({ accountId: id(1), operation: 'erase', expectedVersion: 1, idempotencyKey: 'erase-synthetic-1', reasonCode: 'test.erase' }), error => error.code === 'unsupported-operation');
  assert.equal(store.rawForVerification('SELECT count(*) AS count FROM accounts')[0].count, 1);
});

test('committed controls and audit history survive a store and service restart', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m03-restart-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  let store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  let service = new AccountService({ store, pseudonymKey, now: () => new Date(at) });
  register(service, 1);
  control(service, 1, 'drain', 1);
  await store.close();
  store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  service = new AccountService({ store, pseudonymKey, now: () => new Date(at) });
  assert.equal(service.list()[0].administrative_state, 'draining');
  assert.equal(store.rawForVerification('SELECT count(*) AS count FROM audit_events')[0].count, 2);
  assert.equal(control(service, 1, 'drain', 1).replayed, true);
  await store.close();
});
