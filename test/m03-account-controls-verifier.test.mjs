import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { AccountService } from '../src/accounts/service.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const at = '2026-07-17T14:00:00.000Z';
const key = 'independent-verifier-key-32-bytes';
const uuid = number => `10000000-0000-4000-8000-${number.toString(16).padStart(12, '0')}`;

async function clean(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m03-v01-'));
  const store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  const service = new AccountService({ store, pseudonymKey: key, now: () => new Date(at) });
  t.after(async () => { await store.close(); await fs.rm(dataDir, { recursive: true, force: true }); });
  return { store, service };
}

function add(service, number) {
  return service.register({ id: uuid(number), upstreamIdentityHash: number.toString(16).padStart(64, '0'), idempotencyKey: `verify-register-${number}` });
}

function mutate(service, number, operation, version, suffix) {
  return service.control({ accountId: uuid(number), operation, expectedVersion: version, idempotencyKey: `verify-${number}-${operation}-${suffix}`, reasonCode: `verify.${operation}` });
}

async function accountInState(t, state, number) {
  const fixture = await clean(t);
  add(fixture.service, number);
  if (state === 'disabled' || state === 'removed') mutate(fixture.service, number, 'disable', 1, 'setup-disabled');
  else if (state === 'draining') mutate(fixture.service, number, 'drain', 1, 'setup-draining');
  if (state === 'removed') mutate(fixture.service, number, 'remove', 2, 'setup-removed');
  return fixture;
}

test('M03-V01 independently reproduces every administrative state transition cell', async t => {
  const expected = {
    enabled: { enable: 'invalid-transition', disable: 'disabled', drain: 'draining', remove: 'invalid-transition' },
    disabled: { enable: 'enabled', disable: 'invalid-transition', drain: 'invalid-transition', remove: 'removed' },
    draining: { enable: 'enabled', disable: 'disabled', drain: 'invalid-transition', remove: 'invalid-transition' },
    removed: { enable: 'account-removed', disable: 'account-removed', drain: 'account-removed', remove: 'account-removed' },
  };
  let number = 100;
  for (const [source, operations] of Object.entries(expected)) {
    for (const [operation, outcome] of Object.entries(operations)) {
      number += 1;
      const { store, service } = await accountInState(t, source, number);
      const current = store.getAccount(uuid(number));
      if (outcome.includes('transition') || outcome === 'account-removed') {
        assert.throws(() => mutate(service, number, operation, current.version, 'cell'), error => error.code === outcome, `${source}->${operation}`);
        assert.equal(store.getAccount(uuid(number)).version, current.version);
      } else {
        const result = mutate(service, number, operation, current.version, 'cell');
        assert.equal(result.account.administrative_state, outcome, `${source}->${operation}`);
        assert.equal(result.account.version, current.version + 1);
      }
    }
  }
});

test('M03-V01 independently verifies cardinality bounds identity and metadata controls', async t => {
  const { store, service } = await clean(t);
  const checkpoints = new Set([1, 2, 10, 100]);
  assert.equal(service.list().length, 0);
  for (let number = 1; number <= 100; number += 1) {
    add(service, number);
    if (checkpoints.has(number)) assert.equal(service.list({ limit: 1000 }).length, number);
  }
  const before = store.getAccount(uuid(1));
  assert.equal(service.control({ accountId: uuid(1), operation: 'set-priority', expectedVersion: before.version, value: 1000, idempotencyKey: 'verify-priority-boundary', reasonCode: 'verify.priority' }).account.priority, 1000);
  const afterPriority = store.getAccount(uuid(1));
  assert.equal(service.control({ accountId: uuid(1), operation: 'set-weight', expectedVersion: afterPriority.version, value: 1000, idempotencyKey: 'verify-weight-boundary', reasonCode: 'verify.weight' }).account.weight, 1000);
  assert.equal(new Set(service.list({ limit: 1000 }).map(row => row.upstream_identity_hash)).size, 100);
});

test('M03-V01 independently challenges binding gate CAS idempotency and audit cardinality', async t => {
  const { store, service } = await clean(t);
  add(service, 1);
  const conversationId = uuid(900);
  store.createConversation({ id: conversationId, clientId: uuid(901), at });
  store.bindConversation({ conversationId, accountId: uuid(1), at });
  mutate(service, 1, 'disable', 1, 'disable');
  assert.throws(() => mutate(service, 1, 'remove', 2, 'blocked-remove'), error => error.code === 'account-has-bindings');
  assert.throws(() => mutate(service, 1, 'enable', 1, 'stale'), error => error.code === 'compare-and-set-conflict');
  const replay1 = mutate(service, 1, 'enable', 2, 'replay');
  const replay2 = mutate(service, 1, 'enable', 2, 'replay');
  assert.equal(replay1.replayed, false);
  assert.equal(replay2.replayed, true);
  assert.equal(replay1.auditId, replay2.auditId);
  assert.equal(store.rawForVerification('SELECT count(*) AS count FROM audit_events')[0].count, 3);
  for (const audit of store.rawForVerification('SELECT * FROM audit_events')) {
    assert.match(audit.target_pseudonym, /^acct-[0-9a-f]{16}$/);
    assert.equal(audit.payload_json.includes(uuid(1)), false);
    assert.equal(/token|credential|prompt|response.?body/i.test(audit.payload_json), false);
  }
});

test('M03-V01 independently reproduces restart and exact idempotent response', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m03-v01-restart-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  let store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  let service = new AccountService({ store, pseudonymKey: key, now: () => new Date(at) });
  add(service, 1);
  const first = mutate(service, 1, 'drain', 1, 'restart-replay');
  await store.close();
  store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  service = new AccountService({ store, pseudonymKey: key, now: () => new Date(at) });
  const replay = mutate(service, 1, 'drain', 1, 'restart-replay');
  assert.equal(replay.replayed, true);
  assert.equal(replay.auditId, first.auditId);
  assert.equal(replay.result.newAdministrativeState, 'draining');
  assert.equal(store.getAccount(uuid(1)).administrative_state, 'draining');
  await store.close();
});
