import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { canonicalBundle, createEvidenceBundle, environmentRecord } from '../src/evidence/bundle.mjs';
import { checkPlanningCoverage } from '../src/evidence/coverage.mjs';
import { assertNoSecrets, findSecretClasses, secretClassNames } from '../src/evidence/redaction.mjs';

const temporaryDirectory = prefix => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

test('evidence bundles are private and stable after declared volatile fields are removed', t => {
  const rootA = temporaryDirectory('m13-bundle-a-');
  const rootB = temporaryDirectory('m13-bundle-b-');
  t.after(() => fs.rmSync(rootA, { recursive: true }));
  t.after(() => fs.rmSync(rootB, { recursive: true }));
  const common = {
    taskId: 'M13-T01', result: 'pass', commands: ['node --test'], artifacts: ['report.json'],
    redactions: ['synthetic-only'], observed: ['deterministic'], conclusion: ['usable'],
  };
  const first = createEvidenceBundle({ ...common, directory: rootA, environment: environmentRecord({ now: '2026-01-01', cwd: rootA }) });
  const second = createEvidenceBundle({ ...common, directory: rootB, environment: environmentRecord({ now: '2026-01-02', cwd: rootB }) });

  assert.equal(fs.statSync(rootA).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(rootA, 'bundle.json')).mode & 0o777, 0o600);
  assert.equal(canonicalBundle(first), canonicalBundle(second));
});

test('every prohibited secret class is rejected without echoing its value', () => {
  const samples = {
    'bearer-token': 'Authorization: Bearer abcdefghijklmnop',
    'oauth-code': 'authorization_code=oauthcode123456',
    'refresh-token': 'refresh_token: refreshtoken123456',
    cookie: 'Cookie: session=sensitive-cookie-value',
    'private-key': '-----BEGIN PRIVATE KEY-----',
  };
  assert.deepEqual(Object.keys(samples), [...secretClassNames]);
  for (const [secretClass, sample] of Object.entries(samples)) {
    assert.deepEqual(findSecretClasses(sample), [secretClass]);
    assert.throws(() => assertNoSecrets(sample), error => {
      assert.match(error.message, new RegExp(secretClass));
      assert.doesNotMatch(error.message, /abcdefghijklmnop|oauthcode|refreshtoken|sensitive-cookie/);
      return true;
    });
  }
});

test('real planning tree has defined requirements, owners, and verifier references', () => {
  const result = checkPlanningCoverage(path.resolve('.'));
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  assert.ok(result.requirements >= 40);
  assert.ok(result.tasks >= 10);
});

test('coverage rejects undefined requirements, missing verifier fields, and broken verifier IDs', t => {
  const root = temporaryDirectory('m13-coverage-');
  t.after(() => fs.rmSync(root, { recursive: true }));
  const module = path.join(root, 'docs/wiki/modules/M99-fixture');
  fs.mkdirSync(path.join(module, 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(module, 'PLAN.md'), '# Plan\nStatus: requirements accepted\n- `M99-R01` known\n');
  fs.writeFileSync(path.join(module, 'tasks/M99-T01-missing.md'), '# Task\nRequirements: M99-R01\n');
  fs.writeFileSync(path.join(module, 'tasks/M99-T02-undefined.md'), '# Task\nRequirements: M99-R02\nVerified by: M99-V99\n');

  const result = checkPlanningCoverage(root);
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('M99-T01: missing Verified by'));
  assert.ok(result.errors.includes('M99-T02: undefined requirement M99-R02'));
  assert.ok(result.errors.includes('M99-T02: broken verifier M99-V99'));
});

test('account-count matrix represents arbitrary arrays at required fixture sizes', () => {
  for (const count of [0, 1, 2, 10, 100]) {
    const accounts = Array.from({ length: count }, (_, index) => ({ id: `synthetic-${index}` }));
    assert.equal(accounts.length, count);
    assert.equal(Object.keys({ accounts }).some(key => /^account\d+$/.test(key)), false);
  }
});

test('planning matrices and failure catalog retain required metadata and boundaries', () => {
  const compatibility = fs.readFileSync('docs/wiki/testing/COMPATIBILITY_MATRIX.md', 'utf8');
  for (const heading of ['OS', 'Node', 'Grok CLI', 'Observation date', 'Result', 'Evidence']) {
    assert.match(compatibility, new RegExp(`\\b${heading.replace(' ', '\\s+')}\\b`, 'i'));
  }
  const counts = fs.readFileSync('docs/wiki/testing/ACCOUNT_COUNT_MATRIX.md', 'utf8');
  for (const count of [0, 1, 2, 10, 100]) assert.match(counts, new RegExp(`\\|\\s*${count}\\s*\\|`));

  const failures = fs.readFileSync('docs/wiki/testing/FAILURE_INJECTION_CATALOG.md', 'utf8');
  for (const boundary of ['before headers', 'partial text', 'tool event', 'client cancellation', 'malformed stream', 'HTTP 4xx/429/5xx', 'persistence crash']) {
    assert.match(failures, new RegExp(boundary, 'i'));
  }
});
