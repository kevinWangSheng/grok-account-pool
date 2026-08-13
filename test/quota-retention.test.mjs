import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { AccountingReconciler } from '../src/accounting/reconciliation.mjs';
import { startPhase2Application } from '../src/runtime/application.mjs';
import { InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

/* Quota retention.
 *
 * The provider re-reports every billing cycle it still remembers on every poll, so a cycle that
 * closed months ago keeps gaining rows forever: the owner's pool held 47,169 quota observations
 * after 20 days, 1,671 of them describing a single unchanging value of one closed month. Nothing
 * pruned them, and the dashboard read that table on every poll — which is how control-plane work
 * came to block the proxy for 16.7 s and the CLI failed to start inside its 33 s budget.
 *
 * These tests fix the one property that makes compaction safe to run against the owner's real
 * observations: what the read paths answer must not change. Not "changes acceptably" — the same
 * value, for every window that survives.
 */

const PROVIDER = 'grok-cli-oauth';
const AT = '2026-07-21T00:00:00.000Z';
const CUTOFF = '2026-07-14T00:00:00.000Z';
const CLOSED = [{ periodStart: '2026-05-01T00:00:00.000Z', resetAt: null }, { periodStart: '2026-06-01T00:00:00.000Z', resetAt: null }];
const CURRENT = { periodStart: '2026-07-01T00:00:00.000Z', resetAt: '2026-08-01T00:00:00.000Z' };
const TICKS = 80;

// One collection poll writes what the provider reported: every window it still remembers, closed
// ones included, plus the response-scoped rows that carry no period at all.
function collect(store, accountId, tick) {
  const observedAt = new Date(Date.parse('2026-07-01T00:00:00.000Z') + tick * 6 * 3_600_000).toISOString();
  const row = fields => store.recordQuotaObservation({
    id: crypto.randomUUID(), sourceObservationId: `${accountId}-${tick}-${fields.metric}-${fields.periodStart ?? 'none'}`,
    accountId, unit: 'credits', source: 'provider-billing', quality: 'authoritative', freshnessState: 'fresh',
    capacityClass: 'available', observedAt, provider: PROVIDER, ...fields,
  });
  for (const window of CLOSED) {
    // A closed cycle's numbers never move again; every poll restates them.
    for (const [metric, value] of [['limit', 500], ['used', 500], ['used-percent', 100]]) {
      row({ metric: `subscription-credit.monthly.${metric}`, numericValue: value, periodKind: 'billing-cycle', periodStart: window.periodStart, resetAt: window.resetAt });
    }
  }
  for (const [metric, value] of [['limit', 500], ['used', tick], ['used-percent', tick * 0.5]]) {
    row({ metric: `subscription-credit.monthly.${metric}`, numericValue: value, periodKind: 'billing-cycle', periodStart: CURRENT.periodStart, resetAt: CURRENT.resetAt });
  }
  row({ metric: 'upstream-rate-limit.requests.remaining', numericValue: 1000 - tick, unit: 'requests' });
  row({ metric: 'provider.subscription.tier', numericValue: null, unit: 'plan', label: 'grok-pro' });
}

async function retentionFixture(t, { accountCount = 2, ticks = TICKS } = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-retention-'));
  const store = await Phase2Store.open({ dataDir, now: () => new Date(AT) });
  t.after(async () => { await store.close(); await fs.rm(dataDir, { recursive: true, force: true }); });
  const accounts = [];
  for (let index = 0; index < accountCount; index += 1) {
    accounts.push(store.createAccount({ upstreamIdentityHash: crypto.createHash('sha256').update(`retention-${index}`).digest('hex'), at: AT }).id);
  }
  store.transaction(() => { for (let tick = 0; tick < ticks; tick += 1) for (const accountId of accounts) collect(store, accountId, tick); });
  const reconciler = new AccountingReconciler({ store, now: () => new Date(AT) });
  const rows = () => store.rawForVerification('SELECT count(*) c FROM quota_observations')[0].c;
  // A fresh reconciler per read: the window memo must never be what makes two reads agree.
  const read = accountId => {
    const fresh = new AccountingReconciler({ store, now: () => new Date(AT) });
    const windows = fresh.quotaWindows({ accountId, at: AT });
    return {
      windows,
      latestWindowed: store.latestQuotaPerWindowMetric(accountId, PROVIDER),
      latestUnwindowed: store.latestQuotaPerWindowMetric(accountId, PROVIDER, { windowed: false }),
      latestPerMetric: store.latestQuotaObservationsPerMetric(accountId),
      tier: store.latestQuotaLabel(accountId, 'provider.subscription.tier'),
      capacity: fresh.capacitySnapshot({ accountId, at: AT }),
      projection: fresh.projectSubscriptionCredit({ accountId, at: AT }),
      currentBounds: store.quotaSampleBounds(accountId, PROVIDER, 'subscription-credit.monthly.used-percent', CURRENT.periodStart),
    };
  };
  const compact = ({ cutoffAt = CUTOFF, batchLimit = 50_000 } = {}) => {
    let total = 0; let result;
    do { result = store.runQuotaRetention({ cutoffAt, executedAt: AT, batchLimit }); total += result.deleted; }
    while (result.deleted > 0);
    return total;
  };
  return { store, accounts, reconciler, rows, read, compact };
}

test('retention: compacting closed windows changes nothing any read path reports', async t => {
  const fx = await retentionFixture(t);
  const before = fx.accounts.map(fx.read);
  const seeded = fx.rows();

  const deleted = fx.compact();
  assert.ok(deleted > 0, 'the pass found redundant observations');

  // The whole point: every read answers exactly what it answered before.
  fx.accounts.forEach((accountId, index) => {
    const after = fx.read(accountId);
    assert.deepEqual(after.windows, before[index].windows, 'quotaWindows is unchanged');
    assert.deepEqual(after.latestWindowed, before[index].latestWindowed, 'latestQuotaPerWindowMetric is unchanged');
    assert.deepEqual(after.latestUnwindowed, before[index].latestUnwindowed, 'unwindowed latest observations are unchanged');
    assert.deepEqual(after.latestPerMetric, before[index].latestPerMetric, 'latestQuotaObservationsPerMetric is unchanged');
    assert.deepEqual(after.tier, before[index].tier, 'the observed plan label survives');
    assert.deepEqual(after.capacity, before[index].capacity, 'capacitySnapshot is unchanged');
    assert.deepEqual(after.projection, before[index].projection, 'the depletion projection is unchanged');
    assert.deepEqual(after.currentBounds, before[index].currentBounds, 'the current window keeps every sample the projection reads');
  });

  // Including the operator-facing sample count of a window whose samples were compacted away:
  // it reports how often the cycle was observed, which deleting rows must not silently redefine.
  const closed = before[0].windows.windows.find(window => window.periodStart === CLOSED[0].periodStart);
  assert.equal(closed.observationCount, TICKS * 3, 'the closed window counted every poll');
  assert.ok(fx.rows() < seeded / 2, `compaction actually removed the bulk, ${seeded} -> ${fx.rows()}`);
});

test('retention: the current window is protected even when it is older than the cutoff', async t => {
  const fx = await retentionFixture(t);
  // The current cycle opened on 2026-07-01, two weeks before the 2026-07-14 cutoff. Age alone
  // would make it a candidate; being the newest window is what keeps it whole, because
  // projectSubscriptionCredit reads its individual samples and needs all of them.
  assert.ok(CURRENT.periodStart < CUTOFF, 'the current window predates the cutoff');
  const before = fx.read(fx.accounts[0]);
  assert.equal(before.projection.eligible, true, 'the projection was eligible to begin with');

  fx.compact();
  const after = fx.read(fx.accounts[0]);
  assert.equal(after.currentBounds.count, TICKS, 'every sample of the current window survives');
  assert.equal(after.projection.sampleCount, TICKS);
  assert.deepEqual(after.projection, before.projection);
  const kept = fx.store.rawForVerification('SELECT count(*) c FROM quota_observations WHERE account_id=? AND period_start=?', fx.accounts[0], CURRENT.periodStart)[0].c;
  assert.equal(kept, TICKS * 3, 'not one row of the current cycle was touched');
});

test('retention: a dry run reports what it would remove and removes nothing', async t => {
  const fx = await retentionFixture(t);
  const seeded = fx.rows();
  const preview = fx.store.runQuotaRetention({ cutoffAt: CUTOFF, executedAt: AT, batchLimit: 50_000, dryRun: true });
  assert.ok(preview.deleted > 0, 'the preview found candidates');
  assert.equal(preview.dryRun, true);
  assert.equal(fx.rows(), seeded, 'a dry run is a read');
  assert.equal(fx.store.quotaRetentionDiagnostics().compactedObservations, 0, 'and it records nothing');

  const deleted = fx.compact();
  assert.equal(deleted, preview.deleted, 'the real pass removed exactly what the preview promised');
});

test('retention: corrections and the observations they withdraw are never compacted', async t => {
  const fx = await retentionFixture(t, { ticks: 8 });
  const accountId = fx.accounts[0];
  const target = fx.store.rawForVerification(
    'SELECT id FROM quota_observations WHERE account_id=? AND period_start=? AND metric=? ORDER BY observed_at LIMIT 1',
    accountId, CLOSED[0].periodStart, 'subscription-credit.monthly.used')[0].id;
  fx.store.recordQuotaObservation({
    id: crypto.randomUUID(), sourceObservationId: 'withdrawal', accountId, metric: 'subscription-credit.monthly.used',
    numericValue: 499, unit: 'credits', source: 'provider-billing', quality: 'authoritative', freshnessState: 'fresh',
    capacityClass: 'available', observedAt: '2026-07-02T00:00:00.000Z', provider: PROVIDER, periodKind: 'billing-cycle',
    periodStart: CLOSED[0].periodStart, correctionOfId: target,
  });

  fx.compact();
  const surviving = fx.store.rawForVerification('SELECT id FROM quota_observations WHERE id=? OR correction_of_id=?', target, target);
  assert.equal(surviving.length, 2, 'the withdrawn row and its correction both remain');
});

// The previous retention path was never wrong, only unreachable: runEventRetention has one
// caller, a management handler that nothing invokes on a timer, and retention_runs held zero
// rows after 20 days of production. A pass that only a test can reach prunes nothing.
test('retention: the running application compacts on its own timer', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-retention-runtime-'));
  const dataDir = path.join(root, 'state');
  const passes = [];
  const application = await startPhase2Application({
    config: {
      dataDir, host: '127.0.0.1', modelPort: 0, managementPort: 0, schemaMinVersion: 6, schemaMaxVersion: 6,
      requestTimeoutMs: 2000, idleStreamTimeoutMs: 1000, shutdownGraceMs: 1000, modelConcurrency: 4,
      managementConcurrency: 2, modelBodyBytes: 1024, managementBodyBytes: 1024, headerBytes: 8192,
      // Collection parked, compaction on a 25 ms clock: this test is about whether the runtime
      // reaches the pass at all, not about how often it should.
      quotaObservationIntervalMs: 3_600_000, quotaRetentionIntervalMs: 25,
      quotaRetentionHorizonMs: 604_800_000, quotaRetentionBatchLimit: 2_000,
    },
    upstreamBaseUrl: 'http://127.0.0.1:1', keyProvider: new InMemoryMasterKeyProvider(),
    pseudonymKey: 'retention-runtime-pseudonym-key-32', now: () => new Date(AT),
    retentionLogger: summary => passes.push(summary),
  });
  t.after(async () => {
    if (application.runtime.state !== 'stopped') await application.shutdown();
    await fs.rm(root, { recursive: true, force: true });
  });

  const accountId = application.store.createAccount({ upstreamIdentityHash: crypto.createHash('sha256').update('retention-runtime').digest('hex'), at: AT }).id;
  application.store.transaction(() => { for (let tick = 0; tick < 20; tick += 1) collect(application.store, accountId, tick); });
  const seeded = application.store.rawForVerification('SELECT count(*) c FROM quota_observations')[0].c;

  const deadline = Date.now() + 5_000;
  while (passes.length === 0 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
  assert.ok(passes.length > 0, 'the application ran a compaction pass without being asked');
  assert.ok(passes[0].deleted > 0, `the pass removed observations, got ${JSON.stringify(passes[0])}`);
  assert.ok(application.store.rawForVerification('SELECT count(*) c FROM quota_observations')[0].c < seeded, 'the table shrank');

  // And it stops when the application does, rather than outliving it against a closed store.
  await application.shutdown();
  const settled = passes.length;
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(passes.length, settled, 'the timer does not survive shutdown');
});

test('retention: repeated collection then compaction holds the table flat', async t => {
  const fx = await retentionFixture(t, { accountCount: 1, ticks: 20 });
  fx.compact();
  const settled = fx.rows();

  // Twenty more polls of the same shape the collector makes, compacted the way the runtime
  // compacts. Unbounded growth in the closed cycles is what the incident was made of, so the
  // table must not be meaningfully larger for having been polled again.
  fx.store.transaction(() => { for (let tick = TICKS; tick < TICKS + 20; tick += 1) collect(fx.store, fx.accounts[0], tick); });
  fx.compact();
  const growth = fx.rows() - settled;
  assert.ok(growth <= 20 * 5, `20 more polls added ${growth} retained rows, not one per closed window per poll`);
});
