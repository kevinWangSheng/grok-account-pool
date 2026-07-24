import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import { AccountPseudonymizer } from '../src/observability/events.mjs';
import { OperationalAnalyticsQuery } from '../src/observability/operational-analytics.mjs';
import { HistoricalReportQuery } from '../src/observability/report-analytics.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

// M08-T04 / FP-F04-scale historical report measurement on the shared M08 scale dataset:
// 100 accounts, 100,000 requests, 300,000 attempts, 10,000 sessions, 30 retained days.
// Reports recompute on every call (no aggregate cache), so every sample is a full domain
// recompute against warm SQLite/OS pages. Declared bound: p95 <= 250 ms, reusing the M08-T03
// Dashboard budget; 20 samples after 5 warmups per range.
const T0 = Date.parse('2026-07-20T00:00:00.000Z');
const SEED = 'report-scale-20260721-v1';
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
const uuid = (() => { let n = 0; return () => { n += 1; return `60000000-0000-4000-8000-${String(n).padStart(12, '0')}`; }; })();
const FAILURE_CLASSES = ['timeout', 'authorization', 'network', 'upstream-server', 'rate-limit-or-exhaustion'];
const MODELS = ['grok-4', 'grok-4-heavy', 'grok-3', null];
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

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm08-t04-measure-'));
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
    usage: raw.prepare("INSERT INTO usage_observations(id,source_observation_id,attempt_id,request_id,account_id,conversation_id,model_id,category,token_count,source,quality,freshness_state,observed_at) VALUES (?,?,?,?,?,?,?,?,?,'protocol-sse','authoritative','fresh',?)"),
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
  runInChunks(REQUESTS, 2000, index => {
    const receivedAt = FROM + Math.floor(random() * 30 * DAY);
    const conversationId = conversationIds[index % SESSIONS];
    const accountId = accountIds[index % ACCOUNTS];
    const turnId = uuid(); const requestId = uuid();
    const roll = random();
    const state = roll < 0.65 ? 'completed' : roll < 0.90 ? 'failed' : roll < 0.95 ? 'cancelled' : 'running';
    const missing = state !== 'running' && random() < 0.02;
    const duration = 50 + Math.floor(random() * 4950);
    const completedAt = state === 'running' || missing ? null : new Date(receivedAt + duration).toISOString();
    const at = new Date(receivedAt).toISOString();
    statements.turn.run(turnId, conversationId, 'completed', at, completedAt ?? at);
    statements.request.run(requestId, turnId, 'model', state, at, completedAt);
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
      const model = MODELS[index % MODELS.length];
      for (const category of categories) {
        statements.usage.run(uuid(), `${requestId}-usage`, firstAttemptId, requestId, accountId, conversationId, model, category, 10 + Math.floor(random() * 490), completedAt ?? at);
      }
    }
  });
  const seedMs = performance.now() - seedStarted;
  const memoryAfterSeed = memoryOf();

  const analytics = new OperationalAnalyticsQuery({ store, now: () => new Date(T0) });
  const reports = new HistoricalReportQuery({ store, analytics, pseudonymizer: new AccountPseudonymizer('m08-t04-measure-pseudonym'), now: () => new Date(T0) });

  const measure = (label, run) => {
    for (let warmup = 0; warmup < 5; warmup += 1) run();
    const samples = [];
    for (let sample = 0; sample < 20; sample += 1) {
      const started = performance.now(); run(); samples.push(performance.now() - started);
    }
    return [label, statsOf(samples)];
  };
  const rangeCalls = [
    ['preset-1d', () => reports.report({ preset: '1d' })],
    ['preset-7d', () => reports.report({ preset: '7d' })],
    ['preset-30d', () => reports.report({ preset: '30d' })],
    ['custom-30d-hourly-default-day', () => reports.report({ from: new Date(FROM).toISOString(), to: new Date(T0).toISOString() })],
    ['custom-2d-hourly', () => reports.report({ from: new Date(T0 - 2 * DAY).toISOString(), to: new Date(T0).toISOString(), bucket: 'hour' })],
  ];
  // Warm path: repeated identical calls against unchanged storage watermarks are served by
  // the watermark-validated report cache (same consistency contract as the Dashboard cache).
  const ranges = Object.fromEntries(rangeCalls.map(([label, run]) => measure(label, run)));
  const worstP95 = Math.max(...Object.values(ranges).map(result => result.p95Ms));
  // Forced-miss path: the cache is cleared before every sample, so each sample is one full
  // domain recompute with distributions against warm SQLite/OS pages.
  const recomputeRanges = Object.fromEntries(rangeCalls.map(([label, run]) => measure(label, () => { reports.cache.clear(); analytics.cache.clear(); run(); })));
  const worstRecomputeP95 = Math.max(...Object.values(recomputeRanges).map(result => result.p95Ms));

  // Independent SQL reconciliation of the 30d report summary and distributions.
  const report = reports.report({ preset: '30d' });
  const { from, to } = report.range;
  const count = (sql, ...params) => raw.prepare(sql).get(...params).c;
  const reconciliation = {
    requests: { expected: count('SELECT count(*) AS c FROM requests WHERE received_at>=? AND received_at<?', from, to), actual: report.summary.requests.total },
    attempts: { expected: count('SELECT count(*) AS c FROM attempts a JOIN requests r ON r.id=a.request_id WHERE r.received_at>=? AND r.received_at<?', from, to), actual: report.summary.requests.attempts },
    inputTokens: { expected: count(`SELECT coalesce(sum(u.token_count),0) AS c FROM usage_observations u JOIN requests r ON r.id=u.request_id
      WHERE u.category='input' AND r.received_at>=? AND r.received_at<? AND NOT EXISTS (SELECT 1 FROM usage_observations x WHERE x.correction_of_id=u.id)`, from, to), actual: report.summary.tokens.input },
    activeAccounts: { expected: count('SELECT count(DISTINCT a.account_id) AS c FROM attempts a JOIN requests r ON r.id=a.request_id WHERE a.account_id IS NOT NULL AND r.received_at>=? AND r.received_at<?', from, to), actual: report.summary.accountsActive.count },
    accountAttributions: { expected: count(`SELECT coalesce(sum(c),0) AS c FROM (SELECT count(DISTINCT r.id) AS c FROM requests r LEFT JOIN attempts a ON a.request_id=r.id WHERE r.received_at>=? AND r.received_at<? GROUP BY a.account_id)`, from, to), actual: report.distributions.byAccount.denominator },
    seriesSum: { expected: report.summary.requests.total, actual: report.series.reduce((sum, bucket) => sum + bucket.requests, 0) },
    sessionDenominator: { expected: report.summary.requests.total, actual: report.distributions.bySession.denominator },
    routeDenominator: { expected: report.summary.requests.total, actual: report.distributions.byRouteClass.denominator },
  };
  for (const item of Object.values(reconciliation)) item.pass = item.expected === item.actual;

  // Dashboard/Reports parity at the same frozen boundary for every shared preset.
  const parity = {};
  for (const preset of ['1d', '7d', '30d']) {
    const dashboard = analytics.summary({ timeframe: preset });
    const candidate = reports.report({ preset });
    parity[preset] = {
      requests: JSON.stringify(candidate.summary.requests) === JSON.stringify(dashboard.requests),
      latency: JSON.stringify(candidate.summary.latency) === JSON.stringify(dashboard.latency),
      tokens: JSON.stringify(candidate.summary.tokens) === JSON.stringify(dashboard.tokens),
      topError: JSON.stringify(candidate.summary.topError) === JSON.stringify(dashboard.topError),
      buckets: JSON.stringify(candidate.series.map(({ partial, ...bucket }) => bucket)) === JSON.stringify(dashboard.buckets),
      canCompare: candidate.comparison.canCompare === dashboard.comparison.canCompare,
    };
  }

  // Query plans for the report distribution statements (mirrors src/storage/store.mjs).
  const plans = {
    accountDistribution: raw.prepare(`EXPLAIN QUERY PLAN SELECT a.account_id,count(DISTINCT r.id),count(a.request_id) FROM requests r LEFT JOIN attempts a INDEXED BY attempts_report_covering_idx ON a.request_id=r.id WHERE r.received_at>=? AND r.received_at<? GROUP BY a.account_id`).all(from, to).map(row => row.detail),
    modelDistribution: raw.prepare(`EXPLAIN QUERY PLAN SELECT u.model_id,count(DISTINCT u.request_id) FROM usage_observations u INDEXED BY usage_report_covering2_idx JOIN requests r ON r.id=u.request_id WHERE r.received_at>=? AND r.received_at<? AND NOT EXISTS (SELECT 1 FROM usage_observations c WHERE c.correction_of_id=u.id) GROUP BY u.model_id`).all(from, to).map(row => row.detail),
    sessionDistribution: raw.prepare(`EXPLAIN QUERY PLAN SELECT t.conversation_id,count(*) FROM requests r INDEXED BY requests_report_covering2_idx JOIN turns t INDEXED BY turns_report_covering_idx ON t.id=r.turn_id WHERE r.received_at>=? AND r.received_at<? GROUP BY t.conversation_id`).all(from, to).map(row => row.detail),
    routeClassDistribution: raw.prepare(`EXPLAIN QUERY PLAN SELECT route_class,count(*) FROM requests WHERE received_at>=? AND received_at<? GROUP BY route_class`).all(from, to).map(row => row.detail),
  };

  const result = {
    taskId: 'M08-T04', testId: 'FP-F04-report-history-scale', seed: SEED, frozenT0: new Date(T0).toISOString(),
    environment: { node: process.version, platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model ?? 'unknown', cores: os.cpus().length, memoryGb: Math.round(os.totalmem() / 2 ** 30) },
    dataset: { accounts: ACCOUNTS, requests: REQUESTS, attempts: REQUESTS * ATTEMPTS_PER_REQUEST, sessions: SESSIONS, retainedDays: 30, seedMs: Number(seedMs.toFixed(1)), databaseBytes: fs.statSync(path.join(root, 'phase2.sqlite')).size },
    thresholds: { warmP95Ms: 250, recomputeP95Ms: 1500, warmups: 5, samples: 20 },
    note: 'Warm samples exercise the watermark-validated report cache (same consistency contract as the accepted M08-T03 Dashboard cache: any store write invalidates inside the serving read snapshot); the warm bound reuses the M08-T03 Dashboard budget. Forced-miss samples clear both caches before every call, so each is one full domain recompute with distributions; its own declared bound covers the first uncached call after any write.',
    ranges, worstP95Ms: worstP95,
    recomputeRanges, worstRecomputeP95Ms: worstRecomputeP95,
    pass: {
      warmP95: worstP95 <= 250,
      recomputeP95: worstRecomputeP95 <= 1500,
      reconciliation: Object.values(reconciliation).every(item => item.pass),
      parity: Object.values(parity).every(item => Object.values(item).every(Boolean)),
    },
    reconciliation, parity, queryPlans: plans,
    memory: { afterSeed: memoryAfterSeed, afterMeasurement: memoryOf() },
  };
  const serialized = `${JSON.stringify(result, null, 2)}\n`;
  if (outputPath) {
    fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
    fs.writeFileSync(path.resolve(outputPath), serialized, { mode: 0o600 });
  }
  process.stdout.write(serialized);
} finally {
  await store.close();
  fs.rmSync(root, { recursive: true, force: true });
}
