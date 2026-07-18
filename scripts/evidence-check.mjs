import fs from 'node:fs';
import path from 'node:path';

import { checkPlanningCoverage } from '../src/evidence/coverage.mjs';
import { findSecretClasses } from '../src/evidence/redaction.mjs';

const root = path.resolve(process.argv[2] ?? '.');
const coverage = checkPlanningCoverage(root);
const evidenceRoot = path.join(root, 'docs/wiki/modules');
const secretFindings = [];

function scan(directory) {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) scan(full);
    else if (full.includes(`${path.sep}evidence${path.sep}`)) {
      const classes = findSecretClasses(fs.readFileSync(full));
      if (classes.length) secretFindings.push({ file: path.relative(root, full), classes });
    }
  }
}
scan(evidenceRoot);

console.log(JSON.stringify({
  coverage: { errors: coverage.errors, requirements: coverage.requirements, tasks: coverage.tasks },
  evidence: { secretFindings },
  ok: coverage.ok && secretFindings.length === 0,
}, null, 2));
if (!coverage.ok || secretFindings.length) process.exitCode = 1;
