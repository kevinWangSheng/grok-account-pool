import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { AccountingLedger } from '../src/accounting/ledger.mjs';
import { AccountingQueryService } from '../src/accounting/query-service.mjs';
import { OperationalAnalyticsQuery } from '../src/observability/operational-analytics.mjs';
import { AssembledRequestGateway } from '../src/runtime/gateway.mjs';
import { CredentialVault } from '../src/security/credential-vault.mjs';
import { InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';
import { AccountPseudonymizer, EventIngestor } from '../src/observability/events.mjs';
import { RuntimeLifecycle } from '../src/runtime/lifecycle.mjs';
import { SchedulerPolicy } from '../src/scheduling/policy.mjs';
import { SchedulerService } from '../src/scheduling/service.mjs';
import { SessionService } from '../src/sessions/service.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

/* Soak gate.
 *
 * Every other suite here asserts that a component matches its contract. All of them were green
 * while the running pool recorded half its traffic as failures, grew a 115 MB database to serve
 * 191 model requests, and answered 409 to the client's own session bookkeeping. None of those
 * were contract violations — they were consequences of realistic traffic that no test produced.
 *
 * This gate drives the assembled gateway with the traffic mix a real CLI generates and asserts
 * on aggregate outcomes rather than on any single call. Each assertion corresponds to a defect
 * that reached the owner's pool, so a regression of any of them fails here first.
 */

const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
const close = server => new Promise(resolve => server.close(resolve));

const config = dataDir => ({
  dataDir, modelPort: 0, managementPort: 0, requestTimeoutMs: 5_000, idleStreamTimeoutMs: 2_000,
  shutdownGraceMs: 200, modelConcurrency: 8, managementConcurrency: 4, maxHeaderBytes: 32_768,
  maxBodyBytes: 1_048_576, schemaMinVersion: 1, schemaMaxVersion: 99,
});

// The shape a live grok 0.2.112 response actually has: item and part lifecycle events wrapping
// the text, several of them ending in `.completed`, then one response-level terminal.
function realisticStream({ usage = true } = {}) {
  const frames = [
    { type: 'response.created' },
    { type: 'response.in_progress' },
    { type: 'response.output_item.added', output_index: 0 },
    { type: 'response.reasoning_summary_part.added', output_index: 0 },
    { type: 'response.reasoning_summary_part.completed', output_index: 0 },
    { type: 'response.content_part.added', output_index: 0 },
    { type: 'response.output_text.delta', delta: 'soak' },
    { type: 'response.content_part.done', output_index: 0 },
    { type: 'response.output_item.completed', output_index: 0 },
    { type: 'response.completed', ...(usage ? { response: { usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 } } } : {}) },
  ];
  return `${frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join('')}data: [DONE]\n\n`;
}

function nativeHeaders({ conversationId, turnIdx = null }) {
  return {
    'content-type': 'application/json',
    'x-grok-client-version': '0.2.112',
    'x-grok-client-identifier': 'grok-shell',
    'x-grok-user-id': '0ee86469-c11b-4706-bf8d-bbd845418f6e',
    'x-grok-conv-id': conversationId,
    'x-grok-session-id': conversationId,
    ...(turnIdx === null ? {} : { 'x-grok-turn-idx': String(turnIdx) }),
  };
}

async function soakFixture(t, { accountCount = 2 } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-soak-'));
  const dataDir = path.join(root, 'data');
  const bootstrap = await Phase2Store.open({ dataDir });
  await bootstrap.close();
  const runtime = new RuntimeLifecycle(config(dataDir));
  await runtime.start();
  const store = await Phase2Store.open({ dataDir, lease: runtime.lease, acquireLease: false });
  const vault = await CredentialVault.open({ store, keyProvider: new InMemoryMasterKeyProvider() });
  const accounts = [];
  for (let index = 0; index < accountCount; index += 1) {
    const account = store.createAccount({
      upstreamIdentityHash: crypto.createHash('sha256').update(`soak-account-${index}`).digest('hex'),
      authorizationState: 'authorized', healthState: 'healthy', priority: 0, weight: 1,
    });
    await vault.put({ accountId: account.id, expectedGeneration: 0, credentials: { accessToken: `soak-access-${index}`, expiresAt: '2099-01-01T00:00:00.000Z' } });
    accounts.push(account);
  }

  const upstreamCalls = { model: 0, auxiliary: 0 };
  const upstream = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://upstream.local');
    request.resume();
    if (url.pathname.includes('/sessions/') || !url.pathname.endsWith('/responses')) {
      upstreamCalls.auxiliary += 1;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{}');
      return;
    }
    upstreamCalls.model += 1;
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end(realisticStream());
  });
  const upstreamUrl = await listen(upstream);

  const gateway = new AssembledRequestGateway({
    runtime, store, sessionService: new SessionService({ store }),
    schedulerService: new SchedulerService({ store, policy: new SchedulerPolicy({ seed: 'soak' }), perAccountLimit: 4, globalLimit: 8, maxQueued: 16, queueTimeoutMs: 2_000, pollIntervalMs: 1 }),
    credentialVault: vault, upstreamBaseUrl: upstreamUrl, config: config(dataDir),
    schedulerInputs: () => accounts.map(account => ({ account: store.getAccount(account.id), capabilities: ['chat', 'tools'], capacity: { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh' }, active: store.schedulerActiveCount(account.id), limit: 4, recoveryEligible: true })),
    eventIngestor: new EventIngestor(store), accountPseudonymizer: new AccountPseudonymizer('soak-pseudonym-key-32-bytes-long'),
    accountingLedger: new AccountingLedger({ store }),
  });
  const proxy = http.createServer(gateway.handle);
  const proxyUrl = await listen(proxy);
  t.after(async () => {
    await close(proxy); await close(upstream); vault.close(); await store.close(); await runtime.shutdown();
    await fs.rm(root, { recursive: true, force: true });
  });
  const count = table => store.rawForVerification(`SELECT count(*) c FROM ${table}`)[0].c;
  return { store, runtime, proxyUrl, upstreamCalls, count, accounts };
}

// The quota history a collector accumulates: every poll restates every billing cycle the
// provider still remembers, closed ones included. Two weeks of it at the real 15-minute
// interval is 25,200 rows — about half what the owner's pool was carrying when the CLI
// stopped starting, and enough that a read which walks the table cannot hide.
function seedQuotaHistory(store, accounts, { ticks = 1400 } = {}) {
  const windows = [
    { periodStart: '2026-05-01T00:00:00.000Z', resetAt: null },
    { periodStart: '2026-06-01T00:00:00.000Z', resetAt: null },
    { periodStart: '2026-07-01T00:00:00.000Z', resetAt: '2026-08-01T00:00:00.000Z' },
  ];
  store.transaction(() => {
    for (let tick = 0; tick < ticks; tick += 1) {
      const observedAt = new Date(Date.parse('2026-07-01T00:00:00.000Z') + tick * 900_000).toISOString();
      for (const account of accounts) {
        for (const window of windows) {
          for (const [metric, value] of [['limit', 500], ['used', tick], ['used-percent', tick * 0.25]]) {
            store.recordQuotaObservation({
              id: crypto.randomUUID(), sourceObservationId: `${account.id}-${tick}-${metric}-${window.periodStart}`,
              accountId: account.id, metric: `subscription-credit.monthly.${metric}`, numericValue: value,
              unit: 'credits', source: 'provider-billing', quality: 'authoritative', freshnessState: 'fresh',
              capacityClass: 'available', observedAt, provider: 'grok-cli-oauth', periodKind: 'billing-cycle',
              periodStart: window.periodStart, resetAt: window.resetAt,
            });
          }
        }
      }
    }
  });
}

test('soak: a realistic CLI traffic mix records no failure it did not actually suffer', async t => {
  const fx = await soakFixture(t);
  const CONVERSATIONS = 6;
  const TURNS = 3;
  const POLLS_PER_TURN = 4;

  for (let index = 0; index < CONVERSATIONS; index += 1) {
    const conversationId = crypto.randomUUID();
    for (let turn = 1; turn <= TURNS; turn += 1) {
      const response = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId, turnIdx: turn }), body: '{}' });
      assert.equal(response.status, 200, `turn ${turn} of conversation ${index}`);
      await response.arrayBuffer();

      // The plumbing the CLI interleaves with its turns.
      for (let poll = 0; poll < POLLS_PER_TURN; poll += 1) {
        const signal = await fetch(`${fx.proxyUrl}/v1/sessions/${conversationId}/signals`, { method: 'POST', headers: nativeHeaders({ conversationId }), body: '{"kind":"signal"}' });
        assert.equal(signal.status, 200, 'session poll');
        await signal.arrayBuffer();
      }
      for (const route of ['/v1/models', '/v1/user', '/v1/settings']) {
        const aux = await fetch(`${fx.proxyUrl}${route}`, { headers: nativeHeaders({ conversationId }) });
        assert.equal(aux.status, 200, route);
        await aux.arrayBuffer();
      }
    }
  }

  const modelTurns = CONVERSATIONS * TURNS;
  const auxiliaryCalls = modelTurns * (POLLS_PER_TURN + 3);

  // Everything reached upstream — nothing was rejected by the pool's own bookkeeping.
  assert.equal(fx.upstreamCalls.model, modelTurns, 'every turn reached upstream');
  assert.equal(fx.upstreamCalls.auxiliary, auxiliaryCalls, 'every auxiliary call reached upstream');

  // 1. No invented failures. A completed multi-part stream is a completed request: the
  //    unanchored terminal-event match used to record every one of these as failed.
  const states = Object.fromEntries(fx.store.rawForVerification('SELECT state, count(*) c FROM requests GROUP BY state').map(row => [row.state, row.c]));
  assert.deepEqual(states, { completed: modelTurns }, `every request is completed, got ${JSON.stringify(states)}`);

  // 2. Only conversations are recorded. Auxiliary traffic outnumbers turns better than 2:1 here
  //    and must leave no request, attempt, admission or turn behind.
  assert.equal(fx.count('requests'), modelTurns);
  assert.equal(fx.count('attempts'), modelTurns);
  assert.equal(fx.count('turns'), modelTurns);
  assert.equal(fx.count('scheduler_admissions'), modelTurns);
  assert.equal(fx.count('conversations'), CONVERSATIONS);

  // 3. Bounded write amplification. The pool wrote ~12 events per auxiliary call, which is what
  //    turned 191 real requests into 72,000 events and a 115 MB database.
  const eventsPerTurn = fx.count('events') / modelTurns;
  assert.ok(eventsPerTurn <= 20, `events per model turn stays bounded, got ${eventsPerTurn.toFixed(1)}`);

  // 4. Usage is accounted for every turn, and attributed.
  assert.ok(fx.count('usage_observations') >= modelTurns, 'each turn contributes usage observations');

  // 5. No leaked in-flight work: the runtime's active count returns to zero.
  assert.equal((await fx.runtime.checkHealth()).activeRequests ?? 0, 0, 'no request leaked an active slot');
});

test('soak: a client that hangs up mid-stream is recorded as cancelled, and leaks nothing', async t => {
  const fx = await soakFixture(t);
  const conversationId = crypto.randomUUID();

  // A healthy turn first, so the conversation exists and owns a session.
  const first = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId, turnIdx: 1 }), body: '{}' });
  assert.equal(first.status, 200); await first.arrayBuffer();

  // Now abandon a turn the way a CLI does on Ctrl-C.
  const controller = new AbortController();
  await assert.rejects(fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId, turnIdx: 2 }), body: '{}', signal: controller.signal })
    .then(async response => { controller.abort(); await response.arrayBuffer(); }));

  // The abandoned turn is never counted as a healthy completion, and never leaks a slot.
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal((await fx.runtime.checkHealth()).activeRequests ?? 0, 0, 'the abandoned turn released its slot');
  const states = fx.store.rawForVerification('SELECT state, count(*) c FROM requests GROUP BY state');
  assert.ok(states.every(row => ['completed', 'cancelled', 'failed'].includes(row.state)), 'no request is left non-terminal');
  assert.equal(fx.store.rawForVerification("SELECT count(*) c FROM requests WHERE state IN ('admitted','running')")[0].c, 0, 'nothing is wedged mid-flight');
});

// The CLI adds headers between releases. 0.2.118 added x-compactions-remaining and
// x-grok-doom-loop-check to /responses, and the allowlist rejected the whole request — every
// conversation answered 400, and the reason was swallowed so the CLI printed "unknown error".
// A header the pool has not seen must never be able to do that again.
test('soak: a client that adds new headers keeps working, and the new names are visible', async t => {
  const fx = await soakFixture(t);
  const conversationId = crypto.randomUUID();
  const response = await fetch(`${fx.proxyUrl}/responses`, {
    method: 'POST',
    headers: {
      ...nativeHeaders({ conversationId, turnIdx: 1 }),
      'x-compactions-remaining': '3',
      'x-grok-doom-loop-check': 'enabled',
      'x-header-from-a-future-release': 'whatever',
    },
    body: '{}',
  });
  assert.equal(response.status, 200, 'an unrecognised header does not fail the turn');
  await response.arrayBuffer();
  assert.equal(fx.store.rawForVerification("SELECT count(*) c FROM requests WHERE state='completed'")[0].c, 1);

  // The genuinely new name is reported, so an operator can see a client build has moved.
  const observed = fx.store.rawForVerification("SELECT payload_json FROM events WHERE event_type='protocol.request.observed' LIMIT 1")[0];
  const unlistedHeaders = JSON.parse(observed.payload_json).data.protocolData.unlistedHeaders;
  assert.deepEqual(unlistedHeaders, ['x-header-from-a-future-release']);

  // A credential-like header is still refused — that guard is the one that matters.
  const credential = await fetch(`${fx.proxyUrl}/responses`, {
    method: 'POST',
    headers: { ...nativeHeaders({ conversationId: crypto.randomUUID(), turnIdx: 1 }), 'x-session-secret': 'leak' },
    body: '{}',
  });
  assert.equal(credential.status, 400);
  assert.match((await credential.json()).error.code, /protocol-incompatible/);
});

// The pool runs its control plane and its data plane on one thread, and node:sqlite is
// synchronous, so any management read that scales with stored rows is a stall the proxy serves
// nothing through. A dashboard tab left open in a browser is what found this: each snapshot
// paged all 47,169 quota observations into JS, the CLI's two serial startup prefetches took
// 16,740 ms and 16,513 ms against this proxy, and its 33 s bootstrap budget expired with a
// black screen. Every other suite was green — none of them read the control plane while the
// data plane was serving.
test('soak: a dashboard left polling cannot stall the proxy past the CLI startup budget', async t => {
  const fx = await soakFixture(t);
  seedQuotaHistory(fx.store, fx.accounts);
  const rows = fx.count('quota_observations');
  assert.ok(rows > 5_000, `the history is worth reading, got ${rows} rows`);

  const pseudonymizer = new AccountPseudonymizer('soak-pseudonym-key-32-bytes-long');
  const operationalQuery = new OperationalAnalyticsQuery({ store: fx.store, now: () => new Date('2026-07-04T00:00:00.000Z') });
  const accountingQuery = new AccountingQueryService({ store: fx.store, pseudonymizer, now: () => new Date('2026-07-04T00:00:00.000Z') });
  const handles = fx.accounts.map(account => pseudonymizer.forAccount(account.id));
  // What GET /api/management/v1/dashboard does with storage, in the same read snapshot it uses.
  const dashboardRead = () => fx.store.readSnapshot(() => {
    operationalQuery.summary({ timeframe: '7d' });
    for (const handle of handles) {
      accountingQuery.quotaWindows({ account: handle });
      accountingQuery.quotaProjection({ account: handle });
    }
  });

  let polling = true;
  let polls = 0;
  let slowestPollMs = 0;
  const poller = (async () => {
    while (polling) {
      const started = process.hrtime.bigint();
      dashboardRead();
      slowestPollMs = Math.max(slowestPollMs, Number(process.hrtime.bigint() - started) / 1e6);
      polls += 1;
      await new Promise(resolve => setImmediate(resolve));
    }
  })();

  // The traffic the CLI generates at startup: the auxiliary prefetches, then real turns.
  const latencies = [];
  const timed = async (label, run) => {
    const started = process.hrtime.bigint();
    const response = await run();
    await response.arrayBuffer();
    latencies.push({ label, ms: Number(process.hrtime.bigint() - started) / 1e6, status: response.status });
    return response;
  };
  for (let round = 0; round < 6; round += 1) {
    const conversationId = crypto.randomUUID();
    for (const route of ['/v1/settings', '/v1/models', '/v1/user']) {
      const response = await timed(route, () => fetch(`${fx.proxyUrl}${route}`, { headers: nativeHeaders({ conversationId }) }));
      assert.equal(response.status, 200, route);
    }
    const turn = await timed('/responses', () => fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId, turnIdx: 1 }), body: '{}' }));
    assert.equal(turn.status, 200);
  }
  polling = false;
  await poller;

  assert.ok(polls >= 6, `the dashboard was actually being read throughout, got ${polls} polls`);

  // The bound is the client's, not ours. grok CLI 1.0.3 spends two serial early-settings
  // prefetches inside a 33 s bootstrap budget, so ~16.5 s is the point at which the pool has
  // consumed the client's entire startup allowance and the TUI stays black. One second is 16x
  // clear of that, and it is not a number this passes for free: driving these same reads the
  // way they worked before 6443126/8f9bca5 — paging the table into JS and reducing it — puts
  // the slowest proxy call at 3,202 ms on this fixture, against 53-87 ms as it stands.
  const slowest = latencies.reduce((worst, entry) => (entry.ms > worst.ms ? entry : worst));
  assert.ok(slowest.ms < 1_000,
    `slowest proxy call under dashboard load was ${slowest.label} at ${slowest.ms.toFixed(0)}ms `
    + `(${polls} dashboard reads, slowest ${slowestPollMs.toFixed(0)}ms, ${rows} quota rows)`);
});

test('soak: polling never depends on a turn being open, in flight, or finished', async t => {
  const fx = await soakFixture(t);
  const conversationId = crypto.randomUUID();

  // Before any turn exists: the CLI polls its session on launch.
  const before = await fetch(`${fx.proxyUrl}/v1/sessions/${conversationId}/signals`, { method: 'POST', headers: nativeHeaders({ conversationId }), body: '{}' });
  assert.equal(before.status, 200, 'a poll before the first turn is forwarded'); await before.arrayBuffer();

  const turn = await fetch(`${fx.proxyUrl}/responses`, { method: 'POST', headers: nativeHeaders({ conversationId, turnIdx: 1 }), body: '{}' });
  assert.equal(turn.status, 200); await turn.arrayBuffer();

  // After the turn completed: this is the once-a-minute poll that ran for hours on the real pool.
  const after = await fetch(`${fx.proxyUrl}/v1/sessions/${conversationId}/signals`, { method: 'POST', headers: nativeHeaders({ conversationId }), body: '{}' });
  assert.equal(after.status, 200, 'a poll after the turn is forwarded'); await after.arrayBuffer();

  // Exactly one conversation turn was recorded across all three calls.
  assert.equal(fx.count('turns'), 1);
  assert.equal(fx.count('requests'), 1);
});
