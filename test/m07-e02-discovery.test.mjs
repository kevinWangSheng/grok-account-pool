import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const script = new URL('../scripts/m07-e02-grok-billing-discovery.mjs', import.meta.url);
const localOriginalDraft = new URL('../.local/evidence/M07-E02/sanitized-original-attempt/field-matrix.draft.json', import.meta.url);
const localOriginalObservations = new URL('../.local/evidence/M07-E02/sanitized-original-attempt/observations.json', import.meta.url);
const localOriginalBudget = new URL('../.local/evidence/M07-E02/sanitized-original-attempt/request-budget.json', import.meta.url);
const rawWrapperDraft = new URL('../.local/evidence/M07-E02/sanitized/field-matrix.draft.json', import.meta.url);

function offlineEnvironment(extra = {}) {
  const env = { ...process.env };
  delete env.M07_E02_LIVE_ACK;
  return { ...env, ...extra };
}

test('M07-E02 dry run sends zero requests and classification verification is deterministic offline', async () => {
  const dry = await run(process.execPath, [script.pathname], { env: offlineEnvironment() });
  const plan = JSON.parse(dry.stdout);
  assert.equal(plan.mode, 'dry-run');
  assert.equal(plan.upstreamRequestsSent, 0);
  assert.equal(plan.requestPlan.length, 4);

  const verified = await run(process.execPath, [script.pathname, '--verify-classification'], { env: offlineEnvironment() });
  const report = JSON.parse(verified.stdout);
  assert.equal(report.networkAccess, false);
  assert.equal(report.credentialAccess, false);
  assert.equal(report.pass, true);
  assert.deepEqual(report.cases.map(item => item.name), [
    'no-content', 'unauthorized', 'forbidden', 'not-found', 'rate-limit',
    'server-error', 'malformed-json', 'timeout', 'network-error',
  ]);
  assert.ok(report.cases.every(item => item.pass));
});

test('M07-E02 live mode requires both authorization gates', async () => {
  await assert.rejects(
    run(process.execPath, [script.pathname, '--live'], { env: offlineEnvironment() }),
    error => error.code === 2 && /live mode refused/.test(error.stderr),
  );

  await assert.rejects(
    run(process.execPath, [script.pathname], {
      env: offlineEnvironment({ M07_E02_LIVE_ACK: 'I-AUTHORIZE-READONLY-PROBE' }),
    }),
    error => error.code === 2 && /both gates are required together/.test(error.stderr),
  );
});

test('M07-E02 default local reanalysis fails closed when retained lineages conflict', async t => {
  if (!fs.existsSync(rawWrapperDraft)) {
    t.skip('task-scoped retained lineages are not available in this checkout');
    return;
  }

  const before = fs.statSync(rawWrapperDraft).mtimeMs;
  await assert.rejects(
    run(process.execPath, [script.pathname, '--reanalyze-local'], { env: offlineEnvironment() }),
    error => error.code === 2 && /conflicting retained evidence lineages detected/.test(error.stderr),
  );
  assert.equal(fs.statSync(rawWrapperDraft).mtimeMs, before, 'fail-closed detection must not overwrite sanitized artifacts');
});

test('M07-E02 explicit original-attempt reanalysis is internally correlated and value-free', async t => {
  if (!fs.existsSync(rawWrapperDraft)) {
    t.skip('task-scoped retained lineages are not available in this checkout');
    return;
  }

  const execution = await run(process.execPath, [
    script.pathname,
    '--reanalyze-local',
    '--lineage',
    'original-attempt',
  ], { env: offlineEnvironment() });
  const report = JSON.parse(execution.stdout);
  assert.equal(report.networkAccess, false);
  assert.equal(report.credentialAccess, false);
  assert.equal(report.bundleCorrelationPassed, true);
  assert.equal(report.authorizationComplianceProvable, false);
  assert.equal(report.routes.length, 4);
  assert.ok(report.routes.every(route => route.statusMatches && route.bodyHashMatches
    && route.bodyBytesMatch && route.observedAtMatches));

  const local = JSON.parse(fs.readFileSync(localOriginalDraft, 'utf8'));
  const observations = JSON.parse(fs.readFileSync(localOriginalObservations, 'utf8'));
  const budget = JSON.parse(fs.readFileSync(localOriginalBudget, 'utf8'));
  const normalizePath = fieldPath => fieldPath === '(root)'
    ? '$'
    : fieldPath.replaceAll('.[]', '[]').replaceAll('.[].', '[].');
  const fieldKey = field => JSON.stringify({
    path: normalizePath(field.path),
    type: field.type,
    ...(field.type === 'array' ? { length: field.length } : {}),
  });
  const normalizedFieldSet = fields => [...new Set(fields.map(fieldKey))].sort();

  assert.equal(local.routes.length, 4);
  assert.equal(observations.bundleCorrelation.pass, true);
  assert.equal(observations.provenanceStatus, 'conflicted-retained-lineages');
  assert.equal(budget.authorizationComplianceProvable, false);
  assert.equal(budget.totalRecorded, 4);
  // Each route's field set must be internally consistent: the reanalysis records a normalized
  // path/type set per route with no duplicate entries, and never a bare value alongside it.
  for (const localRoute of local.routes) {
    assert.equal(typeof localRoute.status, 'number', `${localRoute.route} status`);
    assert.match(localRoute.bodySha256, /^[0-9a-f]{64}$/, `${localRoute.route} body hash`);
    assert.equal(typeof localRoute.bodyBytes, 'number', `${localRoute.route} body bytes`);
    const fieldSet = normalizedFieldSet(localRoute.fields);
    assert.ok(fieldSet.length > 0, `${localRoute.route} field path/type set`);
    assert.equal(fieldSet.length, new Set(fieldSet).size, `${localRoute.route} field set is deduplicated`);
  }

  const forbiddenKeys = new Set([
    'body', 'bodyBase64', 'credentialPath', 'accountPseudonym', 'rawCaptureRelativePath', 'selection',
  ]);
  const visit = value => {
    if (Array.isArray(value)) return value.every(visit);
    if (!value || typeof value !== 'object') return true;
    return Object.entries(value).every(([key, child]) => !forbiddenKeys.has(key) && visit(child));
  };
  assert.equal(visit(observations), true, 'sanitized original lineage must not copy raw or identity values');
  assert.equal(visit(local), true, 'field matrix draft must not copy raw or identity values');
  assert.equal(visit(budget), true, 'budget summary must not copy credential or identity values');
});
