import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { AccountService } from '../src/accounts/service.mjs';
import {
  AccountPseudonymizer, allEventTypes, createOperationalEvent, EventIngestor,
  normalizeAdministrativeAudit, normalizeProtocolEvent, operationalEventTypes,
  validateObservabilityEvent,
} from '../src/observability/events.mjs';
import { compatibilityForClient, createProtocolEvent } from '../src/protocol/adapter.mjs';
import { createRequestContext } from '../src/runtime/request-context.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const at = '2026-07-17T15:00:00.000Z';
const ids = {
  account: '20000000-0000-4000-8000-000000000001',
  client: '20000000-0000-4000-8000-000000000002',
  conversation: '20000000-0000-4000-8000-000000000003',
  turn: '20000000-0000-4000-8000-000000000004',
  request: '20000000-0000-4000-8000-000000000005',
  attempt: '20000000-0000-4000-8000-000000000006',
  migration: '20000000-0000-4000-8000-000000000007',
};
const pseudonymKey = 'm08-synthetic-pseudonym-key-32';

async function fixture(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m08-'));
  const store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  store.createAccount({ id: ids.account, upstreamIdentityHash: 'd'.repeat(64), at });
  store.createConversation({ id: ids.conversation, clientId: ids.client, at });
  store.createTurn({ id: ids.turn, conversationId: ids.conversation, operation: 'new', at });
  store.createRequest({ id: ids.request, turnId: ids.turn, routeClass: 'model', at });
  store.createAttempt({ id: ids.attempt, requestId: ids.request, accountId: ids.account, ordinal: 1, at });
  const ingestor = new EventIngestor(store);
  t.after(async () => { await store.close(); await fs.rm(dataDir, { recursive: true, force: true }); });
  return { dataDir, store, ingestor };
}

const dataByType = Object.freeze({
  'runtime.request.admitted': { routeClass: 'model', deadlineAt: at, clientVersion: '0.2.93' },
  'runtime.request.completed': { outcome: 'completed', status: 200, durationMs: 12 },
  'account.control.changed': { operation: 'drain', reasonCode: 'operator', previousVersion: 1, newVersion: 2, schedulerAdmission: 'blocked', bindingEffect: 'preserve-existing-block-new', vaultCleanupEffect: 'unchanged' },
  'account.authorization.changed': { previousState: 'unknown', newState: 'authorized', reasonCode: 'login', source: 'oidc', quality: 'authoritative' },
  'scheduler.candidates.built': { candidateCount: 2, excludedCount: 1, policyVersion: 'v1' },
  'scheduler.selection.made': { reasonCode: 'weighted', policyVersion: 'v1', candidateCount: 2 },
  'scheduler.binding.changed': { state: 'active', reasonCode: 'first-turn', version: 1 },
  'scheduler.health.changed': { previousState: 'healthy', newState: 'cooldown', reasonCode: 'typed-rate-limit' },
  'conversation.lifecycle.changed': { operation: 'resume', previousState: 'active', newState: 'active', contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'unknown', version: 2 },
  'recovery.decision.made': { outcome: 'manual-action', reasonCode: 'ownership-unknown', policyVersion: 'v1', inputQuality: 'unknown' },
  'recovery.migration.changed': { previousState: 'proposed', newState: 'manual-action', reasonCode: 'ownership-unknown', attemptCount: 0, contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'unknown', version: 2 },
  'accounting.quota.observed': { sourceObservationId: 'quota-1', metric: 'remaining', value: null, unit: 'tokens', source: 'missing', quality: 'unknown', freshness: 'unknown', scope: 'account', modelId: null, capacityClass: 'unknown', freshUntil: null, resetAt: null },
  'accounting.usage.observed': { sourceObservationId: 'usage-1', category: 'input', value: 12, unit: 'tokens', source: 'response-body', quality: 'authoritative', freshness: 'fresh', modelId: 'grok-test' },
  'audit.mutation': { action: 'account.drain', actorType: 'operator', targetType: 'account', reasonCode: 'operator', previousVersion: 1, newVersion: 2 },
});

function operational(eventType, sequence, overrides = {}) {
  return createOperationalEvent({
    eventType, sourceObservationId: `source-${sequence}`, sequence, observedAt: at,
    producer: eventType.startsWith('accounting.') ? 'M07' : eventType.startsWith('recovery.') ? 'M06' : eventType.startsWith('conversation.') ? 'M05' : eventType.startsWith('scheduler.') ? 'M04' : eventType.startsWith('account.') || eventType === 'audit.mutation' ? 'M03' : 'M01',
    requestId: ids.request, attemptId: ids.attempt, turnId: ids.turn,
    conversationId: ids.conversation, migrationId: eventType.startsWith('recovery.migration') ? ids.migration : null,
    accountPseudonym: 'acct-0123456789abcdef', data: dataByType[eventType], ...overrides,
  });
}

test('event catalog covers every declared operational and protocol producer surface', () => {
  assert.equal(operationalEventTypes.length, 14);
  for (const type of Object.keys(dataByType)) assert.equal(operationalEventTypes.includes(type), true, type);
  for (const type of ['protocol.request.observed', 'protocol.stream.boundary', 'protocol.error.normalized', 'protocol.usage.observed']) assert.equal(allEventTypes.includes(type), true, type);
  assert.equal(new Set(allEventTypes).size, allEventTypes.length);
});

test('all operational event schemas validate and persist with complete correlation', async t => {
  const { store, ingestor } = await fixture(t);
  let sequence = 0;
  for (const type of operationalEventTypes) {
    const event = operational(type, sequence);
    assert.equal(validateObservabilityEvent(event), event);
    assert.equal(ingestor.ingest(event).inserted, true);
    sequence += 1;
  }
  const rows = store.listEvents({ requestId: ids.request, limit: 100 });
  assert.equal(rows.length, operationalEventTypes.length);
  assert.deepEqual(rows.map(row => row.sequence), [...Array(operationalEventTypes.length).keys()]);
  for (const row of rows) {
    assert.equal(row.request_id, ids.request);
    assert.equal(row.turn_id, ids.turn);
    assert.equal(row.attempt_id, ids.attempt);
    assert.equal(JSON.parse(row.payload_json).accountPseudonym, 'acct-0123456789abcdef');
  }
});

test('protocol v1 events normalize into M08 without losing version quality or correlation', async t => {
  const { store, ingestor } = await fixture(t);
  const context = createRequestContext({
    requestId: ids.request, turnId: ids.turn, conversationId: ids.conversation,
    routeClass: 'model', clientVersion: { value: '0.2.93', source: 'wrapper' }, now: () => Date.parse(at),
  });
  const source = createProtocolEvent({
    context, attemptId: ids.attempt, eventType: 'protocol.usage.observed',
    compatibility: compatibilityForClient('0.2.93'), sourceObservationId: 'protocol-usage-1', observedAt: at,
    data: { sourceObservationId: 'protocol-usage-1', metrics: { inputTokens: { value: 4, unit: 'tokens', source: 'response-body', quality: 'authoritative', observedAt: at } } },
  });
  const event = normalizeProtocolEvent(source, { sequence: 0, accountPseudonym: 'acct-0123456789abcdef' });
  assert.equal(event.eventId.startsWith('evt_'), true);
  assert.equal(event.correlation.attemptId, ids.attempt);
  assert.equal(ingestor.ingest(event).inserted, true);
  const payload = JSON.parse(store.listEvents({ requestId: ids.request })[0].payload_json);
  assert.equal(payload.data.compatibility.status, 'conditional');
  assert.equal(payload.data.protocolData.metrics.inputTokens.quality, 'authoritative');
});

test('semantic idempotency accepts exact duplicate and rejects changed or colliding observations', async t => {
  const { store, ingestor } = await fixture(t);
  const event = operational('runtime.request.admitted', 0);
  assert.equal(ingestor.ingest(event).inserted, true);
  assert.equal(ingestor.ingest(event).inserted, false);
  const changed = Object.freeze({ ...event, data: Object.freeze({ ...event.data, clientVersion: 'changed' }) });
  assert.throws(() => ingestor.ingest(changed), error => error.code === 'idempotency-conflict');
  const colliding = createOperationalEvent({
    ...event, sourceObservationId: 'different-source', eventType: 'runtime.request.admitted', sequence: 0,
    requestId: ids.request, attemptId: ids.attempt, turnId: ids.turn, conversationId: ids.conversation,
    data: dataByType['runtime.request.admitted'],
  });
  assert.throws(() => ingestor.ingest(colliding), error => error.code === 'storage-conflict');
  assert.equal(store.listEvents({ requestId: ids.request }).length, 1);
});

test('late and out-of-order events remain ordered by sequence while missing causal parent fails explicitly', async t => {
  const { store, ingestor } = await fixture(t);
  const later = operational('runtime.request.completed', 2);
  const parent = operational('runtime.request.admitted', 0);
  const child = operational('scheduler.candidates.built', 1, { causalEventId: parent.eventId });
  ingestor.ingest(later);
  assert.throws(() => ingestor.ingest(child), error => error.code === 'storage-reference-missing');
  ingestor.ingest(parent);
  assert.equal(ingestor.ingest(child).inserted, true);
  assert.deepEqual(store.listEvents({ requestId: ids.request }).map(row => row.sequence), [0, 1, 2]);
  assert.equal(store.listEvents({ requestId: ids.request })[1].causal_event_id, parent.eventId);
});

test('account pseudonyms are stable keyed opaque and never accept a direct account field', () => {
  const first = new AccountPseudonymizer(pseudonymKey);
  const second = new AccountPseudonymizer('different-synthetic-key-32-byte');
  assert.equal(first.forAccount(ids.account), first.forAccount(ids.account));
  assert.notEqual(first.forAccount(ids.account), second.forAccount(ids.account));
  assert.match(first.forAccount(ids.account), /^acct-[0-9a-f]{16}$/);
  const mutableKey = Buffer.from('mutable-pseudonym-key-32-bytes!!'); const defensive = new AccountPseudonymizer(mutableKey); const beforeMutation = defensive.forAccount(ids.account); mutableKey.fill(0); assert.equal(defensive.forAccount(ids.account), beforeMutation);
  assert.throws(() => createOperationalEvent({
    eventType: 'runtime.request.completed', sourceObservationId: 'bad-account', sequence: 0,
    observedAt: at, producer: 'M01', data: { ...dataByType['runtime.request.completed'], accountId: ids.account },
  }), error => error.code === 'forbidden-field');
});

test('every credential and content class is rejected without echoing its canary', () => {
  const cases = [
    { authorization: 'canary-a' }, { credential: 'canary-b' }, { refreshToken: 'canary-c' },
    { access_token: 'canary-d' }, { prompt: 'canary-e' }, { responseBody: 'canary-f' },
    { toolArguments: 'canary-g' }, { toolResult: 'canary-h' }, { value: 'Bearer canary-i' },
  ];
  for (const [index, forbidden] of cases.entries()) {
    let caught;
    try {
      createOperationalEvent({
        eventType: 'runtime.request.completed', sourceObservationId: `bad-${index}`, sequence: index,
        observedAt: at, producer: 'M01', data: { ...dataByType['runtime.request.completed'], ...forbidden },
      });
    } catch (error) { caught = error; }
    assert.ok(caught);
    assert.equal(caught.message.includes(Object.values(forbidden)[0]), false);
  }
});

test('strict fields versions qualities identities and unknown numeric values fail closed', () => {
  assert.throws(() => operational('runtime.request.completed', 0, { data: { ...dataByType['runtime.request.completed'], extra: true } }), error => error.code === 'event-field-unknown');
  assert.throws(() => createOperationalEvent({ eventType: 'accounting.quota.observed', sourceObservationId: 'unknown-value', sequence: 0, observedAt: at, producer: 'M07', data: { ...dataByType['accounting.quota.observed'], value: 1 } }), error => error.code === 'event-unknown-value-conflict');
  assert.throws(() => normalizeProtocolEvent({ contractVersion: 'old' }, { sequence: 0 }), error => error.code === 'protocol-event-version-unsupported');
  const event = operational('runtime.request.admitted', 0);
  assert.throws(() => validateObservabilityEvent({ ...event, contractVersion: 'future' }), error => error.code === 'event-version-unsupported');
  assert.throws(() => createOperationalEvent({ eventType: 'runtime.request.admitted', sourceObservationId: 'bad-id', sequence: 0, observedAt: at, producer: 'M01', requestId: 'default', data: dataByType['runtime.request.admitted'] }), error => error.code === 'correlation-invalid');
});

test('M03 immutable audit normalizes to one pseudonymous M08 audit event', async t => {
  const { store, ingestor } = await fixture(t);
  const service = new AccountService({ store, pseudonymKey, now: () => new Date(at) });
  const outcome = service.control({ accountId: ids.account, operation: 'drain', expectedVersion: 1, idempotencyKey: 'm08-audit-normalize', reasonCode: 'test.drain' });
  const audit = store.getAudit(outcome.auditId);
  const event = normalizeAdministrativeAudit(audit, { sequence: 0 });
  assert.equal(event.eventType, 'audit.mutation');
  assert.equal(event.accountPseudonym, audit.target_pseudonym);
  assert.equal(ingestor.ingest(event).inserted, true);
  const row = store.rawForVerification("SELECT * FROM events WHERE event_type='audit.mutation'")[0];
  assert.equal(row.payload_json.includes(ids.account), false);
  assert.equal(JSON.parse(row.payload_json).data.action, 'account.drain');
});

test('event ingestion remains idempotent and correlated after storage restart', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m08-restart-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  let store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  store.createAccount({ id: ids.account, upstreamIdentityHash: 'e'.repeat(64), at });
  store.createConversation({ id: ids.conversation, clientId: ids.client, at });
  store.createTurn({ id: ids.turn, conversationId: ids.conversation, operation: 'new', at });
  store.createRequest({ id: ids.request, turnId: ids.turn, routeClass: 'model', at });
  store.createAttempt({ id: ids.attempt, requestId: ids.request, accountId: ids.account, ordinal: 1, at });
  const event = operational('runtime.request.admitted', 0);
  new EventIngestor(store).ingest(event);
  await store.close();
  store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  assert.equal(new EventIngestor(store).ingest(event).inserted, false);
  assert.equal(store.listEvents({ requestId: ids.request })[0].event_id, event.eventId);
  await store.close();
});
