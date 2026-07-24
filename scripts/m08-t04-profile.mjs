import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

// Temporary stage profiler for the M08-T04 scale miss: reuse the measure dataset shape at
// 100k/300k rows and time each store read of one 30d report call in isolation.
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

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm08-t04-profile-'));
fs.chmodSync(root, 0o700);
const { Phase2Store } = await import('../src/storage/store.mjs');
const store = await Phase2Store.open({ dataDir: root, now: () => new Date(T0) });
try {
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

  const from = new Date(FROM).toISOString(); const to = new Date(T0).toISOString();
  const time = (label, fn, runs = 5) => {
    fn();
    const samples = [];
    for (let i = 0; i < runs; i += 1) { const s = performance.now(); fn(); samples.push(performance.now() - s); }
    console.log(`${label}: min=${Math.min(...samples).toFixed(1)}ms`);
  };
  time('windowStats', () => store.operationalRequestWindowStats({ from, to, bucketSeconds: 86_400 }));
  time('latencyRank', () => store.operationalLatencyAtRank({ from, to, rank: 30000 }));
  time('errorClasses', () => store.operationalErrorClasses({ from, to }));
  time('activeAccounts', () => store.operationalActiveAccounts({ from, to }));
  time('accountDistribution', () => store.operationalAccountDistribution({ from, to }));
  time('modelDistribution', () => store.operationalModelDistribution({ from, to }));
  time('unattributedModel', () => store.operationalUnattributedModelRequests({ from, to }));
  time('sessionDistribution', () => store.operationalSessionDistribution({ from, to }));
  time('routeClassDistribution', () => store.operationalRouteClassDistribution({ from, to }));
  console.log('plan account:', raw.prepare('EXPLAIN QUERY PLAN SELECT a.account_id,count(DISTINCT r.id),count(a.id) FROM requests r LEFT JOIN attempts a ON a.request_id=r.id WHERE r.received_at>=? AND r.received_at<? GROUP BY a.account_id').all(from, to).map(r => r.detail).join(' | '));
  console.log('plan model:', raw.prepare('EXPLAIN QUERY PLAN SELECT u.model_id,count(DISTINCT u.request_id) FROM usage_observations u JOIN requests r ON r.id=u.request_id WHERE r.received_at>=? AND r.received_at<? AND NOT EXISTS (SELECT 1 FROM usage_observations c WHERE c.correction_of_id=u.id) GROUP BY u.model_id').all(from, to).map(r => r.detail).join(' | '));
  console.log('plan unattributed:', raw.prepare('EXPLAIN QUERY PLAN SELECT count(*) FROM requests r WHERE r.received_at>=? AND r.received_at<? AND NOT EXISTS (SELECT 1 FROM usage_observations u WHERE u.request_id=r.id AND NOT EXISTS (SELECT 1 FROM usage_observations c WHERE c.correction_of_id=u.id))').all(from, to).map(r => r.detail).join(' | '));
  console.log('plan session:', raw.prepare('EXPLAIN QUERY PLAN SELECT t.conversation_id,count(*) FROM requests r JOIN turns t ON t.id=r.turn_id WHERE r.received_at>=? AND r.received_at<? GROUP BY t.conversation_id').all(from, to).map(r => r.detail).join(' | '));
} finally {
  await store.close();
  fs.rmSync(root, { recursive: true, force: true });
}
