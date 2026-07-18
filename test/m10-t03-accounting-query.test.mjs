import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { AccountingQueryService } from '../src/accounting/query-service.mjs';
import { AccountingLedger } from '../src/accounting/ledger.mjs';
import { AccountPseudonymizer } from '../src/observability/events.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const id = value => `00000000-0000-4000-8000-${value.toString(16).padStart(12, '0')}`;
const at = '2026-07-18T05:00:00.000Z';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-t03-accounting-'));
  const store = await Phase2Store.open({ dataDir: root, now: () => new Date(at) });
  t.after(async () => { await store.close(); await fs.rm(root, { recursive: true, force: true }); });
  const account = store.createAccount({ id: id(1), upstreamIdentityHash: 'a'.repeat(64), authorizationState: 'authorized', at });
  store.createConversation({ id: id(10), clientId: id(11), contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'portable', at });
  store.bindConversation({ conversationId: id(10), accountId: account.id, at });
  store.createTurn({ id: id(12), conversationId: id(10), operation: 'new', contextQuality: 'complete-cumulative-text-no-compaction', at });
  store.createRequest({ id: id(20), turnId: id(12), routeClass: 'model', at });
  store.createAttempt({ id: id(30), requestId: id(20), accountId: account.id, ordinal: 1, outputBoundary: 'no-output', sideEffectState: 'none', at });
  let generated = 100;
  const ledger = new AccountingLedger({ store, idFactory: () => id(generated++), now: () => new Date(at) });
  const pseudonymizer = new AccountPseudonymizer('m10-t03-accounting-pseudonym-key');
  const query = new AccountingQueryService({ store, pseudonymizer, cursorKey: 'm10-t03-accounting-cursor-key', now: () => new Date(at) });
  return { store, account, ledger, pseudonymizer, query };
}

test('usage pages are stable, bounded, correction-leaf only, and account-private', async t => {
  const fx = await fixture(t);
  const original = fx.ledger.ingestUsage({ sourceObservationId: 'usage-original', attemptId: id(30), modelId: 'grok-test', tokens: { input: 4 }, source: 'provider-sse', observedAt: '2026-07-18T05:01:00.000Z' });
  fx.ledger.ingestUsage({ sourceObservationId: 'usage-correction', attemptId: id(30), modelId: 'grok-test', tokens: { input: { value: 5, correctionOfId: original.rows[0].id } }, source: 'provider-reconcile', quality: 'derived', observedAt: '2026-07-18T05:02:00.000Z' });
  fx.ledger.ingestUsage({ sourceObservationId: 'usage-unknown', attemptId: id(30), modelId: 'grok-test', tokens: { output: null }, source: 'provider-sse', quality: 'unknown', freshness: 'unknown', observedAt: '2026-07-18T05:03:00.000Z' });
  const first = fx.query.page({ limit: 1, account: fx.pseudonymizer.forAccount(fx.account.id), model: 'grok-test', session: id(10) });
  assert.equal(first.items.length, 1); assert.ok(first.nextCursor); assert.equal(first.items[0].value, null); assert.equal(first.items[0].unit, 'tokens');
  fx.ledger.ingestUsage({ sourceObservationId: 'usage-later', attemptId: id(30), modelId: 'grok-test', tokens: { total: 9 }, source: 'provider-sse', observedAt: '2026-07-18T05:04:00.000Z' });
  const second = fx.query.page({ limit: 1, cursor: first.nextCursor, account: fx.pseudonymizer.forAccount(fx.account.id), model: 'grok-test', session: id(10) });
  assert.equal(second.items.length, 1); assert.equal(second.nextCursor, null); assert.equal(second.items[0].value, 5); assert.equal(second.items[0].active, true);
  assert.equal(JSON.stringify([first, second]).includes(fx.account.id), false);
});

test('analytics preserves token categories and explicit unknown quality without double-counting totals', async t => {
  const fx = await fixture(t);
  fx.ledger.ingestUsage({ sourceObservationId: 'usage-known', attemptId: id(30), modelId: 'grok-test', tokens: { input: 7, total: 7 }, source: 'provider-sse', observedAt: at });
  fx.ledger.ingestUsage({ sourceObservationId: 'usage-unknown', attemptId: id(30), modelId: 'grok-test', tokens: { output: null }, source: 'provider-sse', quality: 'unknown', freshness: 'unknown', observedAt: at });
  const result = fx.query.analytics({ groupBy: 'account,model,session' });
  assert.equal(result.series.length, 1); assert.equal(result.series[0].values.input.value, 7); assert.equal(result.series[0].values.total.value, 7);
  assert.deepEqual(result.series[0].values.output, { value: null, unit: 'tokens', knownCount: 0, unknownCount: 1, quality: 'unknown', freshness: 'unknown' });
  assert.match(result.series[0].dimensions.account, /^acct-/); assert.equal(JSON.stringify(result).includes(fx.account.id), false);
});

test('quota history exposes active correction leaves with provenance, unit, freshness, and unknown values', async t => {
  const fx = await fixture(t);
  const original = fx.ledger.ingestQuota({ sourceObservationId: 'quota-original', accountId: fx.account.id, conversationId: id(10), modelId: 'grok-test', scope: 'conversation', metric: 'requests.remaining', value: 2, unit: 'requests', source: 'provider-header', quality: 'authoritative', freshness: 'fresh', observedAt: '2026-07-18T05:01:00.000Z' });
  fx.ledger.ingestQuota({ sourceObservationId: 'quota-correction', accountId: fx.account.id, conversationId: id(10), modelId: 'grok-test', scope: 'conversation', metric: 'requests.remaining', value: null, unit: 'requests', source: 'provider-reconcile', quality: 'unknown', freshness: 'unknown', correctionOfId: original.id, observedAt: '2026-07-18T05:02:00.000Z' });
  const history = fx.query.quotaHistory({ account: fx.pseudonymizer.forAccount(fx.account.id), model: 'grok-test', session: id(10), limit: 10 });
  assert.equal(history.items.length, 1); assert.deepEqual({ active: history.items[0].active, value: history.items[0].value, unit: history.items[0].unit, source: history.items[0].source, quality: history.items[0].quality, freshness: history.items[0].freshness },
    { active: true, value: null, unit: 'requests', source: 'provider-reconcile', quality: 'unknown', freshness: 'unknown' });
  assert.equal(history.quality, 'unknown'); assert.equal(JSON.stringify(history).includes(fx.account.id), false);
});
