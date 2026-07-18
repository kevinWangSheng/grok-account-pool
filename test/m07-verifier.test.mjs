import assert from 'node:assert/strict';
import test from 'node:test';

import { accountingFixture, createGraph, fixedAt } from './helpers/m07-fixture.mjs';

test('independent verifier recomputes correction leaves and category totals from raw rows', async t => {
  const { store, ledger, reconciler } = await accountingFixture(t);
  const graph = createGraph(store);
  const expected = { input: 0, output: 0, reasoning: 0, cached: 0, total: 0 };
  for (let index = 1; index <= 40; index += 1) {
    const category = ['input', 'output', 'reasoning', 'cached', 'total'][index % 5];
    const original = ledger.ingestUsage({ sourceObservationId: `verify-${index}`, attemptId: graph.attemptId, tokens: { [category]: index }, source: 'independent-generator', observedAt: new Date(Date.parse(fixedAt) + index * 1000).toISOString() });
    expected[category] += index;
    if (index % 7 === 0) {
      ledger.ingestUsage({ sourceObservationId: `verify-correction-${index}`, attemptId: graph.attemptId, tokens: { [category]: index + 100 }, source: 'independent-generator', correctionOf: { [category]: original.rows[0].id }, observedAt: new Date(Date.parse(fixedAt) + index * 1000 + 500).toISOString() });
      expected[category] += 100;
    }
  }
  const raw = store.rawForVerification('SELECT * FROM usage_observations');
  const corrected = new Set(raw.map(row => row.correction_of_id).filter(Boolean));
  const independent = Object.fromEntries(Object.keys(expected).map(category => [category, raw.filter(row => !corrected.has(row.id) && row.category === category).reduce((sum, row) => sum + (row.token_count ?? 0), 0)]));
  const [actual] = reconciler.aggregateUsage({ dimensions: ['account_id'] });
  for (const category of Object.keys(expected)) {
    assert.equal(independent[category], expected[category]);
    assert.equal(actual.categories[category].knownTotal, expected[category]);
  }
});

test('independent verifier rejects ambiguity collapse and authoritative projection claims', async t => {
  const { store, ledger, reconciler } = await accountingFixture(t);
  const graph = createGraph(store);
  const ambiguous = ledger.ingestQuota({ sourceObservationId: 'bare-429', accountId: graph.accountId, metric: 'requests.remaining', value: null, unit: 'requests', source: 'synthetic-error', quality: 'unknown', freshness: 'unknown', httpStatus: 429, observedAt: fixedAt });
  assert.equal(ambiguous.capacityClass, 'rate-limit-or-exhaustion');
  const snapshot = reconciler.capacitySnapshot({ accountId: graph.accountId });
  assert.equal(snapshot.capacityClass, 'rate-limit-or-exhaustion');
  assert.equal(reconciler.projectExhaustion({ accountId: graph.accountId }).quality, 'unknown');
});
