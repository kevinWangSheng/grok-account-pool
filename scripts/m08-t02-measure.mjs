import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createOperationalEvent, EventIngestor } from '../src/observability/events.mjs';
import { ObservabilityQueryService } from '../src/observability/query.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm08-t02-measure-'));
fs.chmodSync(root, 0o700);
const at = '2026-07-17T17:00:00.000Z';
const ids = {
  account: '40000000-0000-4000-8000-000000000001', client: '40000000-0000-4000-8000-000000000002',
  conversation: '40000000-0000-4000-8000-000000000003', turn: '40000000-0000-4000-8000-000000000004',
  request: '40000000-0000-4000-8000-000000000005', attempt: '40000000-0000-4000-8000-000000000006',
};

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

const store = await Phase2Store.open({ dataDir: root, now: () => new Date(at) });
try {
  store.createAccount({ id: ids.account, upstreamIdentityHash: '4'.repeat(64), at });
  store.createConversation({ id: ids.conversation, clientId: ids.client, at });
  store.createTurn({ id: ids.turn, conversationId: ids.conversation, operation: 'new', at });
  store.createRequest({ id: ids.request, turnId: ids.turn, routeClass: 'model', at });
  store.createAttempt({ id: ids.attempt, requestId: ids.request, accountId: ids.account, ordinal: 1, at });
  const ingestor = new EventIngestor(store);
  const ingestStarted = performance.now();
  store.transaction(() => {
    for (let index = 0; index < 10_000; index += 1) {
      ingestor.ingest(createOperationalEvent({
        eventType: 'runtime.request.completed', sourceObservationId: `measure-${index}`, sequence: index,
        observedAt: at, producer: 'M01', requestId: ids.request, attemptId: ids.attempt,
        turnId: ids.turn, conversationId: ids.conversation, accountPseudonym: 'acct-4444444444444444',
        data: { outcome: index % 2 ? 'failed' : 'completed', status: index % 2 ? 503 : 200, durationMs: index % 1000 },
      }));
    }
  });
  const ingestMs = performance.now() - ingestStarted;
  const service = new ObservabilityQueryService({ store, cursorKey: 'm08-measure-cursor-key-32-bytes', now: () => new Date(at) });
  const durations = [];
  for (let run = 0; run < 100; run += 1) {
    const started = performance.now();
    const page = service.page({ filters: { status: run % 2 ? 503 : 200 }, limit: 100 });
    durations.push(performance.now() - started);
    if (page.events.length !== 100) throw new Error('measurement-page-incomplete');
  }
  const report = {
    taskId: 'M08-T02', environment: { node: process.version, platform: process.platform, arch: process.arch, fixture: 'simulated', rows: 10_000, queryRuns: 100 },
    thresholds: { queryP99Ms: 50, maxPage: 1000, cursorTtlMs: 900_000, retentionBatch: 1000, liveRing: 256, subscriberBacklog: 64, exportEvents: 10_000, exportBytes: 26_214_400 },
    ingestion: { rows: 10_000, durationMs: ingestMs, rowsPerSecond: 10_000 / (ingestMs / 1000) },
    query: { minMs: Math.min(...durations), medianMs: percentile(durations, 0.5), p95Ms: percentile(durations, 0.95), p99Ms: percentile(durations, 0.99), maxMs: Math.max(...durations) },
    storage: { databaseBytes: fs.statSync(path.join(root, 'phase2.sqlite')).size },
  };
  report.pass = { queryP99: report.query.p99Ms <= report.thresholds.queryP99Ms };
  console.log(JSON.stringify(report, null, 2));
} finally {
  await store.close();
  fs.rmSync(root, { recursive: true, force: true });
}
