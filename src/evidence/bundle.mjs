import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { assertNoSecrets } from './redaction.mjs';

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  }
  return value;
}

export function writePrivateFile(filePath, contents) {
  assertNoSecrets(contents, path.basename(filePath));
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  fs.chmodSync(path.dirname(filePath), 0o700);
  fs.writeFileSync(filePath, contents, { mode: 0o600 });
  fs.chmodSync(filePath, 0o600);
}

export function environmentRecord({ now = new Date(), cwd = process.cwd(), extra = {} } = {}) {
  return stable({
    capturedAt: new Date(now).toISOString(),
    cwd: path.resolve(cwd),
    node: process.version,
    os: { arch: os.arch(), platform: os.platform(), release: os.release() },
    ...extra,
  });
}

export function createEvidenceBundle({ directory, taskId, result, environment, commands = [], artifacts = [], redactions = [], observed = [], conclusion = [] }) {
  if (!directory || !taskId || !result) throw new Error('directory, taskId, and result are required');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  fs.chmodSync(directory, 0o700);
  const record = stable({ artifacts, commands, conclusion, environment, observed, redactions, result, taskId });
  writePrivateFile(path.join(directory, 'bundle.json'), `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

export function canonicalBundle(value, volatileFields = ['capturedAt', 'cwd']) {
  const remove = new Set(volatileFields);
  function visit(node) {
    if (Array.isArray(node)) return node.map(visit);
    if (node && typeof node === 'object') {
      return Object.fromEntries(Object.keys(node).sort().filter(key => !remove.has(key)).map(key => [key, visit(node[key])]));
    }
    return node;
  }
  return JSON.stringify(visit(value));
}
