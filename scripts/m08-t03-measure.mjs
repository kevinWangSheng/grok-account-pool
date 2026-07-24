import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import { OperationalAnalyticsQuery } from '../src/observability/operational-analytics.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

// M08-T03 / DSH-PERF-001 domain-query measurement on the F06-scale dataset:
// 100 accounts, 100,000 requests, 300,000 attempts, 10,000 sessions, 30 retained days.
// Predeclared bound: warm SQLite/OS cache with a forced aggregate-cache miss before every
// sample, p95 <= 250 ms, 20 samples after 5 warmups. Unchanged cache hits are reported
// separately and never decide DSH-PERF-001.
const T0 = Date.parse('2026-07-20T00:00:00.000Z');
const SEED = 'dashboard-scale-20260719-v1';
const ACCOUNTS = 100; const REQUESTS = 100_000; const ATTEMPTS_PER_REQUEST = 3; const SESSIONS = 10_000;
const DAY = 86_400_000; const FROM = T0 - 30 * DAY;

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
const random = mulberry32([...SEED].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0, 7));
const uuid = (() => { let n = 0; return () => { n += 1; return `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`; }; })();
const FAILURE_CLASSES = ['timeout', 'authorization', 'network', 'upstream-server', 'rate-limit-or-exhaustion'];
const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];
const statsOf = samples => ({
  samplesMs: samples.map(value => Number(value.toFixed(3))),
  minMs: Number(Math.min(...samples).toFixed(3)), medianMs: Number(percentile(samples, 0.5).toFixed(3)),
  p95Ms: Number(percentile(samples, 0.95).toFixed(3)), maxMs: Number(Math.max(...samples).toFixed(3)),
});
const outputArgument = process.argv.indexOf('--output');
const outputPath = outputArgument >= 0 ? process.argv[outputArgument + 1] : null;
if (outputArgument >= 0 && !outputPath) throw new Error('--output requires a path');
const memoryOf = () => Object.fromEntries(Object.entries(process.memoryUsage()).map(([key, value]) => [key, value]));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm08-t03-measure-'));
fs.chmodSync(root, 0o700);
const store = await Phase2Store.open({ dataDir: root, now: () => new Date(T0) });
try {
  const seedStarted = performance.now();
  const raw = new DatabaseSync(path.join(root, 'phase2.sqlite'));
  raw.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = OFF;');
  const statements = {
    account: raw.prepare("INSERT INTO accounts(id,upstream_identity_hash,administrative_state,authorization_state,health_state,priority,weight,created_at,updated_at) VALUES (?,?, 'enabled','authorized','healthy',0,1,?,?)"),
    conversation: raw.prepare("INSERT INTO conversations(id,client_id,lifecycle_state,context_quality,ownership_quality,created_at,updated_at) VALUES (?,?,'active','unknown','unknown',?,?)"),
    binding: raw.prepare("INSERT INTO bindings(conversation_id,account_id,state,bound_at,updated_at) VALUES (?,?,?,?,?)"),
    turn: raw.prepare("INSERT INTO turns(id,conversation_id,operation,state,context_quality,created_at,updated_at) VALUES (?,?,'new',?,'unknown',?,?)"),
    request: raw.prepare('INSERT INTO requests(id,turn_id,route_class,state,received_at,completed_at) VALUES (?,?,?,?,?,?)'),
    attempt: raw.prepare('INSERT INTO attempts(id,request_id,account_id,ordinal,state,failure_class,output_boundary,side_effect_state,started_at,completed_at) VALUES (?,?,?,?,?,?,?,?,?,?)'),
    usage: raw.prepare("INSERT INTO usage_observations(id,source_observation_id,attempt_id,request_id,account_id,conversation_id,category,token_count,source,quality,freshness_state,observed_at) VALUES (?,?,?,?,?,?,?,?,'protocol-sse','authoritative','fresh',?)"),
  };
  const accountIds = Array.from({ length: ACCOUNTS }, () => uuid());
  const clientId = uuid();
  const runInChunks = (total, size, fn) => {
    for (let start = 0; start < total; start += size) {
      raw.exec('BEGIN');
      for (let index = start; index < Math.min(start + size, total); index += 1) fn(index);
      raw.exec('COMMIT');
    }
  };
  runInChunks(ACCOUNTS, ACCOUNTS, index => {
    const at = new Date(FROM - DAY).toISOString();
    statements.account.run(accountIds[index], crypto.createHash('sha256').update(accountIds[index]).digest('hex'), at, at);
  });
  const conversationIds = Array.from({ length: SESSIONS }, () => uuid());
  runInChunks(SESSIONS, 1000, index => {
    const activity = T0 - Math.floor(random() * 3600 * 1000);
    const at = new Date(activity).toISOString();
    const states = ['active', 'active', 'draining', 'migration-pending', 'released', 'released'];
    statements.conversation.run(conversationIds[index], clientId, at, at);
    statements.binding.run(conversationIds[index], accountIds[index % ACCOUNTS], states[index % states.length], new Date(FROM).toISOString(), at);
  });
  const categories = ['input', 'output', 'reasoning', 'cached', 'total'];
  const invalidationRequestIds = [];
  runInChunks(REQUESTS, 2000, index => {
    const receivedAt = FROM + Math.floor(random() * 30 * DAY);
    const conversationId = conversationIds[index % SESSIONS];
    const accountId = accountIds[index % ACCOUNTS];
    const turnId = uuid(); const requestId = uuid();
    const roll = random();
    const state = index < 75 ? 'admitted' : roll < 0.65 ? 'completed' : roll < 0.90 ? 'failed' : roll < 0.95 ? 'cancelled' : 'running';
    const missing = state !== 'running' && random() < 0.02;
    const duration = 50 + Math.floor(random() * 4950);
    const completedAt = state === 'running' || missing ? null : new Date(receivedAt + duration).toISOString();
    const at = new Date(receivedAt).toISOString();
    statements.turn.run(turnId, conversationId, 'completed', at, completedAt ?? at);
    statements.request.run(requestId, turnId, 'model', state, at, completedAt);
    if (index < 75) invalidationRequestIds.push(requestId);
    let firstAttemptId = null;
    for (let ordinal = 1; ordinal <= ATTEMPTS_PER_REQUEST; ordinal += 1) {
      const attemptId = uuid();
      if (ordinal === 1) firstAttemptId = attemptId;
      const isFinal = ordinal === ATTEMPTS_PER_REQUEST;
      const attemptState = state === 'completed' ? (isFinal ? 'completed' : 'failed') : state === 'running' ? 'started' : 'failed';
      const failureClass = attemptState === 'failed' ? FAILURE_CLASSES[(index + ordinal) % FAILURE_CLASSES.length] : null;
      statements.attempt.run(attemptId, requestId, accountId, ordinal, attemptState, failureClass, 'complete', 'none', at, completedAt ?? at);
    }
    if (state === 'completed') {
      for (const category of categories) {
        statements.usage.run(uuid(), `${requestId}-usage`, firstAttemptId, requestId, accountId, conversationId, category, 10 + Math.floor(random() * 490), completedAt ?? at);
      }
    }
  });
  const seedMs = performance.now() - seedStarted;
  const memoryAfterSeed = memoryOf();

  const query = new OperationalAnalyticsQuery({ store, now: () => new Date(T0) });
  const forcedMiss = {}; const cacheHit = {}; const cold = {};
  let invalidationIndex = 0;
  const invalidate = () => {
    const requestId = invalidationRequestIds[invalidationIndex];
    invalidationIndex += 1;
    store.transitionRequest(requestId, 'admitted', 'running', new Date(T0 - invalidationIndex).toISOString());
  };
  for (const timeframe of ['1d', '7d', '30d']) {
    for (let warmup = 0; warmup < 5; warmup += 1) { invalidate(); query.summary({ timeframe }); }
    const samples = [];
    for (let run = 0; run < 20; run += 1) {
      invalidate();
      const started = performance.now();
      query.summary({ timeframe });
      samples.push(performance.now() - started);
    }
    forcedMiss[timeframe] = statsOf(samples);
    const cacheSamples = [];
    for (let run = 0; run < 20; run += 1) {
      const started = performance.now(); query.summary({ timeframe }); cacheSamples.push(performance.now() - started);
    }
    cacheHit[timeframe] = statsOf(cacheSamples);
    // Cold path: fresh query instance (empty aggregate cache), warm SQLite/OS cache.
    const coldSamples = [];
    for (let run = 0; run < 5; run += 1) {
      const fresh = new OperationalAnalyticsQuery({ store, now: () => new Date(T0) });
      const started = performance.now();
      fresh.summary({ timeframe });
      coldSamples.push(performance.now() - started);
    }
    cold[timeframe] = statsOf(coldSamples);
  }
  const worstP95 = Math.max(...Object.values(forcedMiss).map(result => result.p95Ms));

  // Correctness spot check: independent SQL counts equal the 30d aggregate.
  const thirty = new OperationalAnalyticsQuery({ store, now: () => new Date(T0) }).summary({ timeframe: '30d' });
  const independent = {
    requests: raw.prepare('SELECT count(*) AS c FROM requests WHERE received_at>=? AND received_at<?').get(thirty.window.from, thirty.window.to).c,
    attempts: raw.prepare('SELECT count(*) AS c FROM attempts a JOIN requests r ON r.id=a.request_id WHERE r.received_at>=? AND r.received_at<?').get(thirty.window.from, thirty.window.to).c,
    sessions: raw.prepare('SELECT count(*) AS c FROM conversations').get().c,
    inputTokens: raw.prepare(`SELECT coalesce(sum(u.token_count),0) AS c FROM usage_observations u JOIN requests r ON r.id=u.request_id
      WHERE u.category='input' AND r.received_at>=? AND r.received_at<?
        AND NOT EXISTS (SELECT 1 FROM usage_observations c WHERE c.correction_of_id=u.id)`).get(thirty.window.from, thirty.window.to).c,
    factRows: raw.prepare('SELECT count(*) AS c FROM request_operational_facts').get().c,
    factAttempts: raw.prepare('SELECT sum(attempt_count) AS c FROM request_operational_facts').get().c,
  };
  const reconciliation = {
    requests: { expected: independent.requests, actual: thirty.requests.total, pass: independent.requests === thirty.requests.total },
    attempts: { expected: independent.attempts, actual: thirty.requests.attempts, pass: independent.attempts === thirty.requests.attempts },
    sessions: { expected: independent.sessions, actual: thirty.sessions.total, pass: independent.sessions === thirty.sessions.total },
    inputTokens: { expected: independent.inputTokens, actual: thirty.tokens.input, pass: independent.inputTokens === thirty.tokens.input },
    factRows: { expected: REQUESTS, actual: independent.factRows, pass: independent.factRows === REQUESTS },
    factAttempts: { expected: REQUESTS * ATTEMPTS_PER_REQUEST, actual: independent.factAttempts, pass: independent.factAttempts === REQUESTS * ATTEMPTS_PER_REQUEST },
  };

  // Isolate each production store read on the warm SQLite/OS cache. These samples expose
  // full-recomputation cost instead of allowing aggregate memoization to hide one slow
  // statement. They are diagnostic; the normative DSH-PERF-001 gate remains the declared
  // 5 warmups + 20 warm domain-query samples above.
  const profileStage = operation => {
    const samples = [];
    for (let run = 0; run < 5; run += 1) {
      const started = performance.now(); operation(); samples.push(performance.now() - started);
    }
    return statsOf(samples);
  };
  const profile = {
    watermarks: profileStage(() => store.operationalWatermarks()),
    requestWindowStats: profileStage(() => store.operationalRequestWindowStats({ from: thirty.window.from, to: thirty.window.to, bucketSeconds: 86_400 })),
    latencyP50: profileStage(() => store.operationalLatencyAtRank({ from: thirty.window.from, to: thirty.window.to, rank: Math.ceil(thirty.latency.count * 0.5) })),
    latencyP95: profileStage(() => store.operationalLatencyAtRank({ from: thirty.window.from, to: thirty.window.to, rank: Math.ceil(thirty.latency.count * 0.95) })),
    errorClasses: profileStage(() => store.operationalErrorClasses({ from: thirty.window.from, to: thirty.window.to })),
    sessionCounts: profileStage(() => store.operationalSessionCounts({ activityFrom: new Date(T0 - 1800 * 1000).toISOString(), activityTo: new Date(T0).toISOString() })),
  };

  // Query plans for the production aggregate statements (mirrors src/storage/store.mjs).
  const plans = {};
  const p30 = { from: thirty.window.from, to: thirty.window.to };
  plans.requestWindowStats = raw.prepare(`EXPLAIN QUERY PLAN SELECT substr(received_at,1,10) AS bucketKey,count(*) AS total,
      sum(state='completed'),sum(duration_ms IS NOT NULL),sum(attempt_count),sum(input_total),sum(total_total)
    FROM request_operational_facts WHERE received_at>=? AND received_at<? GROUP BY bucketKey`).all(p30.from, p30.to).map(row => row.detail);
  plans.errorClasses = raw.prepare(`EXPLAIN QUERY PLAN SELECT failure_class,count(*) AS count FROM request_operational_facts
    WHERE state='failed' AND failure_class IS NOT NULL AND received_at>=? AND received_at<?
    GROUP BY failure_class ORDER BY count DESC,failure_class ASC LIMIT 1`).all(p30.from, p30.to).map(row => row.detail);
  plans.latencyRank = raw.prepare(`EXPLAIN QUERY PLAN SELECT duration_ms FROM request_operational_facts INDEXED BY request_operational_duration_idx
    WHERE duration_ms IS NOT NULL AND received_at>=? AND received_at<?
    ORDER BY duration_ms,received_at,request_id LIMIT 1 OFFSET ?`).all(p30.from, p30.to, 0).map(row => row.detail);
  plans.migrationLedgerReconciliation = raw.prepare(`EXPLAIN QUERY PLAN SELECT u.category,sum(u.token_count) FROM requests r
    JOIN usage_observations u ON u.request_id=r.id WHERE r.received_at>=? AND r.received_at<? GROUP BY u.category`).all(p30.from, p30.to).map(row => row.detail);

  // Intentional missing-index negative control on the scale dataset: the 1d fact rollup uses
  // its covering production index; the same aggregation with NOT INDEXED must be detected as
  // a full scan and measurably slower, proving the harness notices a dropped index.
  const oneDayFrom = new Date(T0 - DAY).toISOString(); const oneDayTo = new Date(T0).toISOString();
  const controlProductionSql = `SELECT substr(received_at,1,13) AS bucketKey,count(*) AS total,sum(attempt_count),sum(input_total) FROM request_operational_facts WHERE received_at >= ? AND received_at < ? GROUP BY bucketKey`;
  const controlMissingSql = controlProductionSql.replace('FROM request_operational_facts WHERE', 'FROM request_operational_facts NOT INDEXED WHERE');
  const timedSql = sql => {
    for (let warmup = 0; warmup < 3; warmup += 1) raw.prepare(sql).all(oneDayFrom, oneDayTo);
    const samples = [];
    for (let run = 0; run < 10; run += 1) { const started = performance.now(); raw.prepare(sql).all(oneDayFrom, oneDayTo); samples.push(performance.now() - started); }
    return Number(percentile(samples, 0.95).toFixed(3));
  };
  const control = {
    dataset: { requests: REQUESTS, window: '1d' },
    productionMs: timedSql(controlProductionSql),
    missingIndexMs: timedSql(controlMissingSql),
    productionPlan: raw.prepare(`EXPLAIN QUERY PLAN ${controlProductionSql}`).all(oneDayFrom, oneDayTo).map(row => row.detail),
    missingIndexPlan: raw.prepare(`EXPLAIN QUERY PLAN ${controlMissingSql}`).all(oneDayFrom, oneDayTo).map(row => row.detail),
  };
  control.detected = control.missingIndexMs > control.productionMs
    && control.productionPlan.some(detail => detail.includes('request_operational_rollup_idx'))
    && control.missingIndexPlan.some(detail => detail.includes('SCAN request_operational_facts'));

  const report = {
    taskId: 'M08-T03', testId: 'DSH-PERF-001', seed: SEED, frozenT0: new Date(T0).toISOString(),
    environment: { node: process.version, platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model ?? 'unknown', cores: os.cpus().length, memoryGb: Math.round(os.totalmem() / 2 ** 30) },
    dataset: { accounts: ACCOUNTS, requests: REQUESTS, attempts: REQUESTS * ATTEMPTS_PER_REQUEST, sessions: SESSIONS, retainedDays: 30, seedMs: Number(seedMs.toFixed(1)), databaseBytes: fs.statSync(path.join(root, 'phase2.sqlite')).size },
    thresholds: { warmP95Ms: 250, warmups: 5, samples: 20, forcedInvalidations: 75 },
    note: 'Normative samples force one admitted→running request transition before every call, invalidating the aggregate cache while retaining warm SQLite/OS pages. Unchanged cache hits and fresh-process-style query instances are reported separately.',
    forcedMiss, cacheHit, cold, worstP95Ms: worstP95,
    pass: { warmP95: worstP95 <= 250, reconciliation: Object.values(reconciliation).every(item => item.pass), negativeControl: control.detected },
    reconciliation, queryPlans: plans, recomputeProfile: profile,
    memory: { afterSeed: memoryAfterSeed, afterMeasurement: memoryOf() },
    negativeControl: control,
  };
  const serialized = `${JSON.stringify(report, null, 2)}\n`;
  if (outputPath) {
    fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
    fs.writeFileSync(path.resolve(outputPath), serialized, { mode: 0o600 });
  }
  process.stdout.write(serialized);
} finally {
  await store.close();
  fs.rmSync(root, { recursive: true, force: true });
}
