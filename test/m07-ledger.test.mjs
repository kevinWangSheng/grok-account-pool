import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import { accountingVocabulary, classifyCapacitySignal } from '../src/accounting/ledger.mjs';
import { quotaObservationEvent, usageObservationEvent } from '../src/accounting/observability.mjs';
import { AccountPseudonymizer, EventIngestor } from '../src/observability/events.mjs';
import { accountingFixture, createGraph, fixedAt } from './helpers/m07-fixture.mjs';

test('capacity classification separates accepted classes and keeps bare 429 ambiguous', () => {
  const cases = [
    [{ discriminator: 'quota_exhausted' }, 'quota-exhausted'],
    [{ httpStatus: 429 }, 'rate-limit-or-exhaustion'],
    [{ discriminator: 'concurrency-limit', httpStatus: 429 }, 'concurrency-limited'],
    [{ httpStatus: 401 }, 'authorization-invalid'],
    [{ discriminator: 'feature-not-in-plan', httpStatus: 403 }, 'plan-restricted'],
    [{ httpStatus: 503 }, 'upstream-overload'],
    [{ authoritativeRemaining: 0 }, 'quota-exhausted'],
    [{ authoritativeRemaining: 1 }, 'available'],
    [{}, 'unknown'],
  ];
  for (const [signal, expected] of cases) assert.equal(classifyCapacitySignal(signal).capacityClass, expected);
  assert.equal(new Set(cases.map(([, value]) => value)).size, accountingVocabulary.capacityClasses.length);
});

test('quota ledger preserves source scope unit quality freshness unknown and exact idempotency', async t => {
  const { store, ledger } = await accountingFixture(t);
  const graph = createGraph(store);
  const qualities = ['authoritative', 'derived', 'estimated', 'unknown'];
  const freshness = ['fresh', 'stale', 'unknown'];
  let index = 0;
  for (const quality of qualities) for (const state of freshness) {
    const sourceObservationId = `quota-matrix-${index++}`;
    const result = ledger.ingestQuota({ sourceObservationId, accountId: graph.accountId, conversationId: graph.conversationId, modelId: 'grok-test', scope: 'conversation', metric: `requests.remaining.${index}`, value: quality === 'unknown' ? null : index, unit: 'requests', source: 'synthetic-header', quality, freshness: state, freshUntil: state === 'fresh' ? '2026-07-17T12:05:00.000Z' : null, observedAt: fixedAt });
    assert.equal(result.inserted, true);
  }
  const replay = ledger.ingestQuota({ sourceObservationId: 'quota-matrix-0', accountId: graph.accountId, conversationId: graph.conversationId, modelId: 'grok-test', scope: 'conversation', metric: 'requests.remaining.1', value: 1, unit: 'requests', source: 'synthetic-header', quality: 'authoritative', freshness: 'fresh', freshUntil: '2026-07-17T12:05:00.000Z', observedAt: fixedAt });
  assert.equal(replay.inserted, false);
  assert.throws(() => ledger.ingestQuota({ sourceObservationId: 'quota-matrix-0', accountId: graph.accountId, metric: 'contradiction', value: 7, unit: 'requests', source: 'synthetic', quality: 'authoritative', observedAt: fixedAt }), error => error.code === 'idempotency-conflict');
  assert.throws(() => ledger.ingestQuota({ sourceObservationId: 'unknown-with-value', accountId: graph.accountId, metric: 'requests.remaining', value: 1, unit: 'requests', source: 'synthetic', quality: 'unknown' }), error => error.code === 'unknown-value-conflict');
  assert.equal(store.listQuotaObservations({ accountId: graph.accountId }).length, 12);
});

test('usage ledger attributes retries migration and cancellation without fabricating absent categories', async t => {
  const { store, ledger } = await accountingFixture(t);
  const first = createGraph(store);
  const secondAccount = crypto.randomUUID();
  store.createAccount({ id: secondAccount, upstreamIdentityHash: 'b'.repeat(64), at: fixedAt });
  store.transitionTurn(first.turnId, 'admitted', 'completed', '2026-07-17T12:00:30.000Z');
  const retry = createGraph(store, { accountId: first.accountId, conversationId: first.conversationId, clientId: first.clientId, createAccount: false });
  store.transitionTurn(retry.turnId, 'admitted', 'completed', '2026-07-17T12:01:30.000Z');
  const migrated = createGraph(store, { accountId: secondAccount, conversationId: first.conversationId, clientId: first.clientId, createAccount: false });
  const one = ledger.ingestUsage({ sourceObservationId: 'usage-success', attemptId: first.attemptId, modelId: 'grok-test', tokens: { input: 10, output: 4 }, source: 'synthetic-sse', observedAt: fixedAt });
  assert.deepEqual(one.suppliedCategories, ['input', 'output']);
  assert.deepEqual(one.missingCategories, ['reasoning', 'cached', 'total']);
  ledger.ingestUsage({ sourceObservationId: 'usage-retry', attemptId: retry.attemptId, modelId: 'grok-test', tokens: { input: 10 }, source: 'synthetic-sse', observedAt: '2026-07-17T12:01:00.000Z' });
  ledger.ingestUsage({ sourceObservationId: 'usage-partial', attemptId: retry.attemptId, modelId: 'grok-test', tokens: { output: null }, source: 'synthetic-sse', quality: 'unknown', freshness: 'unknown', observedAt: '2026-07-17T12:01:00.000Z' });
  ledger.ingestUsage({ sourceObservationId: 'usage-migration', attemptId: migrated.attemptId, modelId: 'grok-test', tokens: { total: 18 }, source: 'synthetic-sse', observedAt: '2026-07-17T12:02:00.000Z' });
  store.completeAttempt(retry.attemptId, { state: 'cancelled', outputBoundary: 'no-output', sideEffectState: 'none', at: '2026-07-17T12:01:01.000Z' });
  const replay = ledger.ingestUsage({ sourceObservationId: 'usage-success', attemptId: first.attemptId, modelId: 'grok-test', tokens: { input: 10, output: 4 }, source: 'synthetic-sse', observedAt: fixedAt });
  assert.equal(replay.rows.every(row => row.inserted === false), true);
  const rows = store.listUsageObservations({ conversationId: first.conversationId });
  assert.equal(rows.length, 5);
  assert.deepEqual(new Set(rows.map(row => row.account_id)), new Set([first.accountId, secondAccount]));
  assert.equal(rows.every(row => row.request_id && row.attempt_id && row.conversation_id), true);
  assert.equal(rows.some(row => row.category === 'reasoning'), false);
});

test('corrections are immutable single-successor chains and do not rewrite source rows', async t => {
  const { store, ledger } = await accountingFixture(t);
  const graph = createGraph(store);
  const original = ledger.ingestUsage({ sourceObservationId: 'partial', attemptId: graph.attemptId, tokens: { output: null }, source: 'synthetic', quality: 'unknown', freshness: 'unknown', observedAt: fixedAt });
  const originalId = original.rows[0].id;
  const correction = ledger.ingestUsage({ sourceObservationId: 'late-complete', attemptId: graph.attemptId, tokens: { output: 9 }, source: 'synthetic', quality: 'authoritative', correctionOf: { output: originalId }, observedAt: '2026-07-17T12:05:00.000Z' });
  assert.equal(store.getUsageObservation(originalId).token_count, null);
  assert.equal(store.getUsageObservation(correction.rows[0].id).correction_of_id, originalId);
  assert.throws(() => ledger.ingestUsage({ sourceObservationId: 'contradictory-correction', attemptId: graph.attemptId, tokens: { output: 11 }, source: 'synthetic', quality: 'authoritative', correctionOf: { output: originalId }, observedAt: '2026-07-17T12:06:00.000Z' }), error => error.code === 'storage-conflict');
});

test('ledger supports 0 1 2 10 and 100 accounts without fixed identities', async t => {
  const { store, ledger } = await accountingFixture(t);
  assert.equal(store.listQuotaObservations().length, 0);
  for (let index = 1; index <= 100; index += 1) {
    const accountId = `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
    store.createAccount({ id: accountId, upstreamIdentityHash: index.toString(16).padStart(64, '0'), at: fixedAt });
    ledger.ingestQuota({ sourceObservationId: `account-${index}`, accountId, metric: 'requests.remaining', value: index, unit: 'requests', source: 'synthetic-header', quality: 'authoritative', freshness: 'fresh', observedAt: fixedAt });
    if ([1, 2, 10, 100].includes(index)) assert.equal(store.listQuotaObservations().length, index);
  }
});

test('ledger rows map to correlated content-free M08 events with pseudonymous accounts', async t => {
  const { store, ledger } = await accountingFixture(t);
  const graph = createGraph(store);
  const pseudonymizer = new AccountPseudonymizer('m07-test-pseudonym-key-32-bytes');
  const quotaResult = ledger.ingestQuota({ sourceObservationId: 'event-quota', accountId: graph.accountId, conversationId: graph.conversationId, modelId: 'grok-test', scope: 'conversation', metric: 'tokens.remaining', value: 7, unit: 'tokens', source: 'synthetic-header', quality: 'authoritative', freshness: 'fresh', observedAt: fixedAt });
  const usageResult = ledger.ingestUsage({ sourceObservationId: 'event-usage', attemptId: graph.attemptId, modelId: 'grok-test', tokens: { total: 3 }, source: 'synthetic-sse', observedAt: fixedAt });
  const quotaEvent = quotaObservationEvent(store.getQuotaObservation(quotaResult.id), { sequence: 0, pseudonymizer });
  const usageEvent = usageObservationEvent(store.getUsageObservation(usageResult.rows[0].id), { sequence: 1, pseudonymizer });
  const ingestor = new EventIngestor(store);
  assert.equal(ingestor.ingest(quotaEvent).inserted, true);
  assert.equal(ingestor.ingest(usageEvent).inserted, true);
  assert.equal(quotaEvent.accountPseudonym.startsWith('acct-'), true);
  assert.equal(JSON.stringify([quotaEvent, usageEvent]).includes(graph.accountId), false);
  assert.equal(usageEvent.correlation.attemptId, graph.attemptId);
  assert.equal(usageEvent.data.freshness, 'fresh');
});
