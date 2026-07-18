import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('.');
const expected = new Map([
  ['modules/M13-testing-release/tasks/M13-T01-evidence-harness-and-matrices.md', 'accepted'],
  ['modules/M13-testing-release/tasks/M13-V02-evidence-harness.md', 'accepted'],
  ['modules/M02-grok-protocol/tasks/M02-E01-request-and-conversation-matrix.md', 'blocked'],
  ['modules/M02-grok-protocol/tasks/M02-E02-stream-cancellation-and-errors.md', 'blocked'],
  ['modules/M02-grok-protocol/tasks/M02-E03-compatibility-and-forwarding-contract.md', 'accepted'],
  ['modules/M03-account-oauth/tasks/M03-E01-oauth-and-token-lifecycle.md', 'accepted'],
  ['modules/M05-session-continuity/tasks/M05-E01-conversation-identity-and-context.md', 'accepted'],
  ['modules/M07-quota-usage/tasks/M07-E01-quota-usage-and-exhaustion-sources.md', 'accepted'],
  ['modules/M06-failure-migration/tasks/M06-E01-replay-and-migration-boundaries.md', 'accepted'],
  ['modules/M13-testing-release/tasks/M13-V01-first-discovery-packet.md', 'accepted'],
]);
const evidence = [
  'M13-testing-release/evidence/M13-T01/index.md', 'M13-testing-release/evidence/M13-V02/index.md',
  'M02-grok-protocol/evidence/M02-E01/index.md', 'M02-grok-protocol/evidence/M02-E02/index.md',
  'M02-grok-protocol/evidence/M02-E03/index.md', 'M03-account-oauth/evidence/M03-E01/index.md',
  'M05-session-continuity/evidence/M05-E01/index.md', 'M07-quota-usage/evidence/M07-E01/index.md',
  'M06-failure-migration/evidence/M06-E01/index.md', 'M13-testing-release/evidence/M13-V01/index.md',
];
const errors = [];
for (const [relative, status] of expected) {
  const text = fs.readFileSync(path.join(root, 'docs/wiki', relative), 'utf8');
  const actual = text.match(/^Status:\s*(\S+)/m)?.[1];
  if (actual !== status) errors.push(`${relative}: expected ${status}, found ${actual}`);
}
for (const relative of evidence) {
  if (!fs.existsSync(path.join(root, 'docs/wiki/modules', relative))) errors.push(`missing evidence ${relative}`);
}
const discovery = fs.readFileSync(path.join(root, 'docs/wiki/DISCOVERY.md'), 'utf8');
for (let number = 1; number <= 9; number += 1) {
  const id = `D${String(number).padStart(2, '0')}`;
  const row = discovery.split('\n').find(line => line.startsWith(`| ${id} |`));
  if (!row) errors.push(`missing ${id}`);
  else if (/\|\s*(?:planned|running)\s*\|$/.test(row)) errors.push(`${id} unresolved without blocker/result`);
}
const phase = fs.readFileSync(path.join(root, 'docs/wiki/PHASE1.md'), 'utf8');
if (!/^Status: execution complete with explicit evidence blockers;/m.test(phase)) errors.push('PHASE1 status is not execution complete');
for (const module of ['M02-grok-protocol', 'M03-account-oauth', 'M05-session-continuity', 'M06-failure-migration', 'M07-quota-usage', 'M13-testing-release']) {
  const plan = fs.readFileSync(path.join(root, `docs/wiki/modules/${module}/PLAN.md`), 'utf8');
  if (!/evidence\//.test(plan)) errors.push(`${module}/PLAN.md has no accepted evidence writeback`);
}
const downstreamFiles = fs.readdirSync(path.join(root, 'docs/wiki/modules'), { withFileTypes: true })
  .filter(entry => entry.isDirectory()).flatMap(entry => {
    const tasks = path.join(root, 'docs/wiki/modules', entry.name, 'tasks');
    return fs.existsSync(tasks) ? fs.readdirSync(tasks).map(file => path.join(tasks, file)) : [];
  }).filter(file => /-(?:T0[1-9]|V0[1-9])-/.test(path.basename(file)) && !expected.has(path.relative(path.join(root, 'docs/wiki'), file)));
const downstreamReady = [];
for (const file of downstreamFiles) {
  const status = fs.readFileSync(file, 'utf8').match(/^Status:\s*(\S+)/m)?.[1];
  if (status === 'ready' || status === 'in-progress') downstreamReady.push(path.basename(file));
}
if (downstreamReady.length > 0) {
  const phase2Acceptance = fs.readFileSync(
    path.join(root, 'docs/wiki/modules/M13-testing-release/tasks/M13-V04-phase2-backend-acceptance.md'),
    'utf8',
  ).match(/^Status:\s*(\S+)/m)?.[1];
  if (phase2Acceptance !== 'accepted') {
    errors.push(`downstream task unblocked before M13-V04 acceptance: ${downstreamReady.join(', ')}`);
  }
}
console.log(JSON.stringify({ evidenceBundles: evidence.length, tasks: expected.size, discoveryEntries: 9, downstreamReady: downstreamReady.length, errors, ok: errors.length === 0 }, null, 2));
if (errors.length) process.exitCode = 1;
