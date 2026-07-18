import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import test from 'node:test';

import { AccountingLedger } from '../src/accounting/ledger.mjs';
import { AccountingReconciler } from '../src/accounting/reconciliation.mjs';
import { Phase2Store } from '../src/storage/store.mjs';
import { accountingFixture, createGraph, fixedAt } from './helpers/m07-fixture.mjs';

test('aggregates reconcile active correction leaves across account model session request and attempt', async t => {
  const { store, ledger, reconciler } = await accountingFixture(t);
  const graph = createGraph(store);
  const first = ledger.ingestUsage({ sourceObservationId: 'first', attemptId: graph.attemptId, modelId: 'grok-a', tokens: { input: 8, output: { value: null, quality: 'unknown', freshness: 'unknown' }, total: 10 }, source: 'synthetic', observedAt: fixedAt });
  ledger.ingestUsage({ sourceObservationId: 'first-corrected', attemptId: graph.attemptId, modelId: 'grok-a', tokens: { output: 2 }, source: 'synthetic', quality: 'authoritative', correctionOf: { output: first.rows.find(row => store.getUsageObservation(row.id).category === 'output').id }, observedAt: '2026-07-17T12:01:00.000Z' });
  ledger.ingestUsage({ sourceObservationId: 'late', attemptId: graph.attemptId, modelId: 'grok-a', tokens: { input: 3 }, source: 'synthetic', quality: 'authoritative', observedAt: '2026-07-17T12:02:00.000Z' });
  const [aggregate] = reconciler.aggregateUsage({ dimensions: ['account_id', 'model_id', 'conversation_id', 'request_id', 'attempt_id'] });
  assert.equal(aggregate.categories.input.knownTotal, 11);
  assert.equal(aggregate.categories.output.knownTotal, 2);
  assert.equal(aggregate.categories.output.unknownCount, 0);
  assert.equal(aggregate.categories.total.knownTotal, 10);
  assert.equal(reconciler.activeLedger().usage.length, 4);
});

test('capacity snapshots preserve authoritative precedence degrade freshness and retain reset history', async t => {
  const { store, ledger, reconciler, clock } = await accountingFixture(t);
  const graph = createGraph(store);
  ledger.ingestQuota({ sourceObservationId: 'exhausted', accountId: graph.accountId, modelId: 'grok-a', metric: 'tokens.remaining', value: 0, unit: 'tokens', source: 'synthetic-header', quality: 'authoritative', freshness: 'fresh', freshUntil: '2026-07-17T12:10:00.000Z', resetAt: '2026-07-17T12:15:00.000Z', observedAt: fixedAt });
  ledger.ingestQuota({ sourceObservationId: 'newer-estimate', accountId: graph.accountId, modelId: 'grok-a', metric: 'tokens.remaining', value: 20, unit: 'tokens', source: 'local-projection', quality: 'estimated', freshness: 'fresh', capacityClass: 'available', observedAt: '2026-07-17T12:05:00.000Z' });
  let snapshot = reconciler.capacitySnapshot({ accountId: graph.accountId, modelId: 'grok-a' });
  assert.equal(snapshot.capacityClass, 'quota-exhausted');
  assert.equal(snapshot.metrics['tokens.remaining'].value, 0);
  clock.value = '2026-07-17T12:12:00.000Z';
  snapshot = reconciler.capacitySnapshot({ accountId: graph.accountId, modelId: 'grok-a' });
  assert.equal(snapshot.freshness, 'stale');
  clock.value = '2026-07-17T12:16:00.000Z';
  snapshot = reconciler.capacitySnapshot({ accountId: graph.accountId, modelId: 'grok-a' });
  assert.equal(snapshot.capacityClass, 'unknown');
  assert.equal(snapshot.freshness, 'stale');
  ledger.ingestQuota({ sourceObservationId: 'recovered', accountId: graph.accountId, modelId: 'grok-a', metric: 'tokens.remaining', value: 100, unit: 'tokens', source: 'synthetic-header', quality: 'authoritative', freshness: 'fresh', freshUntil: '2026-07-17T13:00:00.000Z', capacityClass: 'available', observedAt: '2026-07-17T12:16:01.000Z' });
  snapshot = reconciler.capacitySnapshot({ accountId: graph.accountId, modelId: 'grok-a' });
  assert.equal(snapshot.capacityClass, 'available');
  const history = reconciler.resetHistory({ accountId: graph.accountId });
  assert.deepEqual(history.map(row => [row.capacityClass, row.quality]), [['quota-exhausted', 'authoritative'], ['available', 'estimated'], ['available', 'authoritative']]);
});

test('projections are derived or estimated and never override capacity', async t => {
  const { store, ledger, reconciler, clock } = await accountingFixture(t);
  const graph = createGraph(store);
  ledger.ingestQuota({ sourceObservationId: 'remaining', accountId: graph.accountId, metric: 'tokens.remaining', value: 100, unit: 'tokens', source: 'synthetic-header', quality: 'authoritative', freshness: 'fresh', capacityClass: 'available', observedAt: fixedAt });
  ledger.ingestUsage({ sourceObservationId: 'rate-a', attemptId: graph.attemptId, tokens: { total: 10 }, source: 'synthetic', observedAt: fixedAt });
  ledger.ingestUsage({ sourceObservationId: 'rate-b', attemptId: graph.attemptId, tokens: { total: 10 }, source: 'synthetic', observedAt: '2026-07-17T12:10:00.000Z' });
  clock.value = '2026-07-17T12:10:00.000Z';
  const projection = reconciler.projectExhaustion({ accountId: graph.accountId });
  assert.equal(projection.quality, 'derived');
  assert.equal(projection.doesNotOverrideCapacity, true);
  assert.equal(projection.projectedAt, '2026-07-17T13:00:00.000Z');
  assert.equal(reconciler.capacitySnapshot({ accountId: graph.accountId }).capacityClass, 'available');
});

test('pagination reconciliation reads beyond 1000 rows without loss', async t => {
  const { store, ledger, reconciler } = await accountingFixture(t);
  const graph = createGraph(store);
  for (let index = 0; index < 1001; index += 1) ledger.ingestQuota({ sourceObservationId: `page-${index}`, accountId: graph.accountId, metric: `metric.${index}`, value: index, unit: 'count', source: 'synthetic', quality: 'derived', freshness: 'fresh', observedAt: fixedAt });
  assert.equal(reconciler.activeLedger().quota.length, 1001);
});

test('accounting survives restart and concurrent read scheduling with identical recomputation', async t => {
  const { dataDir, store, ledger, reconciler } = await accountingFixture(t);
  const graph = createGraph(store);
  for (let index = 0; index < 20; index += 1) ledger.ingestUsage({ sourceObservationId: `restart-${index}`, attemptId: graph.attemptId, tokens: { total: index }, source: 'synthetic', observedAt: new Date(Date.parse(fixedAt) + index * 1000).toISOString() });
  const before = reconciler.aggregateUsage({ dimensions: ['account_id'] });
  const concurrent = await Promise.all(Array.from({ length: 8 }, async () => reconciler.aggregateUsage({ dimensions: ['account_id'] })));
  assert.equal(concurrent.every(value => JSON.stringify(value) === JSON.stringify(before)), true);
  await store.close();
  await fs.unlink(`${dataDir}/.writer.lock`).catch(() => {});
  const reopened = await Phase2Store.open({ dataDir });
  t.after(() => reopened.close());
  const after = new AccountingReconciler({ store: reopened }).aggregateUsage({ dimensions: ['account_id'] });
  assert.deepEqual(after, before);
});

test('interleaved ingestion and queries expose only committed aggregate boundaries', async t => {
  const { store, ledger, reconciler } = await accountingFixture(t);
  const graph = createGraph(store);
  const observedTotals = [];
  await Promise.all(Array.from({ length: 20 }, (_, index) => new Promise(resolve => setImmediate(() => {
    ledger.ingestUsage({ sourceObservationId: `interleaved-${index}`, attemptId: graph.attemptId, tokens: { total: 1 }, source: 'synthetic', observedAt: new Date(Date.parse(fixedAt) + index).toISOString() });
    observedTotals.push(reconciler.aggregateUsage({ dimensions: ['account_id'] })[0].categories.total.knownTotal);
    resolve();
  }))));
  assert.equal(observedTotals.every(value => Number.isSafeInteger(value) && value >= 1 && value <= 20), true);
  assert.equal(reconciler.aggregateUsage({ dimensions: ['account_id'] })[0].categories.total.knownTotal, 20);
});
