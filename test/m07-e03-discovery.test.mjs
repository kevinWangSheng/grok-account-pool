import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const script = new URL('../scripts/m07-e03-clean-billing-discovery.mjs', import.meta.url);
const tempRoots = new Set();
const LIVE_ACK = 'I-AUTHORIZE-CLEAN-READONLY-PROBE-2026-07-21';

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm07-e03-test-'));
  tempRoots.add(root);
  return root;
}

afterEach(() => {
  for (const root of tempRoots) fs.rmSync(root, { recursive: true, force: true });
  tempRoots.clear();
});

function offlineEnv(evidenceDir, extra = {}) {
  const env = {
    ...process.env,
    M07_E03_EVIDENCE_DIR: evidenceDir,
    GROK_POOL_DATA_DIR: path.join(path.dirname(evidenceDir), 'must-not-open-data'),
    GROK_POOL_UPSTREAM: 'http://127.0.0.1:1/v1',
  };
  delete env.M07_E03_LIVE_ACK;
  return { ...env, ...extra };
}

function writeJson(filePath, value, mode = 0o600) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, { mode });
  fs.chmodSync(filePath, mode);
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

test('M07-E03 dry run has zero credential/network access and only the fixed four-route plan', async () => {
  const root = tempRoot();
  const evidenceDir = path.join(root, 'private-e03');
  const execution = await run(process.execPath, [script.pathname], { env: offlineEnv(evidenceDir) });
  const report = JSON.parse(execution.stdout);

  assert.equal(report.taskId, 'M07-E03');
  assert.equal(report.mode, 'dry-run');
  assert.equal(report.upstreamRequestsSent, 0);
  assert.equal(report.credentialAccesses, 0);
  assert.equal(fs.existsSync(evidenceDir), false);
  assert.equal(fs.existsSync(path.join(root, 'must-not-open-data')), false);
  assert.deepEqual(report.requestPlan.map(item => [item.method, item.pathAndQuery, item.maxAttempts]), [
    ['GET', '/billing?format=credits', 1],
    ['GET', '/billing', 1],
    ['GET', '/user?include=subscription', 1],
    ['POST', '/responses', 1],
  ]);
  assert.deepEqual(report.requestPlan.at(-1).bodyBoundary, { store: false, max_output_tokens: 16 });
});

test('M07-E03 requires both exact live gates and forbids a live acknowledgement in offline modes', async () => {
  const root = tempRoot();
  const evidenceDir = path.join(root, 'private-e03');
  const env = offlineEnv(evidenceDir);

  await assert.rejects(
    run(process.execPath, [script.pathname, '--live'], { env }),
    error => error.code === 2 && /live mode refused/.test(error.stderr),
  );
  await assert.rejects(
    run(process.execPath, [script.pathname], { env: { ...env, M07_E03_LIVE_ACK: LIVE_ACK } }),
    error => error.code === 2 && /without --live/.test(error.stderr),
  );
  await assert.rejects(
    run(process.execPath, [script.pathname, '--verify-classification'], {
      env: { ...env, M07_E03_LIVE_ACK: LIVE_ACK },
    }),
    error => error.code === 2 && /offline mode/.test(error.stderr),
  );
  assert.equal(fs.existsSync(evidenceDir), false);
  assert.equal(fs.existsSync(path.join(root, 'must-not-open-data')), false);
});

test('M07-E03 rejects a refilled or replay-claimed directory before credential or network access', async () => {
  const root = tempRoot();
  for (const name of ['refilled', 'replay']) {
    const evidenceDir = path.join(root, name);
    fs.mkdirSync(evidenceDir, { mode: 0o700 });
    writeJson(path.join(evidenceDir, name === 'refilled' ? 'unexpected.json' : '.run.lock'), {
      taskId: 'M07-E03',
      runId: 'already-claimed',
    });
    const dataDir = path.join(root, `${name}-must-not-open-data`);
    const env = offlineEnv(evidenceDir, {
      M07_E03_LIVE_ACK: LIVE_ACK,
      GROK_POOL_DATA_DIR: dataDir,
    });
    await assert.rejects(
      run(process.execPath, [script.pathname, '--live'], { env }),
      error => error.code === 2 && /not empty or was already claimed/.test(error.stderr),
    );
    assert.equal(fs.existsSync(dataDir), false, `${name} refusal must occur before store/credential access`);
  }
});

test('M07-E03 classification matrix is deterministic and offline', async () => {
  const root = tempRoot();
  const evidenceDir = path.join(root, 'private-e03');
  const execution = await run(process.execPath, [script.pathname, '--verify-classification'], {
    env: offlineEnv(evidenceDir),
  });
  const report = JSON.parse(execution.stdout);
  assert.equal(report.networkAccess, false);
  assert.equal(report.credentialAccess, false);
  assert.equal(report.pass, true);
  assert.deepEqual(report.cases.map(item => item.name), [
    'ok', 'empty', 'authorization', 'forbidden', 'not-found',
    'rate-limit', 'server', 'malformed', 'timeout', 'network',
  ]);
  assert.ok(report.cases.every(item => item.pass));
  assert.equal(fs.existsSync(evidenceDir), false);
});

function createSyntheticLineage(evidenceDir) {
  const runId = 'e03-synthetic-run-0001';
  const rawDir = path.join(evidenceDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true, mode: 0o700 });
  const fixtures = [
    ['billing-credits', 'GET', '/billing?format=credits', '{"currentPeriod":{"start":"2026-07-14T00:00:00.000Z","end":"2026-07-21T00:00:00.000Z"},"email":"private@example.com"}', {}],
    ['billing', 'GET', '/billing', '{"monthlyLimit":100,"used":25}', {}],
    ['user-subscription', 'GET', '/user?include=subscription', '{"subscriptionTier":"synthetic-private-tier","authorization":"Bearer synthetic-secret"}', {}],
    ['responses-minimal', 'POST', '/responses', '{"usage":{"input_tokens":1,"output_tokens":1},"output":[{"content":"private response value"}]}', { 'x-ratelimit-limit-requests': '100', authorization: 'Bearer synthetic-secret' }],
  ];
  const routes = [];
  for (const [route, method, pathAndQuery, body, headers] of fixtures) {
    const observedAt = `2026-07-21T00:00:0${routes.length}.000Z`;
    writeJson(path.join(rawDir, `${route}.json`), {
      taskId: 'M07-E03',
      runId,
      route,
      method,
      pathAndQuery,
      observedAt,
      outcome: 'http',
      status: 200,
      headers: { 'content-type': 'application/json', ...headers },
      body,
    });
    routes.push({
      route,
      status: 200,
      observedAt,
      bodySha256: sha256(body),
      bodyBytes: Buffer.byteLength(body),
    });
  }
  writeJson(path.join(evidenceDir, 'run.json'), {
    taskId: 'M07-E03',
    runId,
    startedAt: '2026-07-21T00:00:00.000Z',
  });
  writeJson(path.join(evidenceDir, 'request-budget.json'), {
    taskId: 'M07-E03',
    runId,
    credentialPreflightRefreshes: 1,
    attempts: {
      'billing-credits': 1,
      billing: 1,
      'user-subscription': 1,
      'responses-minimal': 1,
    },
    responsesConditionSatisfied: true,
    responsesRequestIssued: true,
  });
  writeJson(path.join(evidenceDir, 'completed.json'), {
    taskId: 'M07-E03',
    runId,
    completedAt: '2026-07-21T00:01:00.000Z',
    routes,
  });
  return { runId, rawDir };
}

test('M07-E03 offline reanalysis proves one lineage and removes raw values', async () => {
  const root = tempRoot();
  const evidenceDir = path.join(root, 'private-e03');
  const fixture = createSyntheticLineage(evidenceDir);
  const execution = await run(process.execPath, [script.pathname, '--reanalyze'], {
    env: offlineEnv(evidenceDir),
  });
  const report = JSON.parse(execution.stdout);

  assert.equal(report.mode, 'offline-reanalysis');
  assert.equal(report.networkAccess, false);
  assert.equal(report.credentialAccess, false);
  assert.equal(report.runId, fixture.runId);
  assert.equal(report.pass, true);
  assert.equal(report.correlations.length, 4);
  assert.ok(report.correlations.every(item => item.runIdMatches && item.statusMatches
    && item.hashMatches && item.bytesMatches && item.observedAtMatches && item.pass));
  assert.deepEqual(report.budget, {
    requiredGetsPresent: true,
    attemptsPass: true,
    credentialPreflightRefreshes: 1,
    conditionalPass: true,
  });
  assert.equal(report.redaction.ok, true);
  assert.doesNotMatch(execution.stdout, /private@example\.com|Bearer synthetic-secret|private response value|synthetic-private-tier/);

  const outputPath = path.join(evidenceDir, 'sanitized-reanalysis', 'verification-report.json');
  assert.equal(fs.statSync(outputPath).mode & 0o777, 0o600);
  const output = fs.readFileSync(outputPath, 'utf8');
  assert.doesNotMatch(output, /private@example\.com|Bearer synthetic-secret|private response value|synthetic-private-tier/);

  const completedPath = path.join(evidenceDir, 'completed.json');
  const completed = JSON.parse(fs.readFileSync(completedPath, 'utf8'));
  completed.routes[0].bodyBytes += 1;
  writeJson(completedPath, completed);
  await assert.rejects(
    run(process.execPath, [script.pathname, '--reanalyze'], { env: offlineEnv(evidenceDir) }),
    error => {
      const mismatch = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
      return error.code === 1
        && mismatch.pass === false
        && mismatch.correlations[0].bytesMatches === false;
    },
  );
  completed.routes[0].bodyBytes -= 1;
  writeJson(completedPath, completed);

  const mismatched = JSON.parse(fs.readFileSync(path.join(fixture.rawDir, 'billing.json'), 'utf8'));
  mismatched.runId = 'second-lineage';
  writeJson(path.join(fixture.rawDir, 'billing.json'), mismatched);
  await assert.rejects(
    run(process.execPath, [script.pathname, '--reanalyze'], { env: offlineEnv(evidenceDir) }),
    error => error.code === 2 && /lineage mismatch/.test(error.stderr),
  );
});

test('M07-E03 refuses an evidence override that targets M07-E02', async () => {
  const root = tempRoot();
  const evidenceDir = path.join(root, 'M07-E02');
  await assert.rejects(
    run(process.execPath, [script.pathname, '--reanalyze'], { env: offlineEnv(evidenceDir) }),
    error => error.code === 2 && /refusing any M07-E02/.test(error.stderr),
  );
});
