import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { AccountManagementService } from '../src/accounts/management-service.mjs';
import { AccountService } from '../src/accounts/service.mjs';
import { AccountingLedger } from '../src/accounting/ledger.mjs';
import {
  GrokQuotaCollector, GROK_CLI_OAUTH_PROVIDER, grokQuotaMetrics, PROVIDER_RAW_UNKNOWN_UNIT,
  normalizeGrokBilling, normalizeGrokBillingCredits, normalizeGrokUserSubscription, normalizeGrokRateLimitHeaders,
} from '../src/accounting/grok-quota.mjs';
import { AccountingReconciler } from '../src/accounting/reconciliation.mjs';
import { FileMasterKeyProvider } from '../src/security/key-provider.mjs';
import { migrateStore } from '../src/storage/maintenance.mjs';
import { currentSchemaVersion, quotaWindowColumnMigrations } from '../src/storage/schema.mjs';
import { assertContentFree, Phase2Store } from '../src/storage/store.mjs';

const PERIOD_START = '2026-07-01T00:00:00.000Z';
const PERIOD_END = '2026-08-01T00:00:00.000Z';

async function tempDir(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m07t03-'));
  t.after(async () => { await fs.rm(dataDir, { recursive: true, force: true }); });
  return dataDir;
}

async function openStack(t, dataDir, clock) {
  const store = await Phase2Store.open({ dataDir, now: () => new Date(clock.value) });
  t.after(async () => { await store.close().catch(() => {}); });
  const ledger = new AccountingLedger({ store, now: () => new Date(clock.value) });
  const reconciler = new AccountingReconciler({ store, now: () => new Date(clock.value) });
  return { store, ledger, reconciler };
}

async function fixture(t, { now = PERIOD_START } = {}) {
  const clock = { value: now };
  const dataDir = await tempDir(t);
  const { store, ledger, reconciler } = await openStack(t, dataDir, clock);
  const accountId = crypto.randomUUID();
  store.createAccount({ id: accountId, upstreamIdentityHash: crypto.createHash('sha256').update(accountId).digest('hex'), at: now });
  return { dataDir, store, ledger, reconciler, clock, accountId };
}

function collectorFor({ store, clock, probe, credentialRefresher = null, billingFreshnessMs }) {
  const ledger = new AccountingLedger({ store, now: () => new Date(clock.value) });
  return new GrokQuotaCollector({ store, ledger, probe, credentialRefresher, now: () => new Date(clock.value), billingFreshnessMs });
}

// Route-scripted probe: each route maps to a single response, an array consumed in order
// (last repeats), or a function. Records every call so concurrency/retry can be counted.
function scriptedProbe(routes) {
  const cursors = new Map();
  const probe = async ({ accountId, route, runId, attempt }) => {
    probe.calls.push({ accountId, route, runId, attempt });
    const handler = routes[route];
    if (typeof handler === 'function') return handler({ accountId, route, runId, attempt });
    const list = Array.isArray(handler) ? handler : [handler];
    const index = cursors.get(route) ?? 0;
    cursors.set(route, index + 1);
    return list[Math.min(index, list.length - 1)] ?? { outcome: 'http', status: 404 };
  };
  probe.calls = [];
  return probe;
}

const http = (obj, status = 200) => ({ outcome: 'http', status, body: JSON.stringify(obj) });

function billingBody({ start = PERIOD_START, end = PERIOD_END, limit, used, onDemandCap, history, extra = {} } = {}) {
  const config = { ...extra };
  if (start !== null) config.billingPeriodStart = start;
  if (end !== null) config.billingPeriodEnd = end;
  if (limit !== undefined) config.monthlyLimit = { val: limit };
  if (used !== undefined) config.used = { val: used };
  if (onDemandCap !== undefined) config.onDemandCap = { val: onDemandCap };
  if (history !== undefined) config.history = history;
  return { config };
}

function creditsBody({ start = PERIOD_START, end = PERIOD_END, type = 'weekly', onDemandCap, onDemandUsed, prepaidBalance } = {}) {
  const config = { currentPeriod: { start, end, type } };
  if (onDemandCap !== undefined) config.onDemandCap = { val: onDemandCap };
  if (onDemandUsed !== undefined) config.onDemandUsed = { val: onDemandUsed };
  if (prepaidBalance !== undefined) config.prepaidBalance = { val: prepaidBalance };
  return { config };
}

// A billing-only probe (credits + subscription unsupported) keeps the windowed monthly
// metrics — including the derived used-percent the projection consumes — the sole subject.
function billingOnly(billing) {
  return scriptedProbe({
    'billing-credits': { outcome: 'http', status: 404 },
    billing: http(billing),
    'user-subscription': { outcome: 'http', status: 404 },
  });
}

// ---------------------------------------------------------------------------
// Normalizers: supported shapes, schema drift, and the negative payloads.
// ---------------------------------------------------------------------------

test('normalizeGrokBilling accepts the monthly window shape and derives a bounded used-percent', () => {
  const result = normalizeGrokBilling(billingBody({ limit: 1000, used: 250, onDemandCap: 500 }));
  assert.equal(result.ok, true);
  const byMetric = Object.fromEntries(result.metrics.map(metric => [metric.metric, metric]));
  assert.equal(byMetric[grokQuotaMetrics.monthlyLimit].value, 1000);
  assert.equal(byMetric[grokQuotaMetrics.monthlyLimit].unit, PROVIDER_RAW_UNKNOWN_UNIT);
  assert.deepEqual(byMetric[grokQuotaMetrics.monthlyLimit].window, { periodStart: PERIOD_START, resetAt: PERIOD_END, periodKind: null });
  assert.equal(byMetric[grokQuotaMetrics.monthlyUsed].value, 250);
  assert.equal(byMetric[grokQuotaMetrics.monthlyUsedPercent].value, 25);
  assert.equal(byMetric[grokQuotaMetrics.monthlyUsedPercent].quality, 'derived');
});

test('normalizeGrokBilling carries the history cycles with their own cycle windows', () => {
  const result = normalizeGrokBilling(billingBody({ limit: 1000, used: 100, history: [
    { billingCycle: { year: 2026, month: 6 }, includedUsed: { val: 40 }, onDemandUsed: { val: 5 }, totalUsed: { val: 45 } },
  ] }));
  assert.equal(result.ok, true);
  const total = result.history.find(entry => entry.metric === grokQuotaMetrics.historyTotalUsed);
  assert.equal(total.value, 45);
  assert.equal(total.label, '2026-06');
  assert.equal(total.window.periodKind, 'billing-cycle');
  assert.equal(total.window.resetAt, null);
});

test('normalizeGrokBillingCredits parses the weekly current-period window and on-demand leaves', () => {
  const result = normalizeGrokBillingCredits(creditsBody({ type: 'weekly', onDemandCap: 800, onDemandUsed: 10, prepaidBalance: 5 }));
  assert.equal(result.ok, true);
  assert.equal(result.window.periodKind, 'weekly');
  const byMetric = Object.fromEntries(result.metrics.map(metric => [metric.metric, metric.value]));
  assert.equal(byMetric[grokQuotaMetrics.onDemandCap], 800);
  assert.equal(byMetric[grokQuotaMetrics.prepaidBalance], 5);
});

test('normalizeGrokUserSubscription extracts only the subscription tier label', () => {
  assert.equal(normalizeGrokUserSubscription({ subscriptionTier: 'grok-pro', email: 'x@y.com' }).tier, 'grok-pro');
  assert.equal(normalizeGrokUserSubscription({ subscriptionTier: '   ' }).tier, null);
  assert.equal(normalizeGrokUserSubscription(null).ok, false);
});

test('normalizeGrokBilling rejects negative, non-finite, over-100 and reversed-period leaves without fabricating zeros', () => {
  const negative = normalizeGrokBilling(billingBody({ limit: 1000, used: -5 }));
  assert.equal(negative.metrics.some(metric => metric.metric === grokQuotaMetrics.monthlyUsed), false);
  assert.equal(negative.unavailable.some(entry => entry.reason === 'negative'), true);

  const nonFinite = normalizeGrokBilling({ config: { billingPeriodStart: PERIOD_START, billingPeriodEnd: PERIOD_END, monthlyLimit: { val: 'abc' }, used: { val: 10 } } });
  assert.equal(nonFinite.unavailable.some(entry => entry.field === 'config.monthlyLimit' && entry.reason === 'missing-or-not-finite'), true);

  const over = normalizeGrokBilling(billingBody({ limit: 100, used: 250 }));
  assert.equal(over.unavailable.some(entry => entry.field === 'derived.used-percent' && entry.reason === 'derived-percent-over-100'), true);
  assert.equal(over.metrics.some(metric => metric.metric === grokQuotaMetrics.monthlyUsedPercent), false);

  const reversed = normalizeGrokBilling(billingBody({ start: PERIOD_END, end: PERIOD_START, limit: 1000, used: 100 }));
  assert.equal(reversed.unavailable.some(entry => entry.reason === 'period-reversed'), true);
  assert.equal(reversed.metrics.some(metric => metric.window !== null), false);
});

test('normalizers report schema drift and absent config instead of throwing', () => {
  assert.equal(normalizeGrokBilling(null).reason, 'config-missing');
  assert.equal(normalizeGrokBillingCredits({}).reason, 'config-missing');
  const drift = normalizeGrokBilling({ config: { billingPeriodStart: PERIOD_START, billingPeriodEnd: PERIOD_END, history: 'not-an-array' } });
  assert.equal(drift.unavailable.some(entry => entry.field === 'config.history' && entry.reason === 'not-an-array'), true);
});

test('normalizeGrokRateLimitHeaders accepts integer shapes and rejects malformed values', () => {
  const result = normalizeGrokRateLimitHeaders({ 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': 'abc', 'x-ratelimit-remaining-tokens': '7' });
  const byMetric = Object.fromEntries(result.metrics.map(metric => [metric.metric, metric.value]));
  assert.equal(byMetric[grokQuotaMetrics.rateLimitRequestsLimit], 100);
  assert.equal(byMetric[grokQuotaMetrics.rateLimitTokensRemaining], 7);
  assert.equal(result.unavailable.some(entry => entry.field === 'x-ratelimit-remaining-requests'), true);
});

// ---------------------------------------------------------------------------
// Collector: ingestion, partial success, route classification, failures.
// ---------------------------------------------------------------------------

test('collector ingests all supported routes and records one ok run per route', async t => {
  const { store, clock, accountId } = await fixture(t);
  const probe = scriptedProbe({
    'billing-credits': http(creditsBody({ onDemandCap: 800, onDemandUsed: 10, prepaidBalance: 5 })),
    billing: http(billingBody({ limit: 1000, used: 250 })),
    'user-subscription': http({ subscriptionTier: 'grok-pro' }),
  });
  const collector = collectorFor({ store, clock, probe });
  const result = await collector.collectAccount(accountId, { trigger: 'periodic' });
  assert.equal(result.provider, GROK_CLI_OAUTH_PROVIDER);
  assert.deepEqual(Object.values(result.routes).map(route => route.outcome), ['ok', 'ok', 'ok']);
  const observations = store.listQuotaObservations({ accountId });
  const metrics = new Set(observations.map(row => row.metric));
  assert.equal(metrics.has(grokQuotaMetrics.monthlyLimit), true);
  assert.equal(metrics.has(grokQuotaMetrics.monthlyUsedPercent), true);
  assert.equal(metrics.has(grokQuotaMetrics.prepaidBalance), true);
  assert.equal(observations.some(row => row.metric === grokQuotaMetrics.subscriptionTier && row.label === 'grok-pro'), true);
  const runs = store.listQuotaCollectionRuns({ accountId });
  assert.equal(runs.filter(run => run.outcome === 'ok').length, 3);
  assert.equal(runs.every(run => run.collection_trigger === 'periodic'), true);
});

test('partial success persists the successful window and records unavailable reasons for the failed route', async t => {
  const { store, clock, accountId } = await fixture(t);
  const probe = scriptedProbe({
    'billing-credits': { outcome: 'http', status: 404 },
    billing: http(billingBody({ limit: 1000, used: 100 })),
    'user-subscription': http({}),
  });
  const collector = collectorFor({ store, clock, probe });
  const result = await collector.collectAccount(accountId, { trigger: 'periodic' });
  assert.equal(result.routes['billing-credits'].outcome, 'unsupported');
  assert.equal(result.routes.billing.outcome, 'ok');
  assert.equal(store.listQuotaObservations({ accountId }).some(row => row.metric === grokQuotaMetrics.monthlyLimit), true);
  const subscriptionRun = store.listQuotaCollectionRuns({ accountId }).find(run => run.route === 'user-subscription');
  assert.equal(subscriptionRun.outcome, 'ok');
  assert.equal(JSON.parse(subscriptionRun.unavailable_fields_json).some(entry => entry.field === 'subscriptionTier'), true);
});

test('a 401 refreshes credentials once and retries, then ingests', async t => {
  const { store, clock, accountId } = await fixture(t);
  let refreshes = 0;
  const probe = scriptedProbe({
    'billing-credits': [{ outcome: 'http', status: 401 }, http(creditsBody({ onDemandCap: 100 }))],
    billing: http(billingBody({ limit: 1000, used: 100 })),
    'user-subscription': http({ subscriptionTier: 'grok-pro' }),
  });
  const collector = collectorFor({ store, clock, probe, credentialRefresher: async () => { refreshes += 1; } });
  const result = await collector.collectAccount(accountId, { trigger: 'authorization' });
  assert.equal(refreshes, 1);
  assert.equal(result.routes['billing-credits'].outcome, 'ok');
  const runs = store.listQuotaCollectionRuns({ accountId, }).filter(run => run.route === 'billing-credits');
  assert.equal(runs.some(run => run.reason === 'refreshed-and-retried'), true);
  assert.equal(runs.some(run => run.outcome === 'ok'), true);
});

test('403/404 map to unsupported, 429 stays rate-limit-or-exhaustion, 502 retries once, timeout terminates', async t => {
  const cases = [
    ['unsupported', { outcome: 'http', status: 403 }, null],
    ['unsupported', { outcome: 'http', status: 404 }, null],
    ['rate-limit-or-exhaustion', { outcome: 'http', status: 429 }, null],
    ['timeout', { outcome: 'timeout' }, null],
    ['network-error', { outcome: 'network-error' }, null],
  ];
  for (const [expected, response] of cases) {
    const { store, clock, accountId } = await fixture(t);
    const probe = scriptedProbe({ 'billing-credits': response, billing: response, 'user-subscription': response });
    const result = await collectorFor({ store, clock, probe }).collectAccount(accountId, { trigger: 'periodic' });
    assert.equal(result.routes.billing.outcome, expected, expected);
    assert.equal(store.listQuotaObservations({ accountId }).length, 0, `${expected}: no observation`);
  }

  const { store, clock, accountId } = await fixture(t);
  const retryProbe = scriptedProbe({
    'billing-credits': { outcome: 'http', status: 404 },
    billing: [{ outcome: 'http', status: 502 }, http(billingBody({ limit: 1000, used: 100 }))],
    'user-subscription': { outcome: 'http', status: 404 },
  });
  const retryResult = await collectorFor({ store, clock, probe: retryProbe }).collectAccount(accountId, { trigger: 'periodic' });
  assert.equal(retryResult.routes.billing.outcome, 'ok');
  const billingRuns = store.listQuotaCollectionRuns({ accountId }).filter(run => run.route === 'billing');
  assert.equal(billingRuns.some(run => run.reason === 'retried-once' && run.outcome === 'upstream-server'), true);
  assert.equal(billingRuns.filter(run => run.route === 'billing' && run.outcome === 'ok').length, 1);
});

test('malformed JSON body is recorded as a malformed run and ingests nothing', async t => {
  const { store, clock, accountId } = await fixture(t);
  const probe = scriptedProbe({
    'billing-credits': { outcome: 'http', status: 200, body: 'not-json{' },
    billing: { outcome: 'http', status: 404 },
    'user-subscription': { outcome: 'http', status: 404 },
  });
  const result = await collectorFor({ store, clock, probe }).collectAccount(accountId, { trigger: 'periodic' });
  assert.equal(result.routes['billing-credits'].outcome, 'malformed');
  assert.equal(result.routes['billing-credits'].reason, 'body-json-parse');
  assert.equal(store.listQuotaObservations({ accountId }).length, 0);
});

test('concurrent refreshes for one account deduplicate to a single upstream collection', async t => {
  const { store, clock, accountId } = await fixture(t);
  const probe = scriptedProbe({
    'billing-credits': http(creditsBody({ onDemandCap: 100 })),
    billing: http(billingBody({ limit: 1000, used: 100 })),
    'user-subscription': http({ subscriptionTier: 'grok-pro' }),
  });
  const collector = collectorFor({ store, clock, probe });
  // The second call is issued before the first settles; the collector's per-account
  // in-flight map makes both resolve to the same single collection result.
  const first = collector.collectAccount(accountId, { trigger: 'periodic' });
  const second = collector.collectAccount(accountId, { trigger: 'management-refresh' });
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a, b);
  assert.equal(probe.calls.length, 3);
});

test('management-refresh trigger is recorded in the collection runs', async t => {
  const { store, clock, accountId } = await fixture(t);
  const collector = collectorFor({ store, clock, probe: billingOnly(billingBody({ limit: 1000, used: 100 })) });
  await collector.collectAccount(accountId, { trigger: 'management-refresh' });
  assert.equal(store.listQuotaCollectionRuns({ accountId }).every(run => run.collection_trigger === 'management-refresh'), true);
});

test('zero, one and two accounts each collect independently', async t => {
  const { store, clock, accountId } = await fixture(t);
  const second = crypto.randomUUID();
  store.createAccount({ id: second, upstreamIdentityHash: crypto.createHash('sha256').update(second).digest('hex'), at: clock.value });
  const collector = collectorFor({ store, clock, probe: billingOnly(billingBody({ limit: 1000, used: 100 })) });
  await collector.collectAccount(accountId, { trigger: 'periodic' });
  await collector.collectAccount(second, { trigger: 'periodic' });
  assert.equal(store.listQuotaObservations({ accountId }).length > 0, true);
  assert.equal(store.listQuotaObservations({ accountId: second }).length > 0, true);
  assert.equal(store.listQuotaObservations({ accountId }).every(row => row.account_id === accountId), true);
});

// ---------------------------------------------------------------------------
// Response headers: upstream-rate-limit domain, no scheduler side effects.
// ---------------------------------------------------------------------------

test('response header ingestion classifies remaining capacity without a reset', async t => {
  const { store, clock, accountId } = await fixture(t);
  const collector = collectorFor({ store, clock, probe: billingOnly(billingBody({ limit: 1000, used: 100 })) });
  const zero = collector.ingestResponseHeaders({ accountId, headers: { 'x-ratelimit-remaining-requests': '0', 'x-ratelimit-limit-requests': '100' }, correlationId: 'req-1' });
  assert.equal(zero.ingested.length, 2);
  const rows = store.listQuotaObservations({ accountId });
  const remaining = rows.find(row => row.metric === grokQuotaMetrics.rateLimitRequestsRemaining);
  assert.equal(remaining.scope, 'request');
  assert.equal(remaining.capacity_class, 'rate-limit-or-exhaustion');
  assert.equal(remaining.reset_at, null);
  collector.ingestResponseHeaders({ accountId, headers: { 'x-ratelimit-remaining-requests': '5' }, correlationId: 'req-2' });
  assert.equal(store.listQuotaObservations({ accountId }).some(row => row.metric === grokQuotaMetrics.rateLimitRequestsRemaining && row.capacity_class === 'available'), true);
});

// ---------------------------------------------------------------------------
// Idempotency, correction, restart.
// ---------------------------------------------------------------------------

test('duplicate observation identity is idempotent and a late correction supersedes without rewriting', async t => {
  const { store, ledger, reconciler, accountId } = await fixture(t);
  const first = ledger.ingestQuota({ sourceObservationId: 'dup', accountId, scope: 'account', metric: grokQuotaMetrics.monthlyUsedPercent, value: 10, unit: 'percent', source: 'grok-cli-oauth.billing', quality: 'authoritative', freshness: 'fresh', provider: GROK_CLI_OAUTH_PROVIDER, periodKind: 'monthly', periodStart: PERIOD_START, resetAt: PERIOD_END, observedAt: PERIOD_START });
  const replay = ledger.ingestQuota({ sourceObservationId: 'dup', accountId, scope: 'account', metric: grokQuotaMetrics.monthlyUsedPercent, value: 10, unit: 'percent', source: 'grok-cli-oauth.billing', quality: 'authoritative', freshness: 'fresh', provider: GROK_CLI_OAUTH_PROVIDER, periodKind: 'monthly', periodStart: PERIOD_START, resetAt: PERIOD_END, observedAt: PERIOD_START });
  assert.equal(replay.inserted, false);
  assert.equal(replay.id, first.id);
  const correction = ledger.ingestQuota({ sourceObservationId: 'dup-fix', accountId, scope: 'account', metric: grokQuotaMetrics.monthlyUsedPercent, value: 12, unit: 'percent', source: 'grok-cli-oauth.billing', quality: 'authoritative', freshness: 'fresh', provider: GROK_CLI_OAUTH_PROVIDER, periodKind: 'monthly', periodStart: PERIOD_START, resetAt: PERIOD_END, correctionOfId: first.id, observedAt: '2026-07-02T00:00:00.000Z' });
  assert.equal(store.getQuotaObservation(first.id).numeric_value, 10);
  const windows = reconciler.quotaWindows({ accountId, at: PERIOD_START });
  assert.equal(windows.currentWindow.metrics[grokQuotaMetrics.monthlyUsedPercent].value, 12);
  assert.equal(store.getQuotaObservation(correction.id).correction_of_id, first.id);
});

test('history survives restart and reopened store reconciles the same windows', async t => {
  const clock = { value: PERIOD_START };
  const dataDir = await tempDir(t);
  const accountId = crypto.randomUUID();
  const first = await openStack(t, dataDir, clock);
  first.store.createAccount({ id: accountId, upstreamIdentityHash: crypto.createHash('sha256').update(accountId).digest('hex'), at: PERIOD_START });
  await collectorFor({ store: first.store, clock, probe: billingOnly(billingBody({ limit: 1000, used: 100 })) }).collectAccount(accountId, { trigger: 'periodic' });
  const before = first.store.listQuotaObservations({ accountId }).length;
  await first.store.close();

  const second = await openStack(t, dataDir, clock);
  assert.equal(second.store.listQuotaObservations({ accountId }).length, before);
  const windows = second.reconciler.quotaWindows({ accountId, at: PERIOD_START });
  assert.equal(windows.currentWindow.metrics[grokQuotaMetrics.monthlyLimit].value, 1000);
});

// ---------------------------------------------------------------------------
// Windows: monotonic progression, reset rollover, stale transition.
// ---------------------------------------------------------------------------

test('same-period runs progress monotonically and never overwrite the prior period on reset rollover', async t => {
  const { store, reconciler, clock, accountId } = await fixture(t);
  const collector = collectorFor({ store, clock, probe: billingOnly(billingBody({ limit: 1000, used: 100 })) });
  await collector.collectAccount(accountId, { trigger: 'periodic' });
  clock.value = '2026-07-11T00:00:00.000Z';
  await collectorFor({ store, clock, probe: billingOnly(billingBody({ limit: 1000, used: 300 })) }).collectAccount(accountId, { trigger: 'periodic' });
  const sameWindow = reconciler.quotaWindows({ accountId, at: '2026-07-11T00:00:00.000Z' });
  assert.equal(sameWindow.windows.length, 1);
  assert.equal(sameWindow.currentWindow.metrics[grokQuotaMetrics.monthlyUsedPercent].value, 30);

  // A new billing period is a distinct window; the July period stays intact as history.
  clock.value = '2026-08-01T00:00:00.000Z';
  await collectorFor({ store, clock, probe: billingOnly(billingBody({ start: PERIOD_END, end: '2026-09-01T00:00:00.000Z', limit: 1000, used: 20 })) }).collectAccount(accountId, { trigger: 'periodic' });
  const rolled = reconciler.quotaWindows({ accountId, at: '2026-08-01T00:00:00.000Z' });
  assert.equal(rolled.windows.length, 2);
  assert.equal(rolled.windows[0].periodStart, PERIOD_START);
  assert.equal(rolled.windows[1].periodStart, PERIOD_END);
  assert.equal(rolled.windows[1].resetDetected, true);
  assert.equal(rolled.windows[1].rolloverFrom, PERIOD_START);
  assert.equal(rolled.windows[0].metrics[grokQuotaMetrics.monthlyUsedPercent].value, 30);
});

test('window freshness transitions to stale once the collection freshness horizon elapses', async t => {
  const { store, reconciler, clock, accountId } = await fixture(t);
  await collectorFor({ store, clock, probe: billingOnly(billingBody({ limit: 1000, used: 100 })), billingFreshnessMs: 900_000 }).collectAccount(accountId, { trigger: 'periodic' });
  assert.equal(reconciler.quotaWindows({ accountId, at: PERIOD_START }).currentWindow.metrics[grokQuotaMetrics.monthlyLimit].freshness, 'fresh');
  const later = reconciler.quotaWindows({ accountId, at: '2026-07-01T01:00:00.000Z' });
  assert.equal(later.currentWindow.metrics[grokQuotaMetrics.monthlyLimit].freshness, 'stale');
});

// ---------------------------------------------------------------------------
// Projection: prerequisites, sample counts, burn, precedence.
// ---------------------------------------------------------------------------

async function seedPercentSamples(t, samples) {
  const { store, reconciler, clock, accountId } = await fixture(t);
  for (const { at, used } of samples) {
    clock.value = at;
    await collectorFor({ store, clock, probe: billingOnly(billingBody({ limit: 1000, used })) }).collectAccount(accountId, { trigger: 'periodic' });
  }
  return { store, reconciler, accountId };
}

test('projection is unavailable with zero or one sample and becomes eligible with two ordered samples', async t => {
  const none = await fixture(t);
  const empty = none.reconciler.projectSubscriptionCredit({ accountId: none.accountId, at: PERIOD_START });
  assert.equal(empty.eligible, false);
  assert.equal(empty.reason, 'no-current-window');
  assert.equal(empty.sampleCount, 0);

  const one = await seedPercentSamples(t, [{ at: '2026-07-10T00:00:00.000Z', used: 100 }]);
  const single = one.reconciler.projectSubscriptionCredit({ accountId: one.accountId, at: '2026-07-10T00:00:00.000Z' });
  assert.equal(single.eligible, false);
  assert.equal(single.prerequisites.samples.satisfied, false);
  assert.equal(single.sampleCount, 1);

  const two = await seedPercentSamples(t, [{ at: '2026-07-10T00:00:00.000Z', used: 100 }, { at: '2026-07-11T00:00:00.000Z', used: 300 }]);
  const projection = two.reconciler.projectSubscriptionCredit({ accountId: two.accountId, at: '2026-07-11T00:00:00.000Z' });
  assert.equal(projection.eligible, true);
  assert.equal(projection.sampleCount, 2);
  assert.equal(projection.reason, 'linear-observed-rate');
  assert.equal(projection.quality, 'estimated');
  assert.equal(projection.exhaustsBeforeReset, true);
  assert.equal(projection.projectedExhaustionAt, '2026-07-14T12:00:00.000Z');
  assert.equal(projection.pace.absolute.total, 1000);
});

test('projection reports zero-burn and reset-elapsed without projecting an exhaustion time', async t => {
  const flat = await seedPercentSamples(t, [{ at: '2026-07-10T00:00:00.000Z', used: 100 }, { at: '2026-07-11T00:00:00.000Z', used: 100 }]);
  const zeroBurn = flat.reconciler.projectSubscriptionCredit({ accountId: flat.accountId, at: '2026-07-11T00:00:00.000Z' });
  assert.equal(zeroBurn.eligible, true);
  assert.equal(zeroBurn.reason, 'zero-burn');
  assert.equal(zeroBurn.projectedExhaustionAt, null);

  const elapsed = flat.reconciler.projectSubscriptionCredit({ accountId: flat.accountId, at: '2026-08-02T00:00:00.000Z' });
  assert.equal(elapsed.eligible, false);
  assert.equal(elapsed.prerequisites.reset.satisfied, false);
  assert.equal(elapsed.reason, 'reset-elapsed');
});

test('projection stays unavailable when the capacity limit never arrives, and never overrides capacity', async t => {
  const { store, reconciler, clock, accountId } = await fixture(t);
  for (const { at, used } of [{ at: '2026-07-10T00:00:00.000Z', used: 100 }, { at: '2026-07-11T00:00:00.000Z', used: 200 }]) {
    clock.value = at;
    await collectorFor({ store, clock, probe: billingOnly(billingBody({ used })) }).collectAccount(accountId, { trigger: 'periodic' });
  }
  const projection = reconciler.projectSubscriptionCredit({ accountId, at: '2026-07-11T00:00:00.000Z' });
  assert.equal(projection.eligible, false);
  assert.equal(projection.reason, 'insufficient-history');
  assert.equal(projection.doesNotOverrideCapacity, true);
});

test('aggregates recompute window eligibility exactly from source rows', async t => {
  const two = await seedPercentSamples(t, [{ at: '2026-07-10T00:00:00.000Z', used: 100 }, { at: '2026-07-11T00:00:00.000Z', used: 300 }]);
  const aggregates = two.reconciler.quotaAggregates({ accountId: two.accountId, at: '2026-07-11T00:00:00.000Z' });
  const percentGroup = aggregates.groups.find(group => group.metrics.includes(grokQuotaMetrics.monthlyUsedPercent));
  assert.equal(percentGroup.windowCount, 1);
  assert.equal(percentGroup.eligibleWindowCount, 1);
  assert.equal(percentGroup.excludedWindowCount, 0);
});

// ---------------------------------------------------------------------------
// Management-refresh service entry point.
// ---------------------------------------------------------------------------

test('management service refreshQuota resolves the handle, triggers management-refresh and sanitizes the summary', async t => {
  const { store, clock, accountId } = await fixture(t);
  const accountService = new AccountService({ store, pseudonymKey: 'm07-t03-pseudonym-key-32-bytes!!', now: () => new Date(clock.value) });
  const collector = collectorFor({ store, clock, probe: billingOnly(billingBody({ limit: 1000, used: 100 })) });
  const management = new AccountManagementService({ accountService, quotaCollector: collector, schedulerQuery: {}, accountingQuery: {}, handleKey: Buffer.alloc(32, 7), now: () => new Date(clock.value) });
  const handle = accountService.pseudonym(accountId);
  const summary = await management.refreshQuota(handle);
  assert.equal(summary.account, handle);
  assert.equal(summary.trigger, 'management-refresh');
  assert.equal(summary.routes.billing.outcome, 'ok');
  assert.equal(JSON.stringify(summary).includes(accountId), false);
  assert.equal(store.listQuotaCollectionRuns({ accountId }).some(run => run.collection_trigger === 'management-refresh'), true);
});

// ---------------------------------------------------------------------------
// Redaction: no credential/body material in any persisted or serialized path.
// ---------------------------------------------------------------------------

test('probe body credentials and identities never reach persisted rows or serialized outputs', async t => {
  const { store, clock, accountId } = await fixture(t);
  const leaky = billingBody({ limit: 1000, used: 100, extra: {
    email: 'leak@example.com', authorization: 'Bearer sk-live-abc.def', token: 'xai-secret-token', note: 'refresh_token=zzz',
  } });
  const collector = collectorFor({ store, clock, probe: scriptedProbe({
    'billing-credits': { outcome: 'http', status: 404 },
    billing: http(leaky),
    'user-subscription': http({ subscriptionTier: 'grok-pro', email: 'leak@example.com' }),
  }) });
  const result = await collector.collectAccount(accountId, { trigger: 'periodic' });
  const serialized = JSON.stringify([result, store.listQuotaObservations({ accountId }), store.listQuotaCollectionRuns({ accountId })]);
  for (const secret of ['leak@example.com', 'Bearer', 'sk-live-abc', 'xai-secret-token', 'refresh_token']) {
    assert.equal(serialized.includes(secret), false, secret);
  }
});

test('the store content-free guard rejects credential-like collection-run metadata', async t => {
  const { store, accountId } = await fixture(t);
  assert.throws(() => store.recordQuotaCollectionRun({
    id: crypto.randomUUID(), runId: crypto.randomUUID(), accountId, provider: GROK_CLI_OAUTH_PROVIDER,
    collectionTrigger: 'periodic', route: 'billing', attempt: 1, outcome: 'ok',
    unavailableFields: [{ field: 'x', reason: 'Bearer sk-live-abc.def' }], observedAt: PERIOD_START,
  }), error => error.code === 'forbidden-value');
  // Content-free reason strings pass the same guard.
  assert.doesNotThrow(() => assertContentFree([{ field: 'config.monthlyLimit', reason: 'missing-or-not-finite' }]));
});

// ---------------------------------------------------------------------------
// Schema migration: v5 store gains the v6 quota-window surface with a backup.
// ---------------------------------------------------------------------------

test('a v5 store migrates forward to the current quota-window schema with a pre-migration backup', async t => {
  const root = await tempDir(t);
  const dataDir = path.join(root, 'store');
  const at = '2026-07-17T19:00:00.000Z';
  const store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
  store.createAccount({ id: crypto.randomUUID(), upstreamIdentityHash: 'a'.repeat(64), at });
  await store.close();

  // Reduce the fresh v6 store to a v5 shape: drop the quota-window columns, the
  // collection-run table and the covering index, then rewind the schema marker.
  const database = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'));
  database.exec('DROP INDEX IF EXISTS quota_window_observations_idx; DROP INDEX IF EXISTS quota_collection_runs_account_idx; DROP INDEX IF EXISTS quota_collection_runs_run_idx; DROP TABLE IF EXISTS quota_collection_runs;');
  for (const column of [...quotaWindowColumnMigrations].reverse()) database.exec(`ALTER TABLE quota_observations DROP COLUMN ${column.name}`);
  database.exec('DELETE FROM schema_migrations WHERE version>=6;');
  database.prepare('INSERT OR REPLACE INTO schema_migrations(version,contract_version,applied_at) VALUES (5,?,?)').run('grok-pool-domain-schema/v5', at);
  database.close();
  await fs.writeFile(path.join(dataDir, 'schema.json'), `${JSON.stringify({ contractVersion: 'grok-pool-writer-schema/v1', schemaVersion: 5 })}\n`, { mode: 0o600 });

  const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(root, 'keys') });
  const result = await migrateStore({ dataDir, keyProvider, backupRoot: path.join(root, 'backups'), now: () => new Date(at) });
  assert.equal(result.migrated, true);
  assert.equal(result.fromVersion, 5);
  assert.equal(result.toVersion, currentSchemaVersion);
  assert.notEqual(result.backup, null);
  assert.equal(await fs.access(result.backup).then(() => true, () => false), true);

  const migrated = await Phase2Store.open({ dataDir });
  t.after(async () => { await migrated.close(); });
  assert.equal(migrated.rawForVerification("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name='quota_collection_runs'")[0].count, 1);
  const verify = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'), { readOnly: true });
  const columns = new Set(verify.prepare('PRAGMA table_info(quota_observations)').all().map(column => column.name));
  verify.close();
  for (const column of quotaWindowColumnMigrations) assert.equal(columns.has(column.name), true, column.name);
});
