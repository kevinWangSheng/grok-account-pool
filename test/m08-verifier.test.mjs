import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { createOperationalEvent, EventIngestor } from '../src/observability/events.mjs';
import { LiveEventHub, ObservabilityQueryService, observabilityLimits } from '../src/observability/query.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const base = Date.parse('2026-07-17T18:00:00.000Z');
const ids = {
  account: '50000000-0000-4000-8000-000000000001', client: '50000000-0000-4000-8000-000000000002',
  conversation: '50000000-0000-4000-8000-000000000003', turn: '50000000-0000-4000-8000-000000000004',
  request: '50000000-0000-4000-8000-000000000005', attempt: '50000000-0000-4000-8000-000000000006',
};

async function setup(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m08-v01-'));
  const store = await Phase2Store.open({ dataDir, now: () => new Date(base) });
  const at = new Date(base).toISOString();
  store.createAccount({ id: ids.account, upstreamIdentityHash: '5'.repeat(64), at });
  store.createConversation({ id: ids.conversation, clientId: ids.client, at });
  store.createTurn({ id: ids.turn, conversationId: ids.conversation, operation: 'new', at });
  store.createRequest({ id: ids.request, turnId: ids.turn, routeClass: 'model', at });
  store.createAttempt({ id: ids.attempt, requestId: ids.request, accountId: ids.account, ordinal: 1, at });
  t.after(async () => { await store.close(); await fs.rm(dataDir, { recursive: true, force: true }); });
  return { dataDir, store };
}

function candidate(index, type = 'runtime.request.completed') {
  const data = type === 'runtime.request.completed'
    ? { outcome: index % 3 ? 'completed' : 'failed', status: index % 3 ? 200 : 503, durationMs: index }
    : type === 'audit.mutation'
      ? { action: 'account.disable', actorType: 'operator', targetType: 'account', reasonCode: 'verify', previousVersion: 1, newVersion: 2 }
      : { sourceObservationId: `verify-usage-${index}`, category: 'total', value: index, unit: 'tokens', source: 'response-body', quality: 'authoritative', freshness: 'fresh', modelId: 'grok-test' };
  return createOperationalEvent({
    eventType: type, sourceObservationId: `verify-${type}-${index}`, sequence: index,
    observedAt: new Date(base + (index % 7) * 1000).toISOString(),
    producer: type === 'audit.mutation' ? 'M03' : type.startsWith('accounting.') ? 'M07' : 'M01',
    requestId: ids.request, attemptId: ids.attempt, turnId: ids.turn, conversationId: ids.conversation,
    accountPseudonym: 'acct-5555555555555555', data,
  });
}

test('M08-V01 independent array model matches filtered paginated snapshot under later writes', async t => {
  const { store } = await setup(t);
  const ingestor = new EventIngestor(store);
  const source = Array.from({ length: 200 }, (_, index) => candidate(index));
  store.transaction(() => source.forEach(item => ingestor.ingest(item)));
  const expected = source.filter(item => item.data.status === 503).sort((a, b) => a.observedAt.localeCompare(b.observedAt) || a.eventId.localeCompare(b.eventId));
  const service = new ObservabilityQueryService({ store, cursorKey: 'independent-m08-v01-cursor-key' });
  const actual = [];
  let page = service.page({ filters: { status: 503 }, limit: 17 });
  actual.push(...page.events);
  ingestor.ingest(candidate(999));
  while (page.nextCursor) {
    page = service.page({ filters: { status: 503 }, limit: 17, cursor: page.nextCursor });
    actual.push(...page.events);
  }
  assert.deepEqual(actual.map(item => item.eventId), expected.map(item => item.eventId));
  assert.equal(actual.some(item => item.sequence === 999), false);
});

test('M08-V01 independent retention model preserves required classes and active snapshots', async t => {
  const { store } = await setup(t);
  const ingestor = new EventIngestor(store);
  const runtime = candidate(10);
  const audit = candidate(11, 'audit.mutation');
  const accounting = candidate(12, 'accounting.usage.observed');
  ingestor.ingest(runtime); ingestor.ingest(audit); ingestor.ingest(accounting);
  const clock = { value: base + 60_000 };
  const service = new ObservabilityQueryService({ store, cursorKey: 'independent-m08-v01-retention', now: () => new Date(clock.value) });
  service.page({ limit: 1 });
  assert.equal(service.retain({ cutoffAt: new Date(base + 30_000).toISOString() }).deleted, 0);
  clock.value += observabilityLimits.cursorTtlMs + 1;
  assert.equal(service.retain({ cutoffAt: new Date(base + 30_000).toISOString() }).deleted, 1);
  assert.deepEqual(store.rawForVerification('SELECT event_type FROM events ORDER BY event_type').map(row => row.event_type), ['accounting.usage.observed', 'audit.mutation']);
});

test('M08-V01 export refuses a storage-bypass content canary and never emits partial output', async t => {
  const { dataDir, store } = await setup(t);
  const database = new DatabaseSync(path.join(dataDir, 'phase2.sqlite'));
  try {
    database.prepare(`INSERT INTO events(event_id,event_type,sequence,observed_at,payload_json)
      VALUES (?,?,?,?,?)`).run('50000000-0000-4000-8000-000000000099', 'runtime.request.completed', 0, new Date(base).toISOString(), JSON.stringify({ data: { prompt: 'INDEPENDENT_CONTENT_CANARY' } }));
  } finally { database.close(); }
  const service = new ObservabilityQueryService({ store, cursorKey: 'independent-m08-v01-export-key' });
  let caught;
  try { service.exportJsonl(); } catch (error) { caught = error; }
  assert.ok(caught);
  assert.equal(caught.message.includes('INDEPENDENT_CONTENT_CANARY'), false);
});

test('M08-V01 independent live model reproduces resume overflow duplicate and restart gaps', async t => {
  const { store } = await setup(t);
  const hub = new LiveEventHub({ ringSize: 4, subscriberBacklog: 2 });
  const ingestor = new EventIngestor(store, { liveHub: hub });
  const slow = hub.subscribe({ afterCursor: 0 });
  for (let index = 0; index < 5; index += 1) ingestor.ingest(candidate(index));
  assert.equal((await slow.next()).value.reason, 'subscriber-backlog-overflow');
  assert.equal(ingestor.ingest(candidate(4)).inserted, false);
  const resumed = hub.subscribe({ afterCursor: 3 });
  assert.deepEqual([(await resumed.next()).value.cursor, (await resumed.next()).value.cursor], [4, 5]);
  resumed.close();
  const stale = hub.subscribe({ afterCursor: 0 });
  assert.equal((await stale.next()).value.reason, 'resume-cursor-unavailable');
  const restarted = new LiveEventHub({ latestCursor: store.eventDiagnostics().latestCursor });
  assert.equal((await restarted.subscribe({ afterCursor: 4 }).next()).value.reason, 'resume-cursor-unavailable');
});
