import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createT03ManagementHandlers } from '../src/management/domains/t03.mjs';
import { AccountPseudonymizer } from '../src/observability/events.mjs';
import { RequestManagementQuery } from '../src/observability/management-query.mjs';
import { MigrationManagementQuery } from '../src/recovery/management-query.mjs';
import { SessionManagementQuery } from '../src/sessions/management-query.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const id = suffix => `00000000-0000-4000-8000-${suffix.toString(16).padStart(12, '0')}`;
const at = '2026-07-18T05:00:00.000Z';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'grok-pool-m10-t03-'));
  const store = await Phase2Store.open({ dataDir: root, now: () => new Date(at) });
  t.after(async () => { await store.close(); await fs.rm(root, { recursive: true, force: true }); });
  const accountA = store.createAccount({ id: id(1), upstreamIdentityHash: 'a'.repeat(64), authorizationState: 'authorized', at });
  const accountB = store.createAccount({ id: id(2), upstreamIdentityHash: 'b'.repeat(64), authorizationState: 'authorized', at });
  store.createConversation({ id: id(10), clientId: id(11), contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'portable', at });
  store.bindConversation({ conversationId: id(10), accountId: accountA.id, at });
  store.createTurn({ id: id(12), conversationId: id(10), operation: 'new', contextQuality: 'complete-cumulative-text-no-compaction', at });
  for (const [requestId, attemptId] of [[id(20), id(30)], [id(21), id(31)]]) {
    store.createRequest({ id: requestId, turnId: id(12), routeClass: 'model', at });
    store.createAttempt({ id: attemptId, requestId, accountId: accountA.id, ordinal: 1, outputBoundary: 'no-output', sideEffectState: 'none', at });
  }
  store.ingestEvent({ eventId: id(40), eventType: 'runtime.request.admitted', requestId: id(20), turnId: id(12), attemptId: id(30), sequence: 0, observedAt: at, payload: { producer: 'M01', data: { routeClass: 'model' } } });
  store.proposeMigration({ id: id(50), conversationId: id(10), turnId: id(12), sourceAccountId: accountA.id, targetAccountId: accountB.id, reasonCode: 'synthetic-safe-recovery', contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'portable', at });
  const pseudonymizer = new AccountPseudonymizer('m10-t03-pseudonym-key-32-bytes');
  const cursorKey = 'm10-t03-cursor-key-with-32-bytes';
  return {
    store, accountA, accountB,
    requests: new RequestManagementQuery({ store, cursorKey, pseudonymizer, now: () => new Date(at) }),
    sessions: new SessionManagementQuery({ store, cursorKey, pseudonymizer, now: () => new Date(at) }),
    migrations: new MigrationManagementQuery({ store, cursorKey, pseudonymizer, now: () => new Date(at) }),
  };
}

test('request pages use a stable row snapshot and exclude later concurrent inserts', async t => {
  const fx = await fixture(t);
  const first = fx.requests.page({ limit: 1 });
  assert.equal(first.items.length, 1); assert.ok(first.nextCursor);
  fx.store.createRequest({ id: id(22), turnId: id(12), routeClass: 'model', at });
  const second = fx.requests.page({ limit: 1, cursor: first.nextCursor });
  assert.equal(second.items.length, 1); assert.equal(second.items[0].id, id(21)); assert.equal(second.nextCursor, null);
  const fresh = fx.requests.page({ limit: 10 });
  assert.deepEqual(fresh.items.map(item => item.id), [id(20), id(21), id(22)]);
});

test('request detail timeline and export remain causal, bounded, and account-private', async t => {
  const fx = await fixture(t);
  const detail = fx.requests.detail(id(20));
  assert.equal(detail.attempts[0].ordinal, 1); assert.equal(detail.timeline[0].sequence, 0);
  const serialized = JSON.stringify(detail);
  assert.equal(serialized.includes(fx.accountA.id), false); assert.match(detail.attempts[0].account, /^acct-[0-9a-f]{16}$/);
  const exported = fx.requests.exportJsonl();
  assert.equal(exported.count, 2); assert.equal(exported.contentType, 'application/x-ndjson');
  assert.equal(exported.body.includes(fx.accountA.id), false);
});

test('session and migration management views omit identity mappings and raw account identifiers', async t => {
  const fx = await fixture(t);
  const sessionPage = fx.sessions.page({ limit: 10 }); const session = fx.sessions.detail(id(10));
  assert.equal(sessionPage.items.length, 1); assert.equal('mappings' in session, false);
  assert.equal(JSON.stringify(session).includes(fx.accountA.id), false);
  const migrationPage = fx.migrations.page({ limit: 10 }); const migration = fx.migrations.detail(id(50));
  assert.equal(migrationPage.items.length, 1); assert.equal(migration.history[0].to, 'proposed');
  assert.equal(JSON.stringify(migration).includes(fx.accountA.id), false);
  assert.match(migration.sourceAccount, /^acct-[0-9a-f]{16}$/);
});

test('T03 HTTP handler adapters delegate to owning query services without repository access', async t => {
  const fx = await fixture(t);
  const accounting = {
    page: input => ({ items: [], snapshotId: 'usage:0', nextCursor: null, input }),
    analytics: input => ({ series: [], quality: 'unknown', input }),
    quotaHistory: input => ({ items: [], quality: 'unknown', input }),
  };
  const handlers = createT03ManagementHandlers({ requests: fx.requests, sessions: fx.sessions, migrations: fx.migrations, accounting });
  const listed = await handlers.listRequests({ url: new URL('http://local/requests?limit=1') });
  assert.equal(listed.body.items.length, 1);
  const request = await handlers.getRequest({ pathParameters: { requestId: id(20) } });
  assert.equal(request.body.id, id(20));
  const exported = await handlers.exportRequests({ url: new URL('http://local/requests') });
  assert.equal(exported.rawBody, true); assert.equal(exported.contentType, 'application/x-ndjson');
  const analytics = await handlers.getUsageAnalytics({ url: new URL('http://local/usage/analytics?groupBy=model') });
  assert.equal(analytics.body.quality, 'unknown');
});
