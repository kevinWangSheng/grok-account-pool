import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createOperationalEvent, EventIngestor } from '../src/observability/events.mjs';
import { LiveEventHub, ObservabilityQueryService, observabilityLimits } from '../src/observability/query.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const base = Date.parse('2026-07-17T16:00:00.000Z');
const ids = {
  account: '30000000-0000-4000-8000-000000000001', client: '30000000-0000-4000-8000-000000000002',
  conversation: '30000000-0000-4000-8000-000000000003', turn: '30000000-0000-4000-8000-000000000004',
  request: '30000000-0000-4000-8000-000000000005', attempt: '30000000-0000-4000-8000-000000000006',
};
const cursorKey = 'm08-query-cursor-key-32-bytes';

async function fixture(t, { nowMs = base, limits } = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m08-query-'));
  const store = await Phase2Store.open({ dataDir, now: () => new Date(nowMs) });
  store.createAccount({ id: ids.account, upstreamIdentityHash: 'f'.repeat(64), at: new Date(nowMs).toISOString() });
  store.createConversation({ id: ids.conversation, clientId: ids.client, at: new Date(nowMs).toISOString() });
  store.createTurn({ id: ids.turn, conversationId: ids.conversation, operation: 'new', at: new Date(nowMs).toISOString() });
  store.createRequest({ id: ids.request, turnId: ids.turn, routeClass: 'model', at: new Date(nowMs).toISOString() });
  store.createAttempt({ id: ids.attempt, requestId: ids.request, accountId: ids.account, ordinal: 1, at: new Date(nowMs).toISOString() });
  const clock = { value: nowMs };
  const service = new ObservabilityQueryService({ store, cursorKey, now: () => new Date(clock.value), limits });
  t.after(async () => { await store.close(); await fs.rm(dataDir, { recursive: true, force: true }); });
  return { dataDir, store, service, clock };
}

function event(index, { eventType = 'runtime.request.completed', observedAt = new Date(base + index * 1000).toISOString(), data, causalEventId = null } = {}) {
  const defaults = eventType === 'runtime.request.completed'
    ? { outcome: index % 2 ? 'failed' : 'completed', status: index % 2 ? 503 : 200, durationMs: index }
    : eventType === 'accounting.usage.observed'
      ? { sourceObservationId: `usage-${index}`, category: 'input', value: index, unit: 'tokens', source: 'response-body', quality: 'authoritative', freshness: 'fresh', modelId: 'grok-test' }
      : { action: 'account.drain', actorType: 'operator', targetType: 'account', reasonCode: 'test', previousVersion: 1, newVersion: 2 };
  return createOperationalEvent({
    eventType, sourceObservationId: `query-source-${eventType}-${index}`, sequence: index,
    observedAt, producer: eventType.startsWith('accounting.') ? 'M07' : eventType === 'audit.mutation' ? 'M03' : 'M01',
    requestId: ids.request, attemptId: ids.attempt, turnId: ids.turn, conversationId: ids.conversation,
    causalEventId, accountPseudonym: 'acct-fedcba9876543210', data: data ?? defaults,
  });
}

function seed(store, count, options) {
  const ingestor = new EventIngestor(store);
  store.transaction(() => {
    for (let index = 0; index < count; index += 1) ingestor.ingest(event(index, options));
  });
}

test('snapshot cursor is stable across identical timestamps and concurrent inserts', async t => {
  const { store, service } = await fixture(t);
  const same = new Date(base - 1000).toISOString();
  seed(store, 5, { observedAt: same });
  const first = service.page({ limit: 2 });
  assert.equal(first.events.length, 2);
  new EventIngestor(store).ingest(event(99, { observedAt: same }));
  const collected = [...first.events];
  let cursor = first.nextCursor;
  while (cursor) {
    const page = service.page({ limit: 2, cursor });
    collected.push(...page.events);
    cursor = page.nextCursor;
  }
  assert.equal(collected.length, 5);
  assert.equal(collected.some(item => item.sequence === 99), false);
  assert.deepEqual(collected.map(item => item.eventId), [...collected.map(item => item.eventId)].sort());
});

test('cursor rejects tamper expiry filter mismatch and missing snapshot', async t => {
  const { store, service, clock } = await fixture(t);
  seed(store, 3);
  const first = service.page({ filters: { status: 200 }, limit: 1 });
  assert.ok(first.nextCursor);
  // Corrupt the first character of the signature segment: unlike the trailing
  // char (whose low bits are base64url padding and can decode to identical
  // bytes), the first char is always fully significant, so the decoded signature
  // changes deterministically regardless of the random snapshot id.
  const [cursorBody, cursorSignature] = first.nextCursor.split('.');
  const tampered = `${cursorBody}.${cursorSignature[0] === 'A' ? 'B' : 'A'}${cursorSignature.slice(1)}`;
  assert.throws(() => service.page({ filters: { status: 200 }, limit: 1, cursor: tampered }), error => error.code === 'cursor-tampered');
  assert.throws(() => service.page({ filters: { status: 503 }, limit: 1, cursor: first.nextCursor }), error => error.code === 'cursor-filter-mismatch');
  clock.value += observabilityLimits.cursorTtlMs + 1;
  assert.throws(() => service.page({ filters: { status: 200 }, limit: 1, cursor: first.nextCursor }), error => error.code === 'cursor-expired');
  assert.throws(() => service.page({ limit: 1001 }), error => error.code === 'query-limit-invalid');
  assert.equal(store.eventDiagnostics().eventCount, 3);
});

test('filters cover correlation producer pseudonym reason outcome status and time', async t => {
  const { store, service } = await fixture(t);
  seed(store, 4);
  const byStatus = service.page({ filters: { requestId: ids.request, producer: 'M01', accountPseudonym: 'acct-fedcba9876543210', status: 503 }, limit: 10 });
  assert.deepEqual(byStatus.events.map(item => item.sequence), [1, 3]);
  const byOutcome = service.page({ filters: { outcome: 'completed', observedFrom: new Date(base + 1000).toISOString(), observedTo: new Date(base + 4000).toISOString() }, limit: 10 });
  assert.deepEqual(byOutcome.events.map(item => item.sequence), [2]);
  assert.throws(() => service.page({ filters: { invented: true } }), error => error.code === 'filter-unsupported');
});

test('retention protects active snapshots audit accounting and causal parents then deletes bounded eligible rows', async t => {
  const { store, service, clock } = await fixture(t, { nowMs: base });
  const old = new Date(base - 60_000).toISOString();
  const ingestor = new EventIngestor(store);
  const parent = event(0, { observedAt: old });
  ingestor.ingest(parent);
  ingestor.ingest(event(1, { observedAt: old, causalEventId: parent.eventId }));
  ingestor.ingest(event(2, { eventType: 'audit.mutation', observedAt: old }));
  ingestor.ingest(event(3, { eventType: 'accounting.usage.observed', observedAt: old }));
  ingestor.ingest(event(4, { observedAt: old }));
  service.page({ limit: 2 });
  const protectedRun = service.retain({ cutoffAt: new Date(base - 1000).toISOString() });
  assert.equal(protectedRun.deleted, 0);
  assert.equal(protectedRun.protected, 5);
  clock.value += observabilityLimits.cursorTtlMs + 1;
  const firstDeletion = service.retain({ cutoffAt: new Date(base - 1000).toISOString() });
  assert.equal(firstDeletion.deleted, 2);
  assert.equal(store.rawForVerification("SELECT count(*) AS count FROM events WHERE event_type='audit.mutation'")[0].count, 1);
  assert.equal(store.rawForVerification("SELECT count(*) AS count FROM events WHERE event_type LIKE 'accounting.%'")[0].count, 1);
  const secondDeletion = service.retain({ cutoffAt: new Date(base - 1000).toISOString() });
  assert.equal(secondDeletion.deleted, 1);
  assert.equal(store.eventDiagnostics().eventCount, 2);
  assert.equal(store.eventDiagnostics().retentionRuns, 3);
});

test('sanitized JSONL export uses snapshot bounds and rejects event or byte overflow', async t => {
  const { store, service } = await fixture(t);
  seed(store, 3);
  const exported = service.exportJsonl({ filters: { status: 200 } });
  assert.equal(exported.count, 2);
  assert.equal(exported.contentType, 'application/x-ndjson');
  const rows = exported.body.trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(row => row.sequence), [0, 2]);
  assert.equal(/authorization|refresh.?token|prompt|responseBody/i.test(exported.body), false);
  const limited = new ObservabilityQueryService({ store, cursorKey, limits: { exportEvents: 2 } });
  assert.throws(() => limited.exportJsonl(), error => error.code === 'export-limit-exceeded');
  const byteLimited = new ObservabilityQueryService({ store, cursorKey, limits: { exportBytes: 50 } });
  assert.throws(() => byteLimited.exportJsonl(), error => error.code === 'export-limit-exceeded');
});

test('live resume replays retained notices and reports unavailable resume gap', async t => {
  const { store } = await fixture(t);
  const hub = new LiveEventHub({ ringSize: 3, subscriberBacklog: 4 });
  const ingestor = new EventIngestor(store, { liveHub: hub });
  for (let index = 0; index < 5; index += 1) ingestor.ingest(event(index));
  const resumed = hub.subscribe({ afterCursor: 3 });
  assert.deepEqual([(await resumed.next()).value.cursor, (await resumed.next()).value.cursor], [4, 5]);
  resumed.close();
  const stale = hub.subscribe({ afterCursor: 1 });
  const gap = (await stale.next()).value;
  assert.deepEqual({ kind: gap.kind, reason: gap.reason, latest: gap.latestCursor }, { kind: 'gap', reason: 'resume-cursor-unavailable', latest: 5 });
  assert.equal((await stale.next()).done, true);
});

test('slow live subscriber gets one explicit overflow gap and duplicate persistence emits no notice', async t => {
  const { store } = await fixture(t);
  const hub = new LiveEventHub({ ringSize: 10, subscriberBacklog: 2 });
  const ingestor = new EventIngestor(store, { liveHub: hub });
  const slow = hub.subscribe({ afterCursor: 0 });
  for (let index = 0; index < 3; index += 1) ingestor.ingest(event(index));
  const gap = (await slow.next()).value;
  assert.equal(gap.kind, 'gap');
  assert.equal(gap.reason, 'subscriber-backlog-overflow');
  assert.equal((await slow.next()).done, true);
  assert.equal(ingestor.ingest(event(2)).inserted, false);
  assert.deepEqual(hub.diagnostics(), { latestCursor: 3, ringDepth: 3, subscribers: 0, published: 3, gaps: 1 });
});

test('live restart without ring history emits a gap and diagnostics remain truthful', async t => {
  const { store, service } = await fixture(t);
  seed(store, 4);
  const stats = store.eventDiagnostics();
  const restarted = new LiveEventHub({ latestCursor: stats.latestCursor });
  const subscription = restarted.subscribe({ afterCursor: 2 });
  assert.equal((await subscription.next()).value.reason, 'resume-cursor-unavailable');
  const diagnostics = service.diagnostics(restarted);
  assert.equal(diagnostics.eventCount, 4);
  assert.equal(diagnostics.live.latestCursor, 4);
  assert.equal(diagnostics.live.ringDepth, 0);
  assert.equal(diagnostics.limits.liveRing, 256);
});

test('10,000-row local snapshot query p99 stays within the predeclared 50 ms bound', async t => {
  const { store, service } = await fixture(t);
  seed(store, 10_000, { observedAt: new Date(base - 1000).toISOString() });
  const durations = [];
  for (let run = 0; run < 100; run += 1) {
    const started = performance.now();
    const page = service.page({ filters: { status: run % 2 ? 503 : 200 }, limit: 100 });
    durations.push(performance.now() - started);
    assert.equal(page.events.length, 100);
  }
  durations.sort((a, b) => a - b);
  const p99 = durations[Math.ceil(durations.length * 0.99) - 1];
  assert.ok(p99 <= 50, `query p99 ${p99.toFixed(3)} ms exceeds 50 ms`);
});
