import assert from 'node:assert/strict';
import test from 'node:test';

import { compatibilityResult, forwardingContract, migrationDecision, MigrationTransactionModel, normalizeFailure, OAuthLifecycleModel, RotatingCredentialModel, SessionIdentityModel, UsageLedger } from '../src/discovery/contracts.mjs';
import { standardScenarios, startMockUpstream } from '../src/evidence/mock-upstream.mjs';

test('M02-E02 exercises success, status classes, malformed, partial, tool, terminal, and cancellation boundaries', async () => {
  const server = await startMockUpstream(standardScenarios);
  try {
    const success = await (await fetch(`${server.origin}/?scenario=success`)).text();
    assert.match(success, /\[DONE\]/);
    for (const [scenario, status] of [['badRequest', 400], ['unauthorized', 401], ['ownership', 403], ['selectedStatus', 429], ['serverError', 500]]) {
      assert.equal((await fetch(`${server.origin}/?scenario=${scenario}`)).status, status);
    }
    assert.match(await (await fetch(`${server.origin}/?scenario=malformed`)).text(), /broken-json/);
    await assert.rejects((await fetch(`${server.origin}/?scenario=partialDisconnect`)).text());
    await assert.rejects((await fetch(`${server.origin}/?scenario=toolDisconnect`)).text());
    const terminal = await (await fetch(`${server.origin}/?scenario=terminalDuplicate`)).text();
    assert.equal((terminal.match(/response.completed/g) ?? []).length, 2);
    const controller = new AbortController();
    const delayed = fetch(`${server.origin}/?scenario=delayed`, { signal: controller.signal }).then(r => r.text());
    setTimeout(() => controller.abort(), 20);
    await assert.rejects(delayed, error => error.name === 'AbortError');
    await new Promise(resolve => setTimeout(resolve, 280));
  } finally { await server.close(); }
  assert.ok(server.observations.get('delayed').aborted >= 1);
});

test('M02-E02 normalizes failure and output boundaries without treating ambiguous 429 as exhaustion', () => {
  assert.deepEqual(normalizeFailure({ status: 401 }), { class: 'authorization', boundary: 'no-output' });
  assert.deepEqual(normalizeFailure({ status: 429 }), { class: 'rate-limit-or-exhaustion', boundary: 'no-output' });
  assert.equal(normalizeFailure({ status: 500, outputBytes: 3 }).boundary, 'partial-output');
  assert.equal(normalizeFailure({ toolEvent: true }).boundary, 'side-effect');
  assert.equal(normalizeFailure({ malformed: true }).class, 'protocol');
});

test('M02-E03 removes credentials and hop-by-hop fields and makes versions explicit', () => {
  const result = forwardingContract({ Authorization: 'synthetic', Cookie: 'synthetic', Connection: 'keep-alive', 'Content-Length': '3', 'X-XAI-Token-Auth': 'synthetic', 'X-Extension': 'safe' });
  assert.deepEqual(result.forwarded, { 'x-extension': 'safe' });
  assert.deepEqual(result.replacements, ['authorization', 'x-xai-token-auth']);
  assert.deepEqual(compatibilityResult('0.2.93'), { result: 'supported', action: 'allow' });
  assert.equal(compatibilityResult('9.9.9').result, 'unsupported');
  assert.equal(compatibilityResult(null).result, 'inconclusive');
});

test('M03-E01 serializes concurrent rotation and models revocation without storing values', async () => {
  const model = new RotatingCredentialModel();
  let calls = 0;
  const operation = async generation => { calls += 1; return { rotated: generation === 0 }; };
  const [a, b] = await Promise.all([model.refresh(operation), model.refresh(operation)]);
  assert.deepEqual(a, b);
  assert.equal(calls, 1);
  assert.deepEqual(model.state, { generation: 1, valid: true });
  model.revoke();
  await assert.rejects(model.refresh(operation), /authorization-invalid/);
});

test('M03-E01 rejects callback misuse and deduplicates reauthorization in the controlled fixture', () => {
  const oauth = new OAuthLifecycleModel();
  assert.equal(oauth.callback({ state: 'unknown', identity: 'account-a' }), 'invalid-state');
  oauth.begin('denied');
  assert.equal(oauth.callback({ state: 'denied', denied: true }), 'denied');
  oauth.begin('valid');
  assert.equal(oauth.callback({ state: 'valid', identity: 'account-a' }), 'authorized');
  assert.equal(oauth.callback({ state: 'valid', identity: 'account-a' }), 'invalid-state');
  oauth.begin('reauth');
  assert.equal(oauth.callback({ state: 'reauth', identity: 'account-a' }), 'reauthorized');
  assert.equal(oauth.accountCount, 1);
});

test('M05-E01 preserves distinct identities, forks, ownership, duplicates, and restart state', () => {
  const sessions = new SessionIdentityModel();
  assert.equal(sessions.create('a', 'account-a'), 'created');
  assert.equal(sessions.create('b', 'account-a'), 'created');
  assert.equal(sessions.create('a', 'account-a'), 'duplicate');
  assert.equal(sessions.create('fork', 'account-a', 'a'), 'forked');
  assert.equal(sessions.continue('a', 'account-a'), 'continued');
  assert.equal(sessions.continue('a', 'account-b'), 'ownership-mismatch');
  const restored = SessionIdentityModel.restore(sessions.snapshot());
  assert.equal(restored.continue('fork', 'account-a'), 'continued');
});

test('M07-E01 reconciles attempts exactly once and preserves unknown usage', () => {
  const ledger = new UsageLedger();
  assert.equal(ledger.record({ attemptId: 'a', input: 10, output: 2 }), true);
  assert.equal(ledger.record({ attemptId: 'a', input: 10, output: 2 }), false);
  assert.equal(ledger.record({ attemptId: 'b', input: null, output: null }), true);
  assert.deepEqual(ledger.summarize(), { attempts: 2, input: 10, output: 2, unknown: 1 });
});

test('M06-E01 never defaults unsafe replay to automatic', () => {
  assert.equal(migrationDecision({ contextComplete: true, replaySafe: true }), 'automatic');
  assert.equal(migrationDecision({ contextComplete: true, replaySafe: false }), 'conditional');
  assert.equal(migrationDecision({ outputBytes: 1, contextComplete: true, replaySafe: true }), 'terminal');
  assert.equal(migrationDecision({ toolEvent: true, contextComplete: true, replaySafe: true }), 'manual-action');
  assert.equal(migrationDecision({}), 'inconclusive');
});

test('M06-E01 migration interruption always recovers to truthful source binding before commit', () => {
  for (const crashAt of ['proposed', 'reconstructing', 'ready']) {
    const transaction = new MigrationTransactionModel();
    transaction.advance('proposed');
    if (crashAt !== 'proposed') transaction.advance('reconstructing');
    if (crashAt === 'ready') transaction.advance('ready');
    assert.equal(transaction.recover(), 'source-bound');
  }
  const committed = new MigrationTransactionModel();
  committed.advance('proposed'); committed.advance('reconstructing'); committed.advance('ready'); committed.advance('committed');
  assert.equal(committed.recover(), 'committed');
});
