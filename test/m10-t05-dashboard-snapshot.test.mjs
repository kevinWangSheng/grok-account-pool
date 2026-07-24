import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { grokQuotaMetrics, GROK_CLI_OAUTH_PROVIDER } from '../src/accounting/grok-quota.mjs';
import { AccountingLedger } from '../src/accounting/ledger.mjs';
import { AccountingQueryService } from '../src/accounting/query-service.mjs';
import { AccountManagementService } from '../src/accounts/management-service.mjs';
import { AccountService } from '../src/accounts/service.mjs';
import { loadManagementContract, validateSchema } from '../src/management/contract.mjs';
import { createT02Handlers } from '../src/management/domains/t02.mjs';
import { AccountPseudonymizer } from '../src/observability/events.mjs';
import { OperationalAnalyticsQuery } from '../src/observability/operational-analytics.mjs';
import { SchedulerQueryService } from '../src/scheduling/query-service.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const accountKey = 'm10-t05-account-pseudonym-key';
const handleKey = 'm10-t05-management-handle-key';
const PERIOD_START = '2026-07-01T00:00:00.000Z';
const PERIOD_END = '2026-08-01T00:00:00.000Z';
const AT = '2026-07-11T00:00:00.000Z';
const accountId = index => `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
const contract = loadManagementContract();
const dashboardSchema = { $ref: '#/components/schemas/Dashboard' };

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-t05-'));
  const clock = { value: Date.parse(AT) };
  const store = await Phase2Store.open({ dataDir: path.join(root, 'data'), now: () => new Date(clock.value) });
  const accounts = new AccountService({ store, pseudonymKey: accountKey, now: () => new Date(clock.value) });
  const pseudonymizer = new AccountPseudonymizer(accountKey);
  const accounting = new AccountingQueryService({ store, pseudonymizer, now: () => new Date(clock.value) });
  const scheduling = new SchedulerQueryService({ store, perAccountLimit: 4 });
  const management = new AccountManagementService({ accountService: accounts, schedulerQuery: scheduling, accountingQuery: accounting, handleKey, now: () => new Date(clock.value) });
  const operational = new OperationalAnalyticsQuery({ store, now: () => new Date(clock.value) });
  const ledger = new AccountingLedger({ store, now: () => new Date(clock.value) });
  const handlers = createT02Handlers({
    accountManagement: management, operationalQuery: operational, accountingQuery: accounting,
    snapshotScope: operation => store.readSnapshot(operation),
    runtime: { async checkHealth() { return { live: true, ready: true, degraded: false }; } },
  });
  t.after(async () => { await store.close(); await fs.rm(root, { recursive: true, force: true }); });
  return { root, clock, store, accounts, management, accounting, ledger, handlers };
}

function register(service, index) {
  return service.register({ id: accountId(index), upstreamIdentityHash: crypto.createHash('sha256').update(`identity-${index}`).digest('hex'), label: `Synthetic ${index}`, idempotencyKey: `register-m10-t05-${index}` });
}

function seedQuota(ledger, { used, usedPercent, observedAt }) {
  const suffix = observedAt.replaceAll(/[:.]/g, '-');
  const base = { accountId: accountId(1), scope: 'account', unit: 'provider-raw-unknown', source: 'grok-cli-oauth.billing', quality: 'authoritative', freshness: 'fresh', provider: GROK_CLI_OAUTH_PROVIDER, periodKind: 'monthly', periodStart: PERIOD_START, resetAt: PERIOD_END, observedAt };
  ledger.ingestQuota({ ...base, sourceObservationId: `limit-${suffix}`, metric: grokQuotaMetrics.monthlyLimit, value: 1000 });
  ledger.ingestQuota({ ...base, sourceObservationId: `used-${suffix}`, metric: grokQuotaMetrics.monthlyUsed, value: used });
  ledger.ingestQuota({ ...base, sourceObservationId: `pct-${suffix}`, metric: grokQuotaMetrics.monthlyUsedPercent, value: usedPercent, unit: 'percent' });
}

function context(query = '') {
  return { url: new URL(`http://local/api/management/v1/dashboard${query}`), pathParameters: {} };
}

test('DSH-API: composed snapshot validates against the generated contract for every timeframe with known zeros preserved', async t => {
  const fx = await fixture(t);
  register(fx.accounts, 1); register(fx.accounts, 2);
  seedQuota(fx.ledger, { used: 100, usedPercent: 10, observedAt: '2026-07-10T00:00:00.000Z' });
  seedQuota(fx.ledger, { used: 300, usedPercent: 30, observedAt: AT });
  fx.ledger.ingestQuota({ sourceObservationId: 'tier-1', accountId: accountId(1), scope: 'account', metric: grokQuotaMetrics.subscriptionTier, value: null, unit: 'label', label: 'GrokPro', source: 'grok-cli-oauth.user-subscription', quality: 'authoritative', freshness: 'fresh', provider: GROK_CLI_OAUTH_PROVIDER, observedAt: AT });

  for (const [key, bucketCount] of [['1d', 24], ['7d', 28], ['30d', 30]]) {
    const { status, body } = await fx.handlers.getDashboard(context(`?timeframe=${key}`));
    assert.equal(status, 200);
    assert.deepEqual(validateSchema(contract, dashboardSchema, JSON.parse(JSON.stringify(body))), []);
    assert.equal(body.timeframe.key, key);
    assert.equal(body.timeframe.bucketCount, bucketCount);
    assert.equal(body.trends.requests.length, bucketCount);
    assert.equal(body.snapshotId, `dashboard-${key}-${Date.parse(body.observedAt)}`);
  }

  const { body } = await fx.handlers.getDashboard(context());
  assert.equal(body.timeframe.key, '7d');
  // Empty operational dataset: zero is a known zero, error rate stays null, sections carry quality.
  assert.equal(body.requests.total, 0);
  assert.equal(body.requests.errorRate, null);
  assert.equal(body.tokens.total, 0);
  assert.equal(body.requests.quality.quality, 'authoritative');
  assert.equal(body.comparison.canCompare, false);
  assert.ok(body.trends.tokens.every(point => point.value === 0));
  assert.ok(body.trends.errorRate.every(point => point.value === null));
});

test('DSH-API: quota rows, aggregate exclusions, plan fallback and projection prerequisites map owner results only', async t => {
  const fx = await fixture(t);
  register(fx.accounts, 1); register(fx.accounts, 2);
  seedQuota(fx.ledger, { used: 100, usedPercent: 10, observedAt: '2026-07-10T00:00:00.000Z' });
  seedQuota(fx.ledger, { used: 300, usedPercent: 30, observedAt: AT });
  fx.ledger.ingestQuota({ sourceObservationId: 'tier-1', accountId: accountId(1), scope: 'account', metric: grokQuotaMetrics.subscriptionTier, value: null, unit: 'label', label: 'GrokPro', source: 'grok-cli-oauth.user-subscription', quality: 'authoritative', freshness: 'fresh', provider: GROK_CLI_OAUTH_PROVIDER, observedAt: AT });
  const handle1 = fx.management.accountHandle(accountId(1));
  const handle2 = fx.management.accountHandle(accountId(2));

  const { body } = await fx.handlers.getDashboard(context('?timeframe=7d'));
  const observed = body.quota.accounts.find(row => row.account === handle1);
  const unobserved = body.quota.accounts.find(row => row.account === handle2);
  assert.equal(observed.plan, 'GrokPro');
  assert.equal(observed.planQuality, 'authoritative');
  assert.equal(observed.currentWindow.periodKind, 'monthly');
  assert.equal(observed.currentWindow.limit.value, 1000);
  assert.equal(observed.currentWindow.used.value, 300);
  assert.equal(observed.currentWindow.usedPercent.value, 30);
  assert.deepEqual({ value: observed.currentWindow.remaining.value, quality: observed.currentWindow.remaining.quality }, { value: 700, quality: 'derived' });
  assert.equal(observed.currentWindow.resetAt, PERIOD_END);
  assert.equal(unobserved.windows.length, 0);
  assert.equal(unobserved.reason, 'no-quota-observations');
  assert.equal(unobserved.plan, null);

  const monthly = body.quota.aggregate.groups.find(group => group.periodKind === 'monthly');
  assert.deepEqual({ included: monthly.accountsIncluded, limit: monthly.limit, used: monthly.used, remaining: monthly.remaining, usedPercent: monthly.usedPercent }, { included: 1, limit: 1000, used: 300, remaining: 700, usedPercent: 30 });
  assert.deepEqual(body.quota.aggregate.excludedAccounts, [{ account: handle2, reason: 'no-quota-observations' }]);

  assert.equal(body.projections.prerequisites.satisfied, true);
  assert.deepEqual(body.projections.prerequisites.missing.map(entry => entry.account), [handle2]);
  const projection = body.projections.accounts.find(row => row.account === handle1);
  assert.equal(projection.eligible, true);
  assert.equal(projection.reason, 'linear-observed-rate');
  assert.equal(projection.sampleCount, 2);
  assert.equal(body.projections.depletion.account, handle1);
  assert.equal(body.projections.depletion.projectedExhaustionAt, '2026-07-14T12:00:00.000Z');
  assert.equal(body.projections.pace.absolute.total, 1000);

  // Independent source reconciliation at the same boundary: the snapshot repeats the
  // owner-query values verbatim rather than recomputing them.
  const sourceWindows = fx.accounting.quotaWindows({ account: handle1 });
  assert.equal(observed.currentWindow.used.value, sourceWindows.currentWindow.metrics[grokQuotaMetrics.monthlyUsed].value);
  const sourceProjection = fx.accounting.quotaProjection({ account: handle1 });
  assert.equal(body.projections.depletion.projectedExhaustionAt, sourceProjection.projectedExhaustionAt);
});

test('DSH-API: invalid timeframe, schema negatives and privacy scan', async t => {
  const fx = await fixture(t);
  register(fx.accounts, 1);
  await assert.rejects(fx.handlers.getDashboard(context('?timeframe=2w')), error => error.code === 'dashboard-timeframe-invalid');

  const { body } = await fx.handlers.getDashboard(context('?timeframe=1d'));
  const plain = JSON.parse(JSON.stringify(body));
  assert.deepEqual(validateSchema(contract, dashboardSchema, plain), []);
  // Negatives: extra property, missing required property, wrong quality vocabulary and
  // malformed timestamp are all rejected by the same schema.
  assert.ok(validateSchema(contract, dashboardSchema, { ...plain, extra: 1 }).some(error => error.code === 'additional-property'));
  const { tokens, ...missingTokens } = plain;
  assert.ok(validateSchema(contract, dashboardSchema, missingTokens).some(error => error.code === 'required'));
  assert.ok(validateSchema(contract, dashboardSchema, { ...plain, requests: { ...plain.requests, quality: { ...plain.requests.quality, quality: 'excellent' } } }).some(error => error.code === 'enum'));
  assert.ok(validateSchema(contract, dashboardSchema, { ...plain, observedAt: 'not-a-time' }).some(error => error.code === 'date-time'));

  const serialized = JSON.stringify(body);
  assert.equal(serialized.includes('00000000-0000-4000-8000-'), false);
  assert.equal(serialized.includes('upstream_identity_hash'), false);
  assert.equal(serialized.includes('identity-1'), false);
});

test('DSH-API: a valid-boundary window with no provider period label (periodKind null) still aggregates', async t => {
  const fx = await fixture(t);
  register(fx.accounts, 1);
  const base = { accountId: accountId(1), scope: 'account', unit: 'provider-raw-unknown', source: 'grok-cli-oauth.billing', quality: 'authoritative', freshness: 'fresh', provider: GROK_CLI_OAUTH_PROVIDER, periodKind: null, periodStart: PERIOD_START, resetAt: PERIOD_END, observedAt: AT };
  fx.ledger.ingestQuota({ ...base, sourceObservationId: 'nolabel-limit', metric: grokQuotaMetrics.monthlyLimit, value: 5000 });
  fx.ledger.ingestQuota({ ...base, sourceObservationId: 'nolabel-used', metric: grokQuotaMetrics.monthlyUsed, value: 29 });
  const { body } = await fx.handlers.getDashboard(context('?timeframe=7d'));
  const group = body.quota.aggregate.groups[0];
  assert.deepEqual(
    { periodKind: group.periodKind, included: group.accountsIncluded, limit: group.limit, used: group.used, remaining: group.remaining },
    { periodKind: null, included: 1, limit: 5000, used: 29, remaining: 4971 });
  assert.deepEqual(body.quota.aggregate.excludedAccounts, []);
  assert.equal(body.quota.accounts[0].currentWindow.periodKind, null);
});

test('DSH-API: quota known + projection ineligible degrades into typed prerequisites, not fabricated projections', async t => {
  const fx = await fixture(t);
  register(fx.accounts, 1);
  seedQuota(fx.ledger, { used: 100, usedPercent: 10, observedAt: AT });
  const { body } = await fx.handlers.getDashboard(context('?timeframe=7d'));
  assert.deepEqual(validateSchema(contract, dashboardSchema, JSON.parse(JSON.stringify(body))), []);
  assert.equal(body.quota.accounts[0].currentWindow.used.value, 100);
  assert.equal(body.projections.prerequisites.satisfied, false);
  assert.equal(body.projections.depletion, null);
  assert.equal(body.projections.pace, null);
  const projection = body.projections.accounts[0];
  assert.equal(projection.eligible, false);
  assert.equal(projection.prerequisites.samples.satisfied, false);
  assert.ok(body.unavailable.some(entry => entry.field === 'projections' && entry.reason === 'prerequisites-unmet'));
});
