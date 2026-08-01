import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { loadManagementContract, validateSchema } from '../src/management/contract.mjs';
import { createT03ManagementHandlers } from '../src/management/domains/t03.mjs';
import { AccountPseudonymizer } from '../src/observability/events.mjs';
import { OperationalAnalyticsQuery } from '../src/observability/operational-analytics.mjs';
import { HistoricalReportQuery } from '../src/observability/report-analytics.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

// M10-T07 — the historical report over the management transport. The contract schema is the
// gate: the real transport validates every response against it and fails closed on drift, so
// these cases assert the generated schema accepts the actual M08-T04 body for preset, custom,
// truncated and empty ranges, and that every typed range error keeps its own code.
const T0 = Date.parse('2026-07-20T00:00:00.000Z');
const ACCOUNT = '30000000-0000-4000-8000-0000000000a1';
const ACCOUNT_TWO = '30000000-0000-4000-8000-0000000000a2';
const CLIENT = '30000000-0000-4000-8000-0000000000c1';
const PSEUDONYM_KEY = 'm10-t07-report-pseudonym-key';
const DAY = 86_400_000;

const contract = loadManagementContract();
const reportSchema = { $ref: '#/components/schemas/HistoricalReport' };

let sequence = 0;
function uuid() {
  sequence += 1;
  return `50000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;
}
function iso(ms) { return new Date(ms).toISOString(); }

// The transport hands handlers a parsed URL; query is read straight off searchParams.
function context(query = '') {
  return { url: new URL(`http://local/api/management/v1/usage/report${query}`), pathParameters: {} };
}

async function fixture(t, { reports = true } = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-t07-'));
  const store = await Phase2Store.open({ dataDir, now: () => new Date(T0) });
  const raw = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'));
  raw.exec('PRAGMA foreign_keys = ON;');
  const pseudonymizer = new AccountPseudonymizer(PSEUDONYM_KEY);
  const analytics = new OperationalAnalyticsQuery({ store, now: () => new Date(T0) });
  const service = new HistoricalReportQuery({ store, analytics, pseudonymizer, now: () => new Date(T0) });
  const stub = () => ({ page: () => ({}), detail: () => ({}), analytics: () => ({}), quotaHistory: () => ({}), exportJsonl: () => ({}) });
  const handlers = createT03ManagementHandlers({
    requests: stub(), sessions: stub(), migrations: stub(), accounting: stub(),
    reports: reports ? service : null,
  });
  t.after(async () => { raw.close(); await store.close(); await fs.rm(dataDir, { recursive: true, force: true }); });
  return { store, raw, handlers, service, pseudonymizer };
}

function addAccount(store, id, at = T0 - 400 * DAY) {
  store.createAccount({ id, upstreamIdentityHash: crypto.createHash('sha256').update(id).digest('hex'), at: iso(at) });
  return id;
}

function addConversation(store, updatedAt) {
  const conversationId = uuid();
  store.createConversation({ id: conversationId, clientId: CLIENT, at: iso(updatedAt) });
  store.bindConversation({ conversationId, accountId: ACCOUNT, state: 'active', at: iso(updatedAt) });
  return conversationId;
}

function addRequest(store, raw, { conversationId, receivedAt, state = 'completed', durationMs = 100, attemptAccounts = [ACCOUNT], attemptClasses = null, tokens = null, routeClass = 'model' }) {
  const requestId = uuid(); const turnId = uuid();
  store.createTurn({ id: turnId, conversationId, operation: 'new', state: 'completed', at: iso(receivedAt) });
  store.createRequest({ id: requestId, turnId, routeClass, state: 'admitted', at: iso(receivedAt) });
  const completedAt = durationMs === null ? null : iso(receivedAt + durationMs);
  const classes = attemptClasses ?? attemptAccounts.map(() => null);
  const attemptIds = attemptAccounts.map((accountId, index) => {
    const attemptId = uuid(); const failureClass = classes[index] ?? null;
    store.createAttempt({ id: attemptId, requestId, accountId, ordinal: index + 1, at: iso(receivedAt) });
    if (failureClass !== null || index === attemptAccounts.length - 1) {
      store.completeAttempt(attemptId, { state: failureClass !== null ? 'failed' : 'completed', failureClass, outputBoundary: 'complete', sideEffectState: 'none', at: completedAt ?? iso(receivedAt) });
    }
    return attemptId;
  });
  if (durationMs === null) raw.prepare('UPDATE requests SET state = ? WHERE id = ?').run(state, requestId);
  else store.transitionRequest(requestId, 'admitted', state, completedAt);
  if (tokens) {
    for (const [category, entry] of Object.entries(tokens)) {
      const { value, model = null } = typeof entry === 'object' && entry !== null ? entry : { value: entry, model: null };
      store.recordUsageObservation({ id: uuid(), sourceObservationId: `${requestId}-${category}`, attemptId: attemptIds[0], modelId: model, category, tokenCount: value, source: 'protocol-sse', quality: 'authoritative', observedAt: completedAt ?? iso(receivedAt) });
    }
  }
  return requestId;
}

function seed(store, raw) {
  addAccount(store, ACCOUNT); addAccount(store, ACCOUNT_TWO);
  const conversationId = addConversation(store, T0 - 5 * 60_000);
  const request = options => addRequest(store, raw, { conversationId, ...options });
  const base = Date.parse('2026-07-19T00:00:00.000Z');
  request({ receivedAt: base, durationMs: 100, tokens: { input: { value: 100, model: 'grok-4' }, output: { value: 50, model: 'grok-4' }, total: { value: 150, model: 'grok-4' } } });
  request({ receivedAt: base + 6 * 3_600_000, durationMs: 200, attemptAccounts: [ACCOUNT, ACCOUNT_TWO], attemptClasses: ['network', null], tokens: { input: { value: 200, model: 'grok-3' }, output: { value: 100, model: 'grok-3' }, total: { value: 300, model: 'grok-3' } } });
  request({ receivedAt: base + 12 * 3_600_000, state: 'failed', durationMs: 300, attemptClasses: ['timeout'] });
  request({ receivedAt: base + 18 * 3_600_000, durationMs: 400, routeClass: 'model-auxiliary' });
  for (let day = base - 20 * DAY; day < base - DAY; day += DAY) request({ receivedAt: day + 12 * 3_600_000, durationMs: 60 });
  return conversationId;
}

test('RPT-API: preset reports validate against the generated contract schema and carry the report contract version', async t => {
  const fx = await fixture(t);
  seed(fx.store, fx.raw);

  for (const [preset, mode] of [['1d', 'hour'], ['7d', 'six-hour'], ['30d', 'day']]) {
    const { status, body } = await fx.handlers.getHistoricalReport(context(`?preset=${preset}`));
    assert.equal(status, 200);
    assert.deepEqual(validateSchema(contract, reportSchema, JSON.parse(JSON.stringify(body))), [], `${preset} schema`);
    assert.equal(body.contractVersion, 'grok-pool-historical-report/v1');
    assert.equal(body.preset, preset);
    assert.equal(body.bucket.mode, mode);
    assert.equal(body.timezone, 'UTC');
    assert.equal(body.series.length, body.bucket.count);
    // Cost has no accepted provider source and must never be inferred from tokens.
    assert.equal(body.cost, null);
    assert.match(body.sourceQuality.cost, /^unavailable:/);
  }
});

test('RPT-API: a custom range honours from/to and the explicit bucket, and distributions stay attributed', async t => {
  const fx = await fixture(t);
  seed(fx.store, fx.raw);
  const from = '2026-07-19T00:00:00.000Z'; const to = '2026-07-20T00:00:00.000Z';

  const { status, body } = await fx.handlers.getHistoricalReport(context(`?from=${from}&to=${to}&bucket=hour`));
  assert.equal(status, 200);
  assert.deepEqual(validateSchema(contract, reportSchema, JSON.parse(JSON.stringify(body))), []);
  assert.equal(body.preset, null);
  assert.deepEqual(body.range, { from, to });
  assert.equal(body.bucket.mode, 'hour');
  assert.equal(body.bucket.seconds, 3_600);
  assert.equal(body.series.length, 24);
  assert.equal(body.summary.requests.total, 4);
  // Two accounts served the four in-range requests; the retried request counts once per server.
  assert.equal(body.summary.accountsActive.count, 2);
  assert.deepEqual(body.distributions.byModel.rows.map(row => row.model).sort(), ['grok-3', 'grok-4']);
  assert.deepEqual(body.distributions.byRouteClass.rows.map(row => row.routeClass).sort(), ['model', 'model-auxiliary']);
  // Account rows are pseudonymised handles, never raw account ids.
  for (const row of body.distributions.byAccount.rows) assert.ok(!row.account.includes(ACCOUNT), 'account handle is pseudonymised');
});

test('RPT-API: an empty range and a range predating retention both validate, with coverage flagged', async t => {
  const fx = await fixture(t);
  seed(fx.store, fx.raw);

  const empty = await fx.handlers.getHistoricalReport(context('?from=2026-07-19T00:00:00.000Z&to=2026-07-19T00:30:00.000Z&bucket=hour'));
  assert.deepEqual(validateSchema(contract, reportSchema, JSON.parse(JSON.stringify(empty.body))), []);
  assert.equal(empty.body.series.every(bucket => bucket.partial === true), true, 'a sub-bucket range is entirely partial');

  const early = await fx.handlers.getHistoricalReport(context('?from=2020-01-01T00:00:00.000Z&to=2020-06-01T00:00:00.000Z'));
  assert.deepEqual(validateSchema(contract, reportSchema, JSON.parse(JSON.stringify(early.body))), []);
  assert.equal(early.body.summary.requests.total, 0);
  // Retention starts after this range, so no part of it is covered: truncated is flagged and
  // coveredFrom clamps to the first retained instant rather than claiming the requested start.
  assert.equal(early.body.coverage.truncated, true);
  assert.equal(early.body.coverage.coveredFrom, early.body.coverage.earliestRetainedAt);
  assert.equal(early.body.distributions.byAccount.rows.length, 0);
});

test('RPT-API: every typed range rejection keeps its own code and a 400 status', async t => {
  const fx = await fixture(t);
  seed(fx.store, fx.raw);

  const cases = [
    ['?preset=90d', 'report-preset-invalid'],
    ['?preset=7d&from=2026-07-01T00:00:00.000Z', 'report-input-conflict'],
    ['?from=2026-07-01T00:00:00.000Z', 'report-range-invalid'],
    ['?from=2026-07-02T00:00:00.000Z&to=2026-07-01T00:00:00.000Z', 'report-range-invalid'],
    ['?from=not-a-date&to=2026-07-01T00:00:00.000Z', 'report-range-invalid'],
    ['?from=2020-01-01T00:00:00.000Z&to=2026-07-01T00:00:00.000Z', 'report-range-too-wide'],
    ['?from=2026-01-01T00:00:00.000Z&to=2026-06-01T00:00:00.000Z&bucket=hour', 'report-bucket-invalid'],
    ['?from=2026-07-01T00:00:00.000Z&to=2026-07-02T00:00:00.000Z&bucket=minute', 'report-bucket-invalid'],
  ];
  for (const [query, code] of cases) {
    await assert.rejects(() => fx.handlers.getHistoricalReport(context(query)), error => {
      assert.equal(error.code, code, query);
      assert.equal(error.status, 400, query);
      return true;
    }, query);
  }
});

test('RPT-API: the endpoint reports itself unavailable rather than failing open when the report service is absent', async t => {
  const fx = await fixture(t, { reports: false });
  await assert.rejects(() => fx.handlers.getHistoricalReport(context('?preset=7d')), error => {
    assert.equal(error.code, 'endpoint-not-executable');
    assert.equal(error.status, 503);
    return true;
  });
});
