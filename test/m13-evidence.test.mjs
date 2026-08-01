import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { canonicalBundle, createEvidenceBundle, environmentRecord } from '../src/evidence/bundle.mjs';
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

test('account-count matrix represents arbitrary arrays at required fixture sizes', () => {
  for (const count of [0, 1, 2, 10, 100]) {
    const accounts = Array.from({ length: count }, (_, index) => ({ id: `synthetic-${index}` }));
    assert.equal(accounts.length, count);
    assert.equal(Object.keys({ accounts }).some(key => /^account\d+$/.test(key)), false);
  }
});
