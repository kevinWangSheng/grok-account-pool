import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { AccountPseudonymizer } from '../src/observability/events.mjs';
import { OperationalAnalyticsQuery } from '../src/observability/operational-analytics.mjs';
import { HistoricalReportQuery } from '../src/observability/report-analytics.mjs';
import { assertContentFree, Phase2Store } from '../src/storage/store.mjs';

// M08-T04 — historical report analytics. T0 mirrors the frozen Dashboard boundary so the
// Reports/Dashboard parity cases compare identical observation windows.
const T0 = Date.parse('2026-07-20T00:00:00.000Z');
const ACCOUNT = '30000000-0000-4000-8000-0000000000a1';
const ACCOUNT_TWO = '30000000-0000-4000-8000-0000000000a2';
const ACCOUNT_THREE = '30000000-0000-4000-8000-0000000000a3';
const CLIENT = '30000000-0000-4000-8000-0000000000c1';
const PSEUDONYM_KEY = 'm08-t04-report-pseudonym-key';
const DAY = 86_400_000;

let sequence = 0;
function uuid() {
  sequence += 1;
  return `40000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;
}
function iso(ms) { return new Date(ms).toISOString(); }

async function fixture(t, { nowMs = T0, limits } = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m08-report-'));
  const store = await Phase2Store.open({ dataDir, now: () => new Date(nowMs) });
  const raw = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'));
  raw.exec('PRAGMA foreign_keys = ON;');
  const pseudonymizer = new AccountPseudonymizer(PSEUDONYM_KEY);
  const analytics = new OperationalAnalyticsQuery({ store, now: () => new Date(nowMs) });
  const reports = new HistoricalReportQuery({ store, analytics, pseudonymizer, now: () => new Date(nowMs), ...(limits ? { limits } : {}) });
  t.after(async () => { raw.close(); await store.close(); await fs.rm(dataDir, { recursive: true, force: true }); });
  return { store, raw, analytics, reports, pseudonymizer, dataDir };
}

function addAccount(store, id) {
  store.createAccount({ id, upstreamIdentityHash: crypto.createHash('sha256').update(id).digest('hex'), at: iso(T0 - 400 * DAY) });
  return id;
}

function addConversation(store, { updatedAt, bindingState = null, bindingAccount = ACCOUNT } = {}) {
  const conversationId = uuid();
  store.createConversation({ id: conversationId, clientId: CLIENT, at: iso(updatedAt) });
  if (bindingState) store.bindConversation({ conversationId, accountId: bindingAccount, state: bindingState, at: iso(updatedAt) });
  return conversationId;
}

// One logical request with its own turn; attempts may span accounts (retry/migration);
// tokens carry an optional model observation. routeClass defaults to model.
function addRequest(store, raw, {
  conversationId, receivedAt, state = 'completed', durationMs = 100,
  attemptAccounts = [ACCOUNT], attemptClasses = null, tokens = null, routeClass = 'model',
}) {
  const requestId = uuid(); const turnId = uuid();
  store.createTurn({ id: turnId, conversationId, operation: 'new', state: 'completed', at: iso(receivedAt) });
  store.createRequest({ id: requestId, turnId, routeClass, state: 'admitted', at: iso(receivedAt) });
  const completedAt = durationMs === null ? null : iso(receivedAt + durationMs);
  const classes = attemptClasses ?? attemptAccounts.map(() => null);
  const attemptIds = attemptAccounts.map((accountId, index) => {
    const attemptId = uuid(); const failureClass = classes[index] ?? null;
    store.createAttempt({ id: attemptId, requestId, accountId, ordinal: index + 1, at: iso(receivedAt) });
    if (failureClass !== null || index === attemptAccounts.length - 1) {
      store.completeAttempt(attemptId, {
        state: failureClass !== null ? 'failed' : 'completed', failureClass,
        outputBoundary: 'complete', sideEffectState: 'none', at: completedAt ?? iso(receivedAt),
      });
    }
    return attemptId;
  });
  if (state === 'admitted' || state === 'running') {
    if (state === 'running') store.transitionRequest(requestId, 'admitted', 'running', iso(receivedAt));
  } else if (durationMs === null) {
    raw.prepare('UPDATE requests SET state = ? WHERE id = ?').run(state, requestId);
  } else {
    store.transitionRequest(requestId, 'admitted', state, completedAt);
  }
  if (tokens) {
    for (const [category, entry] of Object.entries(tokens)) {
      const { value, model = null } = typeof entry === 'object' && entry !== null ? entry : { value: entry, model: null };
      store.recordUsageObservation({
        id: uuid(), sourceObservationId: `${requestId}-usage`, attemptId: attemptIds[0], modelId: model,
        category, tokenCount: value, source: 'protocol-sse', quality: 'authoritative', observedAt: completedAt ?? iso(receivedAt),
      });
    }
  }
  return requestId;
}

function stripPartial(buckets) { return buckets.map(({ partial, ...bucket }) => bucket); }

test('RPT parity: preset 1d/7d/30d reports are identical to the Dashboard summary at one frozen clock', async t => {
  const { store, raw, analytics, reports } = await fixture(t);
  addAccount(store, ACCOUNT);
  const conversationId = addConversation(store, { updatedAt: T0 - 5 * 60_000, bindingState: 'active' });
  const current = Date.parse('2026-07-19T00:00:00.000Z');
  const request = options => addRequest(store, raw, { conversationId, ...options });
  request({ receivedAt: current + 0 * 3_600_000, durationMs: 100, tokens: { input: 100, output: 50, reasoning: 20, cached: 25, total: 150 } });
  request({ receivedAt: current + 6 * 3_600_000, durationMs: 200, attemptAccounts: [ACCOUNT, ACCOUNT], attemptClasses: ['network', null], tokens: { input: 200, output: 100, reasoning: 40, cached: 50, total: 300 } });
  request({ receivedAt: current + 12 * 3_600_000, state: 'failed', durationMs: 300, attemptClasses: ['timeout'] });
  request({ receivedAt: current + 18 * 3_600_000, state: 'failed', durationMs: null, attemptAccounts: [ACCOUNT, ACCOUNT, ACCOUNT], attemptClasses: ['timeout', 'timeout', 'authorization'] });
  request({ receivedAt: current + 23.5 * 3_600_000, durationMs: 500 });
  request({ receivedAt: current - DAY + 6 * 3_600_000, durationMs: 80 });
  for (let day = current - 29 * DAY; day < current - DAY; day += DAY) request({ receivedAt: day + 12 * 3_600_000, durationMs: 60 });

  for (const preset of ['1d', '7d', '30d']) {
    const dashboard = analytics.summary({ timeframe: preset });
    const report = reports.report({ preset });
    assert.equal(report.preset, preset);
    assert.equal(report.snapshotAt, dashboard.snapshotAt);
    assert.deepEqual(report.range, { from: dashboard.window.from, to: dashboard.window.to });
    assert.equal(report.bucket.seconds, dashboard.window.bucketSeconds);
    assert.equal(report.bucket.count, dashboard.window.bucketCount);
    assert.deepEqual(report.summary.requests, dashboard.requests, `${preset} requests`);
    assert.deepEqual(report.summary.topError, dashboard.topError, `${preset} topError`);
    assert.deepEqual(report.summary.latency, dashboard.latency, `${preset} latency`);
    assert.deepEqual(report.summary.tokens, dashboard.tokens, `${preset} tokens`);
    assert.deepEqual(stripPartial(report.series), dashboard.buckets, `${preset} series`);
    assert.ok(report.series.every(bucket => bucket.partial === false), `${preset} aligned preset buckets are never partial`);
    assert.equal(report.comparison.canCompare, dashboard.comparison.canCompare, `${preset} canCompare`);
    assert.equal(report.comparison.earliestRetainedAt, dashboard.comparison.earliestRetainedAt, `${preset} earliestRetainedAt`);
    if (dashboard.comparison.previous) {
      assert.deepEqual(report.comparison.previous.requests, dashboard.comparison.previous.requests, `${preset} previous requests`);
      assert.deepEqual(report.comparison.previous.latency, dashboard.comparison.previous.latency, `${preset} previous latency`);
      assert.deepEqual(report.comparison.previous.tokens, dashboard.comparison.previous.tokens, `${preset} previous tokens`);
      assert.deepEqual(stripPartial(report.comparison.previous.buckets), dashboard.comparison.previous.buckets, `${preset} previous series`);
    } else {
      assert.equal(report.comparison.previous, null, `${preset} previous`);
    }
  }
});

test('RPT range: custom hourly range marks partial first/last buckets and honors half-open boundaries', async t => {
  const { store, raw, reports } = await fixture(t);
  addAccount(store, ACCOUNT);
  const conversationId = addConversation(store, { updatedAt: T0 - 5 * 60_000 });
  const request = options => addRequest(store, raw, { conversationId, ...options });
  const fromMs = Date.parse('2026-07-19T06:30:00.000Z'); const toMs = Date.parse('2026-07-20T06:30:00.000Z');
  request({ receivedAt: fromMs }); // exactly at from: included
  request({ receivedAt: fromMs - 1 }); // before from: excluded
  request({ receivedAt: toMs - 1 }); // to-1ms: included
  request({ receivedAt: toMs }); // exactly at to: excluded
  request({ receivedAt: Date.parse('2026-07-19T23:00:00.000-07:00') }); // non-UTC offset = 2026-07-20T06:00Z
  const report = reports.report({ from: iso(fromMs), to: iso(toMs), bucket: 'hour' });
  assert.deepEqual(report.range, { from: iso(fromMs), to: iso(toMs) });
  assert.equal(report.bucket.mode, 'hour');
  assert.equal(report.bucket.count, 25);
  assert.equal(report.series.length, 25);
  assert.equal(report.series[0].from, '2026-07-19T06:00:00.000Z');
  assert.equal(report.series[0].partial, true);
  assert.equal(report.series[1].partial, false);
  assert.equal(report.series[23].partial, false);
  assert.equal(report.series[24].partial, true);
  assert.equal(report.series[24].to, '2026-07-20T07:00:00.000Z');
  assert.equal(report.series[0].requests, 1); // at from
  assert.equal(report.series[24].requests, 2); // to-1ms and the 06:00Z offset row
  assert.equal(report.summary.requests.total, 3);
  assert.equal(report.series.reduce((sum, bucket) => sum + bucket.requests, 0), 3);
});

test('RPT range: daily custom range, leap day and default bucket selection', async t => {
  const leapT0 = Date.parse('2024-03-01T00:00:00.000Z');
  const { store, raw, reports } = await fixture(t, { nowMs: leapT0 });
  addAccount(store, ACCOUNT);
  const conversationId = addConversation(store, { updatedAt: leapT0 - 5 * 60_000 });
  addRequest(store, raw, { conversationId, receivedAt: Date.parse('2024-02-29T12:00:00.000Z') });
  addRequest(store, raw, { conversationId, receivedAt: Date.parse('2024-02-10T12:00:00.000Z') });
  const report = reports.report({ from: '2024-02-01T12:00:00.000Z', to: '2024-03-01T12:00:00.000Z' });
  assert.equal(report.bucket.mode, 'day'); // default for ranges above two days
  assert.equal(report.bucket.count, 30); // 2024 is a leap year: partial Feb 1 plus Feb 2..Mar 1
  assert.equal(report.series[0].partial, true);
  assert.equal(report.series[0].from, '2024-02-01T00:00:00.000Z');
  assert.equal(report.series.at(-1).from, '2024-03-01T00:00:00.000Z');
  assert.equal(report.series.at(-1).partial, true); // to cuts 12h into the Mar 1 bucket
  assert.equal(report.series.at(-2).from, '2024-02-29T00:00:00.000Z');
  assert.equal(report.series.at(-2).partial, false);
  assert.equal(report.series.at(-2).requests, 1);
  assert.equal(report.summary.requests.total, 2);
  const hourly = reports.report({ from: '2024-02-29T00:00:00.000Z', to: '2024-03-01T00:00:00.000Z' });
  assert.equal(hourly.bucket.mode, 'hour'); // default for ranges up to two days
  assert.equal(hourly.bucket.count, 24);
  assert.equal(hourly.series[12].requests, 1);
});

test('RPT retention: truncated coverage and insufficient previous history are explicit', async t => {
  const { store, raw, reports } = await fixture(t);
  addAccount(store, ACCOUNT);
  const conversationId = addConversation(store, { updatedAt: T0 - 5 * 60_000 });
  const retained = Date.parse('2026-07-10T00:00:00.000Z');
  addRequest(store, raw, { conversationId, receivedAt: retained });
  const report = reports.report({ from: '2026-07-01T00:00:00.000Z', to: '2026-07-20T00:00:00.000Z' });
  assert.equal(report.coverage.truncated, true);
  assert.equal(report.coverage.earliestRetainedAt, iso(retained));
  assert.equal(report.coverage.coveredFrom, iso(retained));
  assert.equal(report.comparison.canCompare, false);
  assert.equal(report.comparison.previous, null);
  assert.equal(report.summary.requests.total, 1);

  // Untruncated coverage when retained history reaches the range start.
  const covered = reports.report({ from: iso(retained), to: '2026-07-20T00:00:00.000Z' });
  assert.equal(covered.coverage.truncated, false);
  assert.equal(covered.coverage.coveredFrom, iso(retained));
  assert.equal(covered.comparison.canCompare, false); // previous equal range is still unreachable

  // Empty store: no truncation claim, no comparison, known-zero values.
  const empty = await fixture(t);
  const emptyReport = empty.reports.report({ from: '2026-07-01T00:00:00.000Z', to: '2026-07-20T00:00:00.000Z' });
  assert.deepEqual(emptyReport.coverage.truncated, false);
  assert.equal(emptyReport.coverage.earliestRetainedAt, null);
  assert.equal(emptyReport.comparison.canCompare, false);
  assert.equal(emptyReport.summary.requests.total, 0);
  assert.equal(emptyReport.summary.requests.errorRate, null);
  assert.equal(emptyReport.summary.latency, null);
  assert.deepEqual(emptyReport.summary.tokens, { input: 0, output: 0, reasoning: 0, cached: 0, total: 0 });
  assert.equal(emptyReport.summary.accountsActive.count, 0);
  assert.equal(emptyReport.distributions.byAccount.rows.length, 0);
  assert.equal(emptyReport.distributions.byAccount.unattributed.requests, 0);
  assert.equal(emptyReport.distributions.byRouteClass.rows.length, 0);
});

test('RPT comparison: previous equal range reconciles with an independent oracle', async t => {
  const { store, raw, reports } = await fixture(t);
  addAccount(store, ACCOUNT);
  const conversationId = addConversation(store, { updatedAt: T0 - 5 * 60_000 });
  const request = options => addRequest(store, raw, { conversationId, ...options });
  const fromMs = Date.parse('2026-07-10T00:00:00.000Z'); const toMs = Date.parse('2026-07-20T00:00:00.000Z');
  request({ receivedAt: fromMs + DAY, durationMs: 100, tokens: { input: 10, output: 5, total: 15 } });
  request({ receivedAt: fromMs + 2 * DAY, state: 'failed', durationMs: 200, attemptClasses: ['timeout'] });
  request({ receivedAt: fromMs - DAY, durationMs: 50, tokens: { input: 4, output: 2, total: 6 } }); // previous range
  request({ receivedAt: fromMs - 5 * DAY, state: 'failed', durationMs: 70, attemptClasses: ['network'] }); // previous range
  request({ receivedAt: fromMs - 10 * DAY, durationMs: 40 }); // exactly at the previous range start: retained history reaches it
  const report = reports.report({ from: iso(fromMs), to: iso(toMs) });
  assert.equal(report.comparison.canCompare, true);
  const previous = report.comparison.previous;
  assert.deepEqual(previous.window.from, iso(fromMs - (toMs - fromMs)));
  assert.deepEqual(previous.window.to, iso(fromMs));
  assert.equal(previous.requests.total, 3);
  assert.equal(previous.requests.failed, 1);
  assert.equal(previous.requests.errorRate, 1 / 3);
  assert.equal(previous.latency.averageMs, (50 + 70 + 40) / 3);
  assert.equal(previous.tokens.input, 4);
  // Independent SQL oracle for the previous window.
  const oracle = store.rawForVerification("SELECT count(*) AS c FROM requests WHERE received_at>=? AND received_at<?", iso(fromMs - (toMs - fromMs)), iso(fromMs))[0];
  assert.equal(previous.requests.total, oracle.c);
});

test('RPT distributions: account/model/session/routeClass with own denominators and unattributed rows', async t => {
  const { store, raw, reports, pseudonymizer } = await fixture(t);
  addAccount(store, ACCOUNT); addAccount(store, ACCOUNT_TWO); addAccount(store, ACCOUNT_THREE);
  const sessionOne = addConversation(store, { updatedAt: T0 - 5 * 60_000 });
  const sessionTwo = addConversation(store, { updatedAt: T0 - 6 * 60_000, bindingAccount: ACCOUNT_TWO });
  const day = Date.parse('2026-07-19T00:00:00.000Z');
  // Migrated/retried request: attempts on two accounts -> one attribution per account.
  addRequest(store, raw, {
    conversationId: sessionOne, receivedAt: day + 3_600_000, durationMs: 300,
    attemptAccounts: [ACCOUNT, ACCOUNT_TWO], attemptClasses: ['network', null],
    tokens: { input: { value: 100, model: 'grok-4' }, output: { value: 50, model: 'grok-4' }, total: { value: 150, model: 'grok-4' } },
  });
  // Single-account failure with a different model.
  addRequest(store, raw, {
    conversationId: sessionOne, receivedAt: day + 2 * 3_600_000, state: 'failed', durationMs: 100,
    attemptAccounts: [ACCOUNT_TWO], attemptClasses: ['timeout'],
    tokens: { input: { value: 10, model: 'grok-3' }, total: { value: 10, model: 'grok-3' } },
  });
  // Request whose usage leaves carry no model observation (null model -> unattributed model).
  addRequest(store, raw, {
    conversationId: sessionTwo, receivedAt: day + 3 * 3_600_000, durationMs: 80,
    attemptAccounts: [ACCOUNT_THREE], tokens: { input: 20, total: 20 }, routeClass: 'model-auxiliary',
  });
  // Request without attempts (unattributed account) and without usage (unattributed model).
  const orphan = uuid(); const orphanTurn = uuid();
  store.createTurn({ id: orphanTurn, conversationId: sessionTwo, operation: 'new', state: 'completed', at: iso(day + 4 * 3_600_000) });
  store.createRequest({ id: orphan, turnId: orphanTurn, routeClass: 'model', state: 'admitted', at: iso(day + 4 * 3_600_000) });
  store.transitionRequest(orphan, 'admitted', 'cancelled', iso(day + 4 * 3_600_000 + 10));

  const report = reports.report({ preset: '1d' });
  const { byAccount, byModel, bySession, byRouteClass } = report.distributions;

  assert.equal(byAccount.rows.length, 3);
  const accountOne = byAccount.rows.find(row => row.account === pseudonymizer.forAccount(ACCOUNT));
  const accountTwo = byAccount.rows.find(row => row.account === pseudonymizer.forAccount(ACCOUNT_TWO));
  const accountThree = byAccount.rows.find(row => row.account === pseudonymizer.forAccount(ACCOUNT_THREE));
  assert.deepEqual({ requests: accountOne.requests, attempts: accountOne.attempts }, { requests: 1, attempts: 1 });
  assert.deepEqual({ requests: accountTwo.requests, attempts: accountTwo.attempts, failedAttempts: accountTwo.failedAttempts }, { requests: 2, attempts: 2, failedAttempts: 1 });
  assert.deepEqual({ requests: accountThree.requests, attempts: accountThree.attempts }, { requests: 1, attempts: 1 });
  assert.deepEqual({ requests: byAccount.unattributed.requests, attempts: byAccount.unattributed.attempts }, { requests: 1, attempts: 0 });
  assert.equal(byAccount.denominator, 5); // 4 requests; the migrated request counts once per serving account
  const accountShareSum = byAccount.rows.reduce((sum, row) => sum + row.share, 0) + byAccount.unattributed.share;
  assert.ok(Math.abs(accountShareSum - 1) < 1e-12);
  assert.ok(byAccount.rows.every(row => /^acct-[0-9a-f]{16}$/.test(row.account)));

  assert.equal(byModel.rows.length, 2);
  const grok4 = byModel.rows.find(row => row.model === 'grok-4');
  const grok3 = byModel.rows.find(row => row.model === 'grok-3');
  assert.equal(grok4.requests, 1);
  assert.deepEqual(grok4.tokens, { input: 100, output: 50, reasoning: 0, cached: 0, total: 150 });
  assert.equal(grok3.requests, 1);
  assert.deepEqual(grok3.tokens, { input: 10, output: 0, reasoning: 0, cached: 0, total: 10 });
  // Unattributed: one request with null-model usage leaves plus one request without any usage.
  assert.equal(byModel.unattributed.requests, 2);
  assert.equal(byModel.denominator, 4);

  assert.equal(bySession.rows.length, 2);
  const one = bySession.rows.find(row => row.sessionId === sessionOne);
  const two = bySession.rows.find(row => row.sessionId === sessionTwo);
  assert.deepEqual({ requests: one.requests, success: one.success, failed: one.failed }, { requests: 2, success: 1, failed: 1 });
  assert.deepEqual({ requests: two.requests, success: two.success, cancelled: two.cancelled }, { requests: 2, success: 1, cancelled: 1 });
  assert.equal(bySession.denominator, 4);
  assert.equal(bySession.unattributed, null);

  assert.equal(byRouteClass.rows.length, 2);
  const model = byRouteClass.rows.find(row => row.routeClass === 'model');
  const auxiliary = byRouteClass.rows.find(row => row.routeClass === 'model-auxiliary');
  assert.deepEqual({ requests: model.requests, failed: model.failed, cancelled: model.cancelled }, { requests: 3, failed: 1, cancelled: 1 });
  assert.equal(auxiliary.requests, 1);
  assert.equal(byRouteClass.denominator, 4);

  // Active accounts: distinct serving accounts only.
  assert.equal(report.summary.accountsActive.count, 3);
  assert.equal(report.cost, null);
  assert.equal(report.timezone, 'UTC');
  assert.equal(report.sourceQuality.cost.includes('unavailable'), true);
});

test('RPT distributions: bounded rows fold into other with an explicit truncated flag', async t => {
  const { store, raw, reports } = await fixture(t, { limits: { maxDistributionRows: 2 } });
  addAccount(store, ACCOUNT); addAccount(store, ACCOUNT_TWO); addAccount(store, ACCOUNT_THREE);
  const conversationId = addConversation(store, { updatedAt: T0 - 5 * 60_000 });
  const day = Date.parse('2026-07-19T00:00:00.000Z');
  addRequest(store, raw, { conversationId, receivedAt: day + 3_600_000, attemptAccounts: [ACCOUNT] });
  addRequest(store, raw, { conversationId, receivedAt: day + 2 * 3_600_000, attemptAccounts: [ACCOUNT] });
  addRequest(store, raw, { conversationId, receivedAt: day + 3 * 3_600_000, attemptAccounts: [ACCOUNT_TWO] });
  addRequest(store, raw, { conversationId, receivedAt: day + 4 * 3_600_000, attemptAccounts: [ACCOUNT_THREE] });
  const report = reports.report({ preset: '1d' });
  const { byAccount } = report.distributions;
  assert.equal(byAccount.rows.length, 2);
  assert.equal(byAccount.truncated, true);
  assert.equal(byAccount.groups, 3);
  assert.equal(byAccount.rows[0].requests, 2);
  assert.equal(byAccount.other.requests, 1);
  assert.equal(byAccount.other.attempts, 1);
  assert.ok(Math.abs(byAccount.rows[0].share - 0.5) < 1e-12);
  assert.ok(Math.abs(byAccount.other.share - 0.25) < 1e-12);
  assert.equal(byAccount.denominator, 4);
});

test('RPT unknown usage and corrections preserve M08-T03 token semantics over custom ranges', async t => {
  const { store, raw, reports } = await fixture(t);
  addAccount(store, ACCOUNT);
  const conversationId = addConversation(store, { updatedAt: T0 - 5 * 60_000 });
  const day = Date.parse('2026-07-19T00:00:00.000Z');
  const requestId = addRequest(store, raw, { conversationId, receivedAt: day + 3_600_000, tokens: { input: 10, total: 10 } });
  const attemptId = store.listAttemptsForRequest(requestId)[0].id;
  const original = store.rawForVerification("SELECT id FROM usage_observations WHERE request_id=? AND category='input'", requestId)[0].id;
  store.recordUsageObservation({ id: uuid(), sourceObservationId: `${requestId}-unknown`, attemptId, category: 'input', tokenCount: null, source: 'correction-test', quality: 'unknown', correctionOfId: original, observedAt: iso(day + 3_600_000 + 1000) });
  const unknown = reports.report({ preset: '1d' });
  assert.equal(unknown.summary.tokens.input, null); // observed only with unknown values
  assert.equal(unknown.summary.tokens.output, 0); // unobserved category stays known zero
  assert.equal(unknown.summary.tokens.total, 10);
  store.recordUsageObservation({ id: uuid(), sourceObservationId: `${requestId}-final`, attemptId, category: 'input', tokenCount: 5, source: 'correction-test', quality: 'derived', correctionOfId: store.rawForVerification("SELECT id FROM usage_observations WHERE correction_of_id=?", original)[0].id, observedAt: iso(day + 3_600_000 + 2000) });
  const corrected = reports.report({ preset: '1d' });
  assert.equal(corrected.summary.tokens.input, 5);
});

test('RPT snapshot: concurrent ingestion returns one internally consistent snapshot', async t => {
  const { store, raw, reports } = await fixture(t);
  addAccount(store, ACCOUNT);
  const conversationId = addConversation(store, { updatedAt: T0 - 5 * 60_000 });
  addRequest(store, raw, { conversationId, receivedAt: Date.parse('2026-07-19T01:00:00.000Z') });
  const turnId = uuid(); const requestId = uuid();
  store.createTurn({ id: turnId, conversationId, operation: 'new', state: 'completed', at: '2026-07-19T02:00:00.000Z' });
  raw.exec('BEGIN IMMEDIATE');
  raw.prepare("INSERT INTO requests(id, turn_id, route_class, state, received_at) VALUES (?, ?, 'model', 'completed', ?)")
    .run(requestId, turnId, '2026-07-19T02:00:00.000Z');
  const during = reports.report({ preset: '1d' });
  assert.equal(during.summary.requests.total, 1);
  assert.equal(during.distributions.bySession.denominator, 1);
  raw.exec('COMMIT');
  const after = reports.report({ preset: '1d' });
  assert.equal(after.summary.requests.total, 2);
  assert.equal(after.series.reduce((sum, bucket) => sum + bucket.requests, 0), 2);
  assert.equal(after.distributions.bySession.denominator, 2);
  assert.equal(after.distributions.byRouteClass.denominator, 2);
  assert.equal(after.snapshotAt, iso(T0));
});

test('RPT reconciliation: custom-range totals, series and distributions equal independent SQL', async t => {
  const { store, raw, reports } = await fixture(t);
  addAccount(store, ACCOUNT); addAccount(store, ACCOUNT_TWO);
  const conversationId = addConversation(store, { updatedAt: T0 - 5 * 60_000 });
  const fromMs = Date.parse('2026-07-05T06:00:00.000Z'); const toMs = Date.parse('2026-07-19T18:00:00.000Z');
  for (let index = 0; index < 100; index += 1) {
    addRequest(store, raw, {
      conversationId, receivedAt: fromMs + index * 3 * 3_600_000,
      state: index % 10 === 9 ? 'failed' : 'completed', durationMs: 50 + index,
      attemptAccounts: [index % 2 === 0 ? ACCOUNT : ACCOUNT_TWO],
      attemptClasses: index % 10 === 9 ? ['network'] : undefined,
      tokens: index % 10 === 9 ? null : { input: { value: 10, model: 'grok-4' }, output: { value: 5, model: 'grok-4' }, total: { value: 15, model: 'grok-4' } },
    });
  }
  const report = reports.report({ from: iso(fromMs), to: iso(toMs) });
  const { from, to } = report.range;
  const count = (sql, ...params) => store.rawForVerification(sql, ...params)[0].c;
  assert.equal(report.summary.requests.total, count('SELECT count(*) AS c FROM requests WHERE received_at>=? AND received_at<?', from, to));
  assert.equal(report.summary.requests.total, 100);
  assert.equal(report.series.reduce((sum, bucket) => sum + bucket.requests, 0), 100);
  assert.equal(report.summary.requests.failed, count("SELECT count(*) AS c FROM requests WHERE state='failed' AND received_at>=? AND received_at<?", from, to));
  assert.equal(report.summary.requests.attempts, count('SELECT count(*) AS c FROM attempts a JOIN requests r ON r.id=a.request_id WHERE r.received_at>=? AND r.received_at<?', from, to));
  assert.equal(report.summary.tokens.input, count(`SELECT coalesce(sum(u.token_count),0) AS c FROM usage_observations u JOIN requests r ON r.id=u.request_id
    WHERE u.category='input' AND r.received_at>=? AND r.received_at<? AND NOT EXISTS (SELECT 1 FROM usage_observations x WHERE x.correction_of_id=u.id)`, from, to));
  assert.equal(report.summary.accountsActive.count, count('SELECT count(DISTINCT a.account_id) AS c FROM attempts a JOIN requests r ON r.id=a.request_id WHERE a.account_id IS NOT NULL AND r.received_at>=? AND r.received_at<?', from, to));
  const durations = Array.from({ length: 100 }, (_, index) => 50 + index);
  assert.equal(report.summary.latency.p50Ms, durations[Math.ceil(0.5 * 100) - 1]);
  assert.equal(report.summary.latency.p95Ms, durations[Math.ceil(0.95 * 100) - 1]);
  // Per-day series equals independent per-day counts.
  for (const bucket of report.series) {
    const expected = count('SELECT count(*) AS c FROM requests WHERE received_at>=? AND received_at<?', bucket.from, bucket.to);
    assert.equal(bucket.requests, expected, `bucket ${bucket.from}`);
  }
  assert.equal(report.distributions.byAccount.rows.length, 2);
  assert.equal(report.distributions.byAccount.rows.reduce((sum, row) => sum + row.requests, 0) + report.distributions.byAccount.unattributed.requests, 100);
  assert.equal(report.distributions.byModel.rows[0].model, 'grok-4');
  assert.equal(report.distributions.byModel.rows[0].requests, 90);
  assert.equal(report.distributions.byModel.unattributed.requests, 10);
});

test('RPT validation: typed errors for conflict, invalid, inverted, wide ranges and bad buckets', async t => {
  const { reports } = await fixture(t);
  assert.throws(() => reports.report({ preset: '12h' }), error => error.code === 'report-preset-invalid');
  assert.throws(() => reports.report({ preset: '1d', from: '2026-07-19T00:00:00.000Z' }), error => error.code === 'report-input-conflict');
  assert.throws(() => reports.report({ preset: '1d', bucket: 'hour' }), error => error.code === 'report-input-conflict');
  assert.throws(() => reports.report({ from: '2026-07-19T00:00:00.000Z' }), error => error.code === 'report-range-invalid');
  assert.throws(() => reports.report({ from: 'not-a-date', to: '2026-07-19T00:00:00.000Z' }), error => error.code === 'report-range-invalid');
  assert.throws(() => reports.report({ from: '2026-07-20T00:00:00.000Z', to: '2026-07-19T00:00:00.000Z' }), error => error.code === 'report-range-invalid');
  assert.throws(() => reports.report({ from: '2026-07-19T00:00:00.000Z', to: '2026-07-19T00:00:00.000Z' }), error => error.code === 'report-range-invalid');
  assert.throws(() => reports.report({ from: '2025-01-01T00:00:00.000Z', to: '2026-07-19T00:00:00.000Z' }), error => error.code === 'report-range-too-wide');
  assert.throws(() => reports.report({ from: '2026-07-19T00:00:00.000Z', to: '2026-07-20T00:00:00.000Z', bucket: 'minute' }), error => error.code === 'report-bucket-invalid');
  assert.throws(() => reports.report({ from: '2026-06-01T00:00:00.000Z', to: '2026-07-19T00:00:00.000Z', bucket: 'hour' }), error => error.code === 'report-bucket-invalid');
});

test('RPT privacy: reports carry no content, credential, or account-identifying material', async t => {
  const { store, raw, reports } = await fixture(t);
  addAccount(store, ACCOUNT); addAccount(store, ACCOUNT_TWO);
  const conversationId = addConversation(store, { updatedAt: T0 - 5 * 60_000 });
  const day = Date.parse('2026-07-19T00:00:00.000Z');
  addRequest(store, raw, { conversationId, receivedAt: day + 3_600_000, tokens: { input: { value: 10, model: 'grok-4' }, total: { value: 10, model: 'grok-4' } } });
  addRequest(store, raw, { conversationId, receivedAt: day + 2 * 3_600_000, attemptAccounts: [ACCOUNT_TWO] });
  for (const report of [reports.report({ preset: '1d' }), reports.report({ preset: '30d' }), reports.report({ from: iso(day - DAY), to: iso(day + DAY) })]) {
    assertContentFree(JSON.parse(JSON.stringify(report)));
    const serialized = JSON.stringify(report);
    assert.equal(serialized.includes(ACCOUNT), false);
    assert.equal(serialized.includes(ACCOUNT_TWO), false);
    assert.equal(/prompt|responseBody|credential|Bearer|email|refresh.?token/i.test(serialized), false);
  }
});

test('RPT scale: 100-request custom range and 10k-request 30d forced-recompute smoke under 250 ms', async t => {
  const { store, raw, reports } = await fixture(t);
  addAccount(store, ACCOUNT); addAccount(store, ACCOUNT_TWO);
  const conversationId = addConversation(store, { updatedAt: T0 - 5 * 60_000 });
  const start = Date.parse('2026-06-20T00:00:00.000Z');
  for (let index = 0; index < 10_000; index += 1) {
    addRequest(store, raw, {
      conversationId, receivedAt: start + index * 250_000,
      state: index % 5 === 4 ? 'failed' : 'completed', durationMs: 20 + (index % 500),
      attemptAccounts: [index % 2 === 0 ? ACCOUNT : ACCOUNT_TWO],
      attemptClasses: index % 5 === 4 ? ['timeout', null] : undefined,
      tokens: index % 5 === 4 ? null : { input: { value: 10, model: 'grok-4' }, output: { value: 5, model: 'grok-4' }, total: { value: 15, model: 'grok-4' } },
    });
  }
  reports.report({ preset: '30d' }); // warm the SQLite/OS pages
  const samples = [];
  for (let run = 0; run < 7; run += 1) {
    reports.cache.clear(); // force the full domain recompute; the cache must not hide cost here
    const started = performance.now();
    reports.report({ preset: '30d' });
    samples.push(performance.now() - started);
  }
  const p95 = samples.sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1];
  t.diagnostic(`30d report recompute p95 at 10k requests: ${p95.toFixed(3)} ms (bound 250 ms; 100k measurement in scripts/m08-t04-measure.mjs)`);
  assert.ok(p95 <= 250);
});

test('RPT cache: a watermark-validated hit is identical to recomputation and any write invalidates it', async t => {
  const { store, raw, reports } = await fixture(t);
  addAccount(store, ACCOUNT);
  const conversationId = addConversation(store, { updatedAt: T0 - 5 * 60_000 });
  addRequest(store, raw, { conversationId, receivedAt: T0 - 2 * DAY, tokens: { input: { value: 10, model: 'grok-4' }, total: { value: 10, model: 'grok-4' } } });
  const from = iso(T0 - 3 * DAY); const to = iso(T0);

  const first = reports.report({ from, to });
  assert.equal(reports.cache.size, 1);
  const hit = reports.report({ from, to });
  // A hit is byte-identical to recomputation at the unchanged snapshot (snapshotAt aside).
  const strip = ({ snapshotAt, ...rest }) => rest;
  assert.deepEqual(strip(hit), strip(first));

  // Any write through the store invalidates: the next call recomputes and sees the new row.
  addRequest(store, raw, { conversationId, receivedAt: T0 - DAY, state: 'failed', attemptClasses: ['timeout'], tokens: null });
  const afterWrite = reports.report({ from, to });
  assert.equal(afterWrite.summary.requests.total, first.summary.requests.total + 1);
  assert.equal(afterWrite.summary.requests.failed, first.summary.requests.failed + 1);

  // An external append (raw SQL, not through this store handle) also invalidates via the
  // table watermarks, keeping the cache truthful for cross-process writers.
  const external = reports.report({ from, to });
  assert.deepEqual(strip(external), strip(afterWrite));
  const turnId = uuid(); const requestId = uuid();
  store.createTurn({ id: turnId, conversationId, operation: 'new', state: 'completed', at: iso(T0 - DAY) });
  raw.prepare("INSERT INTO requests(id,turn_id,route_class,state,received_at,completed_at) VALUES (?,?,?,?,?,?)")
    .run(requestId, turnId, 'model', 'completed', iso(T0 - DAY), iso(T0 - DAY + 50));
  const afterExternal = reports.report({ from, to });
  assert.equal(afterExternal.summary.requests.total, afterWrite.summary.requests.total + 1);
});
