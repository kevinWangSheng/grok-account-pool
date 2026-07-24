import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { OperationalAnalyticsQuery, operationalTimeframes } from '../src/observability/operational-analytics.mjs';
import { assertContentFree, Phase2Store } from '../src/storage/store.mjs';

// DSH-U08 / DSH-DB-003 — M08-T03 Dashboard operational analytics.
// T0 is the frozen boundary fixed by DASHBOARD_TEST_PLAN §3.1.
const T0 = Date.parse('2026-07-20T00:00:00.000Z');
const ACCOUNT = '30000000-0000-4000-8000-0000000000a1';
const CLIENT = '30000000-0000-4000-8000-0000000000c1';

let sequence = 0;
function uuid() {
  sequence += 1;
  return `10000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;
}
function iso(ms) { return new Date(ms).toISOString(); }

async function fixture(t, { nowMs = T0 } = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m08-analytics-'));
  const store = await Phase2Store.open({ dataDir, now: () => new Date(nowMs) });
  const raw = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'));
  raw.exec('PRAGMA foreign_keys = ON;');
  const query = new OperationalAnalyticsQuery({ store, now: () => new Date(nowMs) });
  t.after(async () => { raw.close(); await store.close(); await fs.rm(dataDir, { recursive: true, force: true }); });
  return { store, raw, query, dataDir };
}

function addAccount(store, id = ACCOUNT) {
  store.createAccount({ id, upstreamIdentityHash: crypto.createHash('sha256').update(id).digest('hex'), at: iso(T0 - 40 * 86_400_000) });
  return id;
}

// Adds one logical request with its own turn on the given conversation. `state` is the
// terminal normalized request state; durationMs=null leaves a terminal row without a
// completion timestamp (missing duration); attempts carry per-ordinal failure classes.
function addRequest(store, raw, {
  conversationId, receivedAt, state = 'completed', durationMs = 100,
  attemptClasses = [null], tokens = null, accountId = ACCOUNT,
}) {
  const requestId = uuid(); const turnId = uuid();
  store.createTurn({ id: turnId, conversationId, operation: 'new', state: 'completed', at: iso(receivedAt) });
  store.createRequest({ id: requestId, turnId, routeClass: 'model', state: 'admitted', at: iso(receivedAt) });
  const completedAt = durationMs === null ? null : iso(receivedAt + durationMs);
  const attemptIds = attemptClasses.map((failureClass, index) => {
    const attemptId = uuid();
    store.createAttempt({ id: attemptId, requestId, accountId, ordinal: index + 1, at: iso(receivedAt) });
    if (failureClass !== null || index === attemptClasses.length - 1) {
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
    for (const [category, value] of Object.entries(tokens)) {
      store.recordUsageObservation({
        id: uuid(), sourceObservationId: `${requestId}-usage`, attemptId: attemptIds[0],
        category, tokenCount: value, source: 'protocol-sse', quality: 'authoritative', observedAt: completedAt ?? iso(receivedAt),
      });
    }
  }
  return requestId;
}

function addConversation(store, { updatedAt, bindingState = null, turnState = null, turnUpdatedAt = null }) {
  const conversationId = uuid();
  store.createConversation({ id: conversationId, clientId: CLIENT, at: iso(updatedAt) });
  if (bindingState) store.bindConversation({ conversationId, accountId: ACCOUNT, state: bindingState, at: iso(updatedAt) });
  if (turnState) store.createTurn({ id: uuid(), conversationId, operation: 'new', state: turnState, at: iso(turnUpdatedAt ?? updatedAt) });
  return conversationId;
}

// DSH-F01-ops-golden: the exact canonical dataset from DASHBOARD_TEST_PLAN §4.
function seedOpsGolden(store, raw) {
  const day = 86_400_000; const current = Date.parse('2026-07-19T00:00:00.000Z');
  // Sessions S1-S4; S1 also hosts every request turn (its qualifying signal stays the binding).
  const s1 = addConversation(store, { updatedAt: T0 - 5 * 60_000, bindingState: 'active' });
  addConversation(store, { updatedAt: T0 - 10 * 60_000, turnState: 'running' });
  addConversation(store, { updatedAt: T0 - 1 * 60_000, bindingState: 'released' });
  addConversation(store, { updatedAt: T0 - 31 * 60_000, bindingState: 'active' });
  const request = options => addRequest(store, raw, { conversationId: s1, ...options });
  request({ receivedAt: current + 0 * 3_600_000, durationMs: 100, tokens: { input: 100, output: 50, reasoning: 20, cached: 25, total: 150 } });
  request({ receivedAt: current + 6 * 3_600_000, durationMs: 200, attemptClasses: ['network', null], tokens: { input: 200, output: 100, reasoning: 40, cached: 50, total: 300 } });
  request({ receivedAt: current + 12 * 3_600_000, state: 'failed', durationMs: 300, attemptClasses: ['timeout'] });
  request({ receivedAt: current + 18 * 3_600_000, state: 'failed', durationMs: null, attemptClasses: ['timeout', 'timeout', 'authorization'] });
  request({ receivedAt: current + 23.5 * 3_600_000, durationMs: 500, tokens: { input: 300, output: 150, reasoning: 60, cached: 75, total: 450 } });
  const previous = current - day;
  const previousTokens = { input: 100, output: 50, reasoning: 20, cached: 25, total: 150 };
  request({ receivedAt: previous + 0 * 3_600_000, durationMs: 80, tokens: previousTokens });
  request({ receivedAt: previous + 6 * 3_600_000, durationMs: 120, tokens: previousTokens });
  request({ receivedAt: previous + 12 * 3_600_000, state: 'failed', durationMs: 160, attemptClasses: ['upstream-server'] });
  request({ receivedAt: previous + 18 * 3_600_000, durationMs: 240, tokens: previousTokens });
  return s1;
}

test('DSH-U08-001/002/003: F01 golden request, error, latency, token, bucket and session values', async t => {
  const { store, raw, query } = await fixture(t);
  addAccount(store);
  seedOpsGolden(store, raw);
  const summary = query.summary({ timeframe: '1d' });
  assert.equal(summary.snapshotAt, iso(T0));
  assert.deepEqual(summary.window, { from: '2026-07-19T00:00:00.000Z', to: '2026-07-20T00:00:00.000Z', bucketSeconds: 3600, bucketCount: 24 });

  assert.deepEqual(summary.requests, { total: 5, success: 3, failed: 2, cancelled: 0, attempts: 8, errorRate: 0.4, lastHour: 1 });
  assert.deepEqual(summary.topError, { class: 'authorization', count: 1 });
  assert.deepEqual(summary.latency, { count: 4, missingCount: 1, averageMs: 275, p50Ms: 200, p95Ms: 500 });
  assert.deepEqual(summary.tokens, { input: 600, output: 300, reasoning: 120, cached: 150, total: 900 });

  assert.equal(summary.buckets.length, 24);
  for (const [index, bucket] of summary.buckets.entries()) {
    assert.equal(bucket.requests, [0, 6, 12, 18, 23].includes(index) ? 1 : 0, `bucket ${index}`);
    if (index === 0 || index === 6 || index === 23) assert.equal(bucket.errorRate, 0);
    else if (index === 12 || index === 18) assert.equal(bucket.errorRate, 1);
    else assert.equal(bucket.errorRate, null);
  }
  assert.equal(summary.buckets[0].from, '2026-07-19T00:00:00.000Z');
  assert.equal(summary.buckets[23].to, '2026-07-20T00:00:00.000Z');
  assert.equal(summary.buckets[6].attempts, 2);
  assert.equal(summary.buckets[18].attempts, 3);

  // R2 batch-2 result update: per-bucket token detail with the same known-zero/null semantics.
  assert.deepEqual(summary.buckets[0].tokens, { input: 100, output: 50, reasoning: 20, cached: 25, total: 150 });
  assert.deepEqual(summary.buckets[6].tokens, { input: 200, output: 100, reasoning: 40, cached: 50, total: 300 });
  assert.deepEqual(summary.buckets[23].tokens, { input: 300, output: 150, reasoning: 60, cached: 75, total: 450 });
  assert.deepEqual(summary.buckets[1].tokens, { input: 0, output: 0, reasoning: 0, cached: 0, total: 0 });
  for (const category of ['input', 'output', 'reasoning', 'cached', 'total']) {
    assert.equal(summary.buckets.reduce((sum, bucket) => sum + (bucket.tokens[category] ?? 0), 0), summary.tokens[category], `bucket ${category} sum`);
  }

  assert.deepEqual(summary.sessions.total, 4);
  assert.equal(summary.sessions.active, 2);
  assert.equal(summary.sessions.ttlSeconds, 1800);
  assert.deepEqual(summary.sessions.definition.bindingStates, ['active', 'draining']);
  assert.deepEqual(summary.sessions.definition.turnStates, ['admitted', 'running']);

  assert.equal(summary.comparison.canCompare, true);
  assert.equal(summary.comparison.earliestRetainedAt, '2026-07-18T00:00:00.000Z');
  const previous = summary.comparison.previous;
  assert.deepEqual(previous.window, { from: '2026-07-18T00:00:00.000Z', to: '2026-07-19T00:00:00.000Z', bucketSeconds: 3600, bucketCount: 24 });
  assert.deepEqual(previous.requests, { total: 4, success: 3, failed: 1, cancelled: 0, attempts: 4, errorRate: 0.25, lastHour: 0 });
  assert.deepEqual(previous.latency, { count: 4, missingCount: 0, averageMs: 150, p50Ms: 120, p95Ms: 240 });
  assert.equal(previous.tokens.total, 450);
  assert.deepEqual(previous.topError, { class: 'upstream-server', count: 1 });
});

test('DSH-U08-004: 7d/30d aligned buckets, boundary sentinels, DST normalization and previous windows', async t => {
  const { store, raw, query } = await fixture(t);
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 40 * 86_400_000, bindingState: 'released' });
  const request = options => addRequest(store, raw, { conversationId, ...options });
  // One successful request at 12:00 UTC on each day 2026-06-20..2026-07-18.
  for (let day = Date.parse('2026-06-20T00:00:00.000Z'); day <= Date.parse('2026-07-18T00:00:00.000Z'); day += 86_400_000) {
    request({ receivedAt: day + 12 * 3_600_000 });
  }
  // Boundary sentinels: exactly at from (included), exactly at to (excluded), to-1ms (included),
  // and a non-UTC local DST timestamp normalized to canonical UTC (09:00 PDT = 16:00Z).
  request({ receivedAt: Date.parse('2026-07-19T00:00:00.000Z') });
  request({ receivedAt: Date.parse('2026-07-20T00:00:00.000Z') });
  request({ receivedAt: T0 - 1 });
  request({ receivedAt: Date.parse('2026-07-19T09:00:00.000-07:00') });

  const one = query.summary({ timeframe: '1d' });
  assert.equal(one.requests.total, 3);
  assert.equal(one.buckets[0].requests, 1);
  assert.equal(one.buckets[16].requests, 1);
  assert.equal(one.buckets[23].requests, 1);

  const seven = query.summary({ timeframe: '7d' });
  assert.equal(seven.window.from, '2026-07-13T00:00:00.000Z');
  assert.equal(seven.buckets.length, 28);
  assert.equal(seven.requests.total, 6 + 3);
  for (let day = 0; day < 6; day += 1) assert.equal(seven.buckets[day * 4 + 2].requests, 1, `7d bucket for day ${day}`);
  assert.equal(seven.buckets[24].requests, 1);
  assert.equal(seven.buckets[26].requests, 1);
  assert.equal(seven.buckets[27].requests, 1);
  assert.equal(seven.comparison.canCompare, true);
  // Previous 7d window is 2026-07-06 → 2026-07-13 and holds the 7 daily rows of 07-06..07-12.
  assert.equal(seven.comparison.previous.requests.total, 7);

  const thirty = query.summary({ timeframe: '30d' });
  assert.equal(thirty.window.from, '2026-06-20T00:00:00.000Z');
  assert.equal(thirty.buckets.length, 30);
  assert.equal(thirty.requests.total, 29 + 3);
  for (let day = 0; day < 29; day += 1) assert.equal(thirty.buckets[day].requests, 1, `30d bucket ${day}`);
  assert.equal(thirty.buckets[29].requests, 3);
  // Previous 30d window starts 2026-05-21; earliest retained row is 2026-06-20, so no comparison.
  assert.equal(thirty.comparison.canCompare, false);
  assert.equal(thirty.comparison.previous, null);
});

test('DSH-U08-004: leap-day 30d window keeps UTC day buckets', async t => {
  const leapT0 = Date.parse('2024-03-01T00:00:00.000Z');
  const { store, raw, query } = await fixture(t, { nowMs: leapT0 });
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: leapT0 - 40 * 86_400_000, bindingState: 'released' });
  addRequest(store, raw, { conversationId, receivedAt: Date.parse('2024-02-29T12:00:00.000Z') });
  const summary = query.summary({ timeframe: '30d' });
  assert.equal(summary.window.from, '2024-01-31T00:00:00.000Z');
  assert.equal(summary.buckets.length, 30);
  assert.equal(summary.buckets[29].from, '2024-02-29T00:00:00.000Z');
  assert.equal(summary.buckets[29].requests, 1);
  assert.equal(summary.requests.total, 1);
});

test('DSH-U08-005: nonterminal, cancellation, retry, migration attempts, late terminal and retention truncation', async t => {
  const { store, raw, query } = await fixture(t);
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  const current = Date.parse('2026-07-19T00:00:00.000Z');
  const request = options => addRequest(store, raw, { conversationId, ...options });
  request({ receivedAt: current + 1 * 3_600_000, durationMs: 100 }); // success
  request({ receivedAt: current + 2 * 3_600_000, state: 'admitted', attemptClasses: [null] }); // nonterminal
  request({ receivedAt: current + 3 * 3_600_000, state: 'running', attemptClasses: [null] }); // streaming incomplete
  request({ receivedAt: current + 4 * 3_600_000, state: 'cancelled', durationMs: 200 }); // cancelled, valid duration
  request({ receivedAt: current + 5 * 3_600_000, durationMs: 400, attemptClasses: ['network', null] }); // retried to success
  const skewed = request({ receivedAt: current + 5.5 * 3_600_000, durationMs: 100 });
  raw.prepare('UPDATE requests SET completed_at = ? WHERE id = ?').run(iso(current + 5.5 * 3_600_000 - 100), skewed); // negative clock-skew duration
  const secondAccount = '30000000-0000-4000-8000-0000000000a2';
  addAccount(store, secondAccount);
  const migrated = uuid(); const migratedTurn = uuid();
  store.createTurn({ id: migratedTurn, conversationId, operation: 'continue', state: 'completed', at: iso(current + 6 * 3_600_000) });
  store.createRequest({ id: migrated, turnId: migratedTurn, routeClass: 'model', at: iso(current + 6 * 3_600_000) });
  const attemptOne = uuid(); const attemptTwo = uuid();
  store.createAttempt({ id: attemptOne, requestId: migrated, accountId: ACCOUNT, ordinal: 1, at: iso(current + 6 * 3_600_000) });
  store.completeAttempt(attemptOne, { state: 'failed', failureClass: 'upstream-server', outputBoundary: 'partial-output', sideEffectState: 'none', at: iso(current + 6 * 3_600_000 + 100) });
  store.createAttempt({ id: attemptTwo, requestId: migrated, accountId: secondAccount, ordinal: 2, at: iso(current + 6 * 3_600_000 + 100) });
  store.completeAttempt(attemptTwo, { state: 'completed', outputBoundary: 'complete', sideEffectState: 'none', at: iso(current + 6 * 3_600_000 + 600) });
  store.transitionRequest(migrated, 'admitted', 'completed', iso(current + 6 * 3_600_000 + 600));
  // Late terminal: received inside the window, completed after `to`.
  request({ receivedAt: T0 - 3_600_000, durationMs: 3_600_000 + 50 });
  // Truncated history: earliest retained row is the current-window start, so the previous
  // window start is unreachable and comparison must be disabled.
  const summary = query.summary({ timeframe: '1d' });
  assert.equal(summary.requests.total, 8);
  assert.equal(summary.requests.success, 5);
  assert.equal(summary.requests.failed, 0);
  assert.equal(summary.requests.cancelled, 1);
  assert.equal(summary.requests.errorRate, 0);
  // Attempts never inflate requests: 1+1+1+1+2+1+2+1 = 10 attempts for 8 logical requests.
  assert.equal(summary.requests.attempts, 10);
  // The clock-skewed terminal is counted as missing latency rather than inventing a
  // negative duration; the other five terminal durations remain eligible.
  assert.equal(summary.latency.count, 5);
  assert.equal(summary.latency.missingCount, 1);
  assert.deepEqual(summary.comparison, { canCompare: false, earliestRetainedAt: iso(current + 3_600_000), previous: null });
});

test('DSH-U08-005: session state matrix — active, draining, migration-pending, released, turn, TTL expiry, restart', async t => {
  const { store, query } = await fixture(t);
  addAccount(store);
  addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'draining' });
  addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'migration-pending' });
  addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'released' });
  addConversation(store, { updatedAt: T0 - 60_000, turnState: 'admitted' });
  addConversation(store, { updatedAt: T0 - 60_000, turnState: 'running' });
  addConversation(store, { updatedAt: T0 - 60_000, turnState: 'completed' });
  addConversation(store, { updatedAt: T0 - 1800 * 1000, bindingState: 'active' }); // exactly at TTL edge: included
  addConversation(store, { updatedAt: T0 - 1800 * 1000 - 1000, bindingState: 'active' }); // expired
  addConversation(store, { updatedAt: T0, bindingState: 'active' }); // exactly at snapshotAt: excluded
  const first = query.summary({ timeframe: '1d' });
  assert.equal(first.sessions.total, 10);
  assert.equal(first.sessions.active, 5); // active, draining, admitted turn, running turn, TTL-edge
  // Restart: a reopened store over the same data must return the identical session result.
  await store.close();
  const reopened = await Phase2Store.open({ dataDir: store.dataDir, now: () => new Date(T0) });
  t.after(async () => { await reopened.close(); });
  const second = new OperationalAnalyticsQuery({ store: reopened, now: () => new Date(T0) }).summary({ timeframe: '1d' });
  assert.deepEqual(second.sessions, first.sessions);
});

test('DSH-U08-001: empty, one and two request datasets keep known-zero and null semantics', async t => {
  const { store, raw, query } = await fixture(t);
  const empty = query.summary({ timeframe: '1d' });
  assert.deepEqual(empty.requests, { total: 0, success: 0, failed: 0, cancelled: 0, attempts: 0, errorRate: null, lastHour: 0 });
  assert.equal(empty.topError, null);
  assert.equal(empty.latency, null);
  assert.deepEqual(empty.tokens, { input: 0, output: 0, reasoning: 0, cached: 0, total: 0 });
  assert.deepEqual(empty.sessions.total, 0);
  assert.equal(empty.sessions.active, 0);
  assert.equal(empty.buckets.length, 24);
  assert.ok(empty.buckets.every(bucket => bucket.requests === 0 && bucket.errorRate === null));
  assert.deepEqual(empty.comparison, { canCompare: false, earliestRetainedAt: null, previous: null });

  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  addRequest(store, raw, { conversationId, receivedAt: Date.parse('2026-07-19T05:00:00.000Z'), durationMs: 42 });
  const one = query.summary({ timeframe: '1d' });
  assert.equal(one.requests.total, 1);
  assert.equal(one.requests.errorRate, 0);
  assert.deepEqual(one.latency, { count: 1, missingCount: 0, averageMs: 42, p50Ms: 42, p95Ms: 42 });

  addRequest(store, raw, { conversationId, receivedAt: Date.parse('2026-07-19T05:30:00.000Z'), state: 'failed', durationMs: 58, attemptClasses: ['timeout'] });
  const two = query.summary({ timeframe: '1d' });
  assert.equal(two.requests.total, 2);
  assert.equal(two.requests.errorRate, 0.5);
  assert.deepEqual(two.latency, { count: 2, missingCount: 0, averageMs: 50, p50Ms: 42, p95Ms: 58 });
  assert.deepEqual(two.topError, { class: 'timeout', count: 1 });
});

test('DSH-U08-002: nearest-rank percentiles on 1/2/3/5/many values and tied top errors', async t => {
  const { store, raw, query } = await fixture(t);
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  const current = Date.parse('2026-07-19T00:00:00.000Z');
  const durations = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200];
  durations.forEach((durationMs, index) => addRequest(store, raw, { conversationId, receivedAt: current + index * 60_000, durationMs }));
  // Tied failure classes 2:2:1 — the lexical minimum of the leading classes wins.
  for (const failureClass of ['timeout', 'timeout', 'authorization', 'authorization', 'network']) {
    addRequest(store, raw, { conversationId, receivedAt: current + 12 * 3_600_000, state: 'failed', durationMs: 25, attemptClasses: [failureClass] });
  }
  const summary = query.summary({ timeframe: '1d' });
  assert.equal(summary.latency.count, 25);
  assert.equal(summary.latency.averageMs, (durations.reduce((a, b) => a + b, 0) + 5 * 25) / 25);
  // Nearest rank over the merged sorted set: 25 values, p50 -> rank 13, p95 -> rank 24.
  const merged = [...durations, 25, 25, 25, 25, 25].sort((a, b) => a - b);
  assert.equal(summary.latency.p50Ms, merged[Math.ceil(0.5 * 25) - 1]);
  assert.equal(summary.latency.p95Ms, merged[Math.ceil(0.95 * 25) - 1]);
  assert.deepEqual(summary.topError, { class: 'authorization', count: 2 });

  // All-failure and no-terminal edge rates.
  const failing = await fixture(t, { nowMs: T0 });
  addAccount(failing.store);
  const failingConversation = addConversation(failing.store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  addRequest(failing.store, failing.raw, { conversationId: failingConversation, receivedAt: current, state: 'failed', durationMs: 10, attemptClasses: ['network'] });
  addRequest(failing.store, failing.raw, { conversationId: failingConversation, receivedAt: current, state: 'admitted', attemptClasses: [null] });
  const allFailed = failing.query.summary({ timeframe: '1d' });
  assert.equal(allFailed.requests.errorRate, 1);
  assert.equal(allFailed.requests.total, 2);

  // Explicit odd 3/5 vectors complete the 1/2/even/odd/many nearest-rank matrix.
  for (const durations of [[10, 20, 30], [10, 20, 30, 40, 50]]) {
    const vector = await fixture(t);
    addAccount(vector.store);
    const vectorConversation = addConversation(vector.store, { updatedAt: T0 - 60_000, bindingState: 'active' });
    durations.forEach((durationMs, index) => addRequest(vector.store, vector.raw, { conversationId: vectorConversation, receivedAt: current + index * 60_000, durationMs }));
    const result = vector.query.summary({ timeframe: '1d' });
    assert.equal(result.latency.p50Ms, durations[Math.ceil(durations.length * 0.5) - 1]);
    assert.equal(result.latency.p95Ms, durations[Math.ceil(durations.length * 0.95) - 1]);
  }
});

test('DSH-U08-005: no-terminal and all-missing terminal latency preserve null/unknown semantics', async t => {
  const { store, raw, query } = await fixture(t);
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  const current = Date.parse('2026-07-19T00:00:00.000Z');
  addRequest(store, raw, { conversationId, receivedAt: current, state: 'running', attemptClasses: [null] });
  const nonterminal = query.summary({ timeframe: '1d' });
  assert.equal(nonterminal.requests.errorRate, null);
  assert.equal(nonterminal.latency, null);

  addRequest(store, raw, { conversationId, receivedAt: current + 60_000, state: 'failed', durationMs: null, attemptClasses: ['timeout'] });
  const missing = query.summary({ timeframe: '1d' });
  assert.equal(missing.requests.errorRate, 1);
  assert.deepEqual(missing.latency, { count: 0, missingCount: 1, averageMs: null, p50Ms: null, p95Ms: null });
});

test('materialized token facts follow active correction leaves including known-to-unknown chains', async t => {
  const { store, raw, query } = await fixture(t);
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  const requestId = addRequest(store, raw, {
    conversationId, receivedAt: Date.parse('2026-07-19T01:00:00.000Z'),
    tokens: { input: 10 },
  });
  const attemptId = store.listAttemptsForRequest(requestId)[0].id;
  const original = store.rawForVerification("SELECT id FROM usage_observations WHERE request_id=? AND category='input'", requestId)[0].id;
  const unknown = uuid();
  store.recordUsageObservation({ id: unknown, sourceObservationId: `${requestId}-input-unknown`, attemptId, category: 'input', tokenCount: null, source: 'correction-test', quality: 'unknown', correctionOfId: original, observedAt: '2026-07-19T01:01:00.000Z' });
  const unknownSummary = query.summary({ timeframe: '1d' });
  assert.equal(unknownSummary.tokens.input, null);
  assert.equal(unknownSummary.buckets.find(bucket => bucket.requests > 0).tokens.input, null);
  store.recordUsageObservation({ id: uuid(), sourceObservationId: `${requestId}-input-final`, attemptId, category: 'input', tokenCount: 5, source: 'correction-test', quality: 'derived', correctionOfId: unknown, observedAt: '2026-07-19T01:02:00.000Z' });
  assert.equal(query.summary({ timeframe: '1d' }).tokens.input, 5);
  assert.deepEqual(store.rawForVerification('SELECT input_total,input_known,input_rows FROM request_operational_facts WHERE request_id=?', requestId), [{ input_total: 5, input_known: 1, input_rows: 1 }]);
});

test('top-error storage query returns one bounded lexical winner for high error cardinality', async t => {
  const { store, raw } = await fixture(t);
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  const current = Date.parse('2026-07-19T00:00:00.000Z');
  for (let index = 99; index >= 0; index -= 1) {
    addRequest(store, raw, { conversationId, receivedAt: current + index * 1000, state: 'failed', durationMs: 10, attemptClasses: [`failure-${String(index).padStart(3, '0')}`] });
  }
  assert.deepEqual(store.operationalErrorClasses({ from: iso(current), to: iso(T0) }), [{ failureClass: 'failure-000', count: 1 }]);
});

test('DSH-U08-006: concurrent ingestion during query returns one internally consistent snapshot', async t => {
  const { store, raw, query } = await fixture(t);
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  addRequest(store, raw, { conversationId, receivedAt: Date.parse('2026-07-19T01:00:00.000Z') });
  const turnId = uuid(); const requestId = uuid();
  store.createTurn({ id: turnId, conversationId, operation: 'new', state: 'completed', at: iso(Date.parse('2026-07-19T02:00:00.000Z')) });
  // A concurrent writer holds an uncommitted insert while the summary runs: the snapshot
  // must not observe it, and every section must agree with one snapshot boundary.
  raw.exec('BEGIN IMMEDIATE');
  raw.prepare("INSERT INTO requests(id, turn_id, route_class, state, received_at) VALUES (?, ?, 'model', 'completed', ?)")
    .run(requestId, turnId, '2026-07-19T02:00:00.000Z');
  const during = query.summary({ timeframe: '1d' });
  assert.equal(during.requests.total, 1);
  assert.equal(during.snapshotAt, iso(T0));
  raw.exec('COMMIT');
  const after = query.summary({ timeframe: '1d' });
  assert.equal(after.requests.total, 2);
  // Sections of one result never mix snapshots: total equals the bucket sum and the
  // independent SQL count at the same boundary.
  assert.equal(after.requests.total, after.buckets.reduce((sum, bucket) => sum + bucket.requests, 0));
  assert.equal(after.requests.total, store.operationalRequestCount({ from: after.window.from, to: after.window.to }));
});

test('DSH-DB-003: independent SQL reconciliation of every F01 value, before and after restart', async t => {
  const { store, raw, query, dataDir } = await fixture(t);
  addAccount(store);
  seedOpsGolden(store, raw);
  const reconcile = (activeQuery, activeStore) => {
    const summary = activeQuery.summary({ timeframe: '1d' });
    const { from, to } = summary.window;
    const count = (sql, ...params) => activeStore.rawForVerification(sql, ...params)[0];
    assert.equal(summary.requests.total, count('SELECT count(*) AS c FROM requests WHERE received_at>=? AND received_at<?', from, to).c);
    assert.equal(summary.requests.success, count("SELECT count(*) AS c FROM requests WHERE state='completed' AND received_at>=? AND received_at<?", from, to).c);
    assert.equal(summary.requests.failed, count("SELECT count(*) AS c FROM requests WHERE state='failed' AND received_at>=? AND received_at<?", from, to).c);
    assert.equal(summary.requests.attempts, count('SELECT count(*) AS c FROM attempts a JOIN requests r ON r.id=a.request_id WHERE r.received_at>=? AND r.received_at<?', from, to).c);
    assert.equal(summary.tokens.total, count(`SELECT coalesce(sum(u.token_count),0) AS c FROM usage_observations u JOIN requests r ON r.id=u.request_id
      WHERE u.category='total' AND r.received_at>=? AND r.received_at<? AND NOT EXISTS (SELECT 1 FROM usage_observations x WHERE x.correction_of_id=u.id)`, from, to).c);
    assert.equal(summary.sessions.total, count('SELECT count(*) AS c FROM conversations').c);
    return summary;
  };
  const before = reconcile(query, store);
  await store.close();
  const reopened = await Phase2Store.open({ dataDir, now: () => new Date(T0) });
  t.after(async () => { await reopened.close(); });
  const after = reconcile(new OperationalAnalyticsQuery({ store: reopened, now: () => new Date(T0) }), reopened);
  assert.deepEqual(after, before);
});

test('privacy: aggregates contain no content, credential, or account-identifying material', async t => {
  const { store, raw, query } = await fixture(t);
  addAccount(store);
  seedOpsGolden(store, raw);
  for (const timeframe of Object.keys(operationalTimeframes)) {
    const summary = query.summary({ timeframe });
    assertContentFree(JSON.parse(JSON.stringify(summary)));
    const serialized = JSON.stringify(summary);
    assert.equal(serialized.includes(ACCOUNT), false);
    assert.equal(/prompt|responseBody|credential|Bearer|email/i.test(serialized), false);
  }
});

test('invalid timeframe is rejected with a typed error', async t => {
  const { query } = await fixture(t);
  assert.throws(() => query.summary({ timeframe: '12h' }), error => error.code === 'operational-analytics-timeframe-invalid');
  assert.equal(query.summary().timeframe, '1d');
});

test('aggregate cache: snapshot-identical hits, mutation and append invalidation', async t => {
  const { store, raw, query } = await fixture(t);
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  const first = query.summary({ timeframe: '1d' });
  assert.equal(first.requests.total, 0);
  // Hit: same window, unchanged store — result is identical except for the snapshot time.
  const second = query.summary({ timeframe: '1d' });
  assert.deepEqual({ ...second, snapshotAt: first.snapshotAt }, first);
  // A state transition through the store (UPDATE, no new row) must invalidate.
  const requestId = addRequest(store, raw, { conversationId, receivedAt: Date.parse('2026-07-19T03:00:00.000Z'), state: 'admitted', attemptClasses: [null] });
  const afterInsert = query.summary({ timeframe: '1d' });
  assert.equal(afterInsert.requests.total, 1);
  assert.equal(afterInsert.requests.success, 0);
  store.transitionRequest(requestId, 'admitted', 'completed', '2026-07-19T03:00:00.100Z');
  const afterTransition = query.summary({ timeframe: '1d' });
  assert.equal(afterTransition.requests.success, 1);
  assert.equal(afterTransition.latency.count, 1);
  // An append from another connection (WAL reader/writer) must also invalidate via watermarks.
  const externalTurn = uuid(); const externalRequest = uuid();
  raw.prepare("INSERT INTO turns(id, conversation_id, operation, state, context_quality, created_at, updated_at) VALUES (?, ?, 'new', 'completed', 'unknown', ?, ?)")
    .run(externalTurn, conversationId, '2026-07-19T04:00:00.000Z', '2026-07-19T04:00:00.000Z');
  raw.prepare("INSERT INTO requests(id, turn_id, route_class, state, received_at, completed_at) VALUES (?, ?, 'model', 'completed', ?, ?)")
    .run(externalRequest, externalTurn, '2026-07-19T04:00:00.000Z', '2026-07-19T04:00:00.050Z');
  const afterExternal = query.summary({ timeframe: '1d' });
  assert.equal(afterExternal.requests.total, 2);
  assert.equal(afterExternal.latency.count, 2);
});

test('aggregate cache recomputes active sessions when the TTL crosses without a write', async t => {
  const { store } = await fixture(t);
  addAccount(store);
  addConversation(store, { updatedAt: T0 - 1795 * 1000, bindingState: 'active' });
  let nowMs = T0;
  const query = new OperationalAnalyticsQuery({ store, now: () => new Date(nowMs) });
  const before = query.summary({ timeframe: '1d' });
  assert.equal(before.sessions.active, 1);

  // Ten seconds is inside the aggregate cache TTL and the aligned request window is
  // unchanged, but the session has crossed the fixed 1,800-second activity boundary.
  nowMs += 10_000;
  const after = query.summary({ timeframe: '1d' });
  assert.equal(after.sessions.active, 0);
  assert.equal(after.snapshotAt, iso(nowMs));
  assert.deepEqual(after.requests, before.requests);
});

test('100-request dataset reconciles totals and buckets with independent counts', async t => {
  const { store, raw, query } = await fixture(t);
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  const current = Date.parse('2026-07-19T00:00:00.000Z');
  for (let index = 0; index < 100; index += 1) {
    addRequest(store, raw, {
      conversationId, receivedAt: current + index * 14 * 60_000, // every 14 minutes across the day
      state: index % 10 === 9 ? 'failed' : 'completed', durationMs: 50 + index,
      attemptClasses: index % 10 === 9 ? ['network'] : [null],
      tokens: index % 10 === 9 ? null : { input: 10, output: 5, reasoning: 2, cached: 2, total: 15 },
    });
  }
  const summary = query.summary({ timeframe: '1d' });
  assert.equal(summary.requests.total, 100);
  assert.equal(summary.requests.failed, 10);
  assert.equal(summary.requests.success, 90);
  assert.equal(summary.requests.errorRate, 0.1);
  assert.equal(summary.tokens.input, 900);
  assert.equal(summary.buckets.reduce((sum, bucket) => sum + bucket.requests, 0), 100);
  assert.equal(summary.latency.count, 100);
  const durations = Array.from({ length: 100 }, (_, index) => 50 + index);
  assert.equal(summary.latency.averageMs, durations.reduce((a, b) => a + b, 0) / 100);
  assert.equal(summary.latency.p50Ms, durations[Math.ceil(0.5 * 100) - 1]);
  assert.equal(summary.latency.p95Ms, durations[Math.ceil(0.95 * 100) - 1]);
  assert.deepEqual(summary.topError, { class: 'network', count: 10 });
});

test('intentional missing-index negative control: fact rollup uses its covering index and detects NOT INDEXED', async t => {
  const { store, raw } = await fixture(t);
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  const current = Date.parse('2026-06-20T00:00:00.000Z');
  for (let index = 0; index < 3000; index += 1) {
    const receivedAt = current + index * 800_000; // spread over the 30 retained days
    addRequest(store, raw, { conversationId, receivedAt, durationMs: 10 });
  }
  const from = '2026-07-19T00:00:00.000Z'; const to = '2026-07-20T00:00:00.000Z';
  const productionSql = 'SELECT substr(received_at,1,13) AS bucketKey,count(*) AS total,sum(attempt_count),sum(input_total) FROM request_operational_facts WHERE received_at >= ? AND received_at < ? GROUP BY bucketKey';
  const missingSql = productionSql.replace('FROM request_operational_facts WHERE', 'FROM request_operational_facts NOT INDEXED WHERE');
  const productionPlan = raw.prepare(`EXPLAIN QUERY PLAN ${productionSql}`).all(from, to).map(row => row.detail);
  const missingPlan = raw.prepare(`EXPLAIN QUERY PLAN ${missingSql}`).all(from, to).map(row => row.detail);
  assert.ok(productionPlan.some(detail => detail.includes('request_operational_rollup_idx')), `production plan must use the covering rollup index: ${productionPlan}`);
  assert.ok(missingPlan.some(detail => detail.includes('SCAN request_operational_facts')), `control plan must be a full scan: ${missingPlan}`);
  const timed = sql => {
    for (let warmup = 0; warmup < 3; warmup += 1) raw.prepare(sql).all(from, to);
    const samples = [];
    for (let run = 0; run < 10; run += 1) { const started = performance.now(); raw.prepare(sql).all(from, to); samples.push(performance.now() - started); }
    return samples.sort((a, b) => a - b)[Math.ceil(samples.length * 0.5) - 1];
  };
  const productionMs = timed(productionSql); const missingMs = timed(missingSql);
  t.diagnostic(`negative control: indexed ${productionMs.toFixed(3)} ms vs NOT INDEXED ${missingMs.toFixed(3)} ms`);
  assert.ok(missingMs > productionMs, 'control must detect the missing index as slower');
});

test('DSH-PERF-001 smoke: forced aggregate misses stay below the 250 ms bound at moderate scale', async t => {
  const { store, raw, query } = await fixture(t);
  addAccount(store);
  const conversationId = addConversation(store, { updatedAt: T0 - 60_000, bindingState: 'active' });
  const current = Date.parse('2026-06-20T00:00:00.000Z');
  const invalidationRequests = [];
  for (let index = 0; index < 10_000; index += 1) {
    const requestId = addRequest(store, raw, {
      conversationId, receivedAt: current + index * 250_000,
      state: index < 10 ? 'admitted' : index % 5 === 4 ? 'failed' : 'completed', durationMs: 20 + (index % 500),
      attemptClasses: index % 5 === 4 ? ['timeout', null] : [null],
      tokens: index % 5 === 4 ? null : { input: 10, output: 5, total: 15 },
    });
    if (index < 10) invalidationRequests.push(requestId);
  }
  for (const timeframe of ['1d', '7d', '30d']) query.summary({ timeframe });
  const samples = [];
  for (let run = 0; run < 10; run += 1) {
    store.transitionRequest(invalidationRequests[run], 'admitted', 'running', iso(T0 - run - 1));
    const started = performance.now();
    query.summary({ timeframe: '30d' });
    samples.push(performance.now() - started);
  }
  const p95 = samples.sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1];
  t.diagnostic(`30d forced-miss p95 at 10k requests: ${p95.toFixed(3)} ms (bound 250 ms; F06 100k measurement in scripts/m08-t03-measure.mjs)`);
  assert.ok(p95 <= 250);
});
