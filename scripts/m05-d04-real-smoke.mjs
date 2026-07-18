#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const root = path.resolve('.');
const storePath = path.resolve(process.env.GROK_POOL_STORE ?? 'accounts.json');
const port = Number(process.env.GROK_POOL_D04_PORT ?? 18879);
const realHome = path.resolve(process.env.GROK_REAL_HOME ?? path.join(os.homedir(), '.grok'));

if (process.env.GROK_POOL_REAL_D04 !== '1') {
  console.error('m05-d04-real-smoke: set GROK_POOL_REAL_D04=1 to acknowledge real requests and quota use');
  process.exit(2);
}

const version = spawnSync(process.env.GROK_POOL_GROK_BIN ?? 'grok', ['--version'], { encoding: 'utf8' });
if (version.status !== 0 || !/\b0\.2\.93\b/.test(version.stdout ?? '')) {
  console.error('m05-d04-real-smoke: Grok CLI 0.2.93 is required');
  process.exit(2);
}

function readAccounts() {
  const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error('account store must be an array');
  return parsed;
}

function writeAccounts(accounts) {
  const temporary = `${storePath}.d04-tmp`;
  const fd = fs.openSync(temporary, 'w', 0o600);
  try {
    fs.writeFileSync(fd, `${JSON.stringify(accounts, null, 2)}\n`);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.chmodSync(temporary, 0o600);
  fs.renameSync(temporary, storePath);
  fs.chmodSync(storePath, 0o600);
}

const initial = readAccounts();
if (initial.length !== 2 || initial.some(account => !account?.id || !account?.refresh_token)) {
  console.error('m05-d04-real-smoke: exactly two complete authorized account records are required');
  process.exit(2);
}
if (new Set(initial.map(account => account.id)).size !== 2) {
  console.error('m05-d04-real-smoke: account identities must be distinct');
  process.exit(2);
}

const originalOrder = initial.map(account => account.id);
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'm05-d04-real-'));
fs.chmodSync(workspace, 0o700);
fs.copyFileSync(path.join(realHome, 'auth.json'), path.join(workspace, 'auth.json'));
fs.chmodSync(path.join(workspace, 'auth.json'), 0o600);
fs.writeFileSync(path.join(workspace, 'config.toml'), '[cli]\nauto_update = false\n[features]\ntelemetry = false\n', { mode: 0o600 });

const sessions = Object.freeze({
  accountA: '00000000-0000-4000-8000-0000000000d4',
  accountB: '00000000-0000-4000-8000-0000000000d5',
});
const common = ['--output-format', 'json', '--verbatim', '--no-memory', '--no-subagents', '--disable-web-search', '--max-turns', '1'];
const rawDir = path.resolve('.local/d04');
fs.mkdirSync(rawDir, { recursive: true, mode: 0o700 });
fs.chmodSync(rawDir, 0o700);

function readEvents(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
}

function summarizeEvents(events) {
  const requests = new Map(events.filter(event => event.type === 'request').map(event => [event.requestId, event]));
  const rows = events.filter(event => event.type === 'response').map(response => ({
    path: requests.get(response.requestId)?.path ?? 'unknown',
    status: response.status,
    outcome: response.outcome,
    accountHash: requests.get(response.requestId)?.route?.accountHash ?? null,
    eventNames: response.response?.eventNames ?? [],
  }));
  const modelRows = rows.filter(row => row.path === '/responses');
  return {
    requestCount: requests.size,
    accountHashCount: new Set([...requests.values()].map(event => event.route?.accountHash).filter(Boolean)).size,
    modelStatuses: modelRows.map(row => row.status),
    completedModelResponses: modelRows.filter(row => row.status === 200 && row.outcome === 'complete' && row.eventNames.includes('response.completed')).length,
    modelClientDisconnects: modelRows.filter(row => row.outcome === 'failed' && row.status === null).length,
    ownershipOrAuthorizationDenials: rows.filter(row => row.status === 401 || row.status === 403).map(row => ({ path: row.path, status: row.status })),
    auxiliaryStatuses: rows.filter(row => row.path !== '/responses').map(row => ({ path: row.path, status: row.status })),
    failedOutcomes: rows.filter(row => row.outcome !== 'complete').map(row => ({ path: row.path, status: row.status, outcome: row.outcome })),
  };
}

async function startPool(phase) {
  const logFile = path.join(rawDir, `${phase}-${Date.now()}.jsonl`);
  const child = spawn(process.execPath, ['pool.mjs'], {
    cwd: root,
    env: {
      ...process.env,
      GROK_POOL_PORT: String(port),
      GROK_POOL_STORE: storePath,
      GROK_POOL_PROTOCOL_LOG: logFile,
      GROK_POOL_PROTOCOL_LABEL: `M05-D04-${phase}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('pool startup timed out')), 10_000);
    const inspect = () => {
      if (stdout.includes('grok-account-pool on')) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on('data', inspect);
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`pool exited before ready (${code})`));
    });
    inspect();
  });
  return { child, logFile, stderr: () => stderr };
}

async function stopPool(pool) {
  if (pool.child.exitCode !== null) return;
  pool.child.kill('SIGTERM');
  await new Promise(resolve => {
    const timer = setTimeout(() => {
      pool.child.kill('SIGKILL');
      resolve();
    }, 5_000);
    pool.child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function runClient(pool, name, args) {
  const beforeEvents = readEvents(pool.logFile);
  const beforeRequestIds = new Set(beforeEvents.filter(event => event.type === 'request').map(event => event.requestId));
  let stdout = '';
  let stderr = '';
  const child = spawn(process.execPath, ['scripts/grok-pool-wrapper.mjs', ...args, ...common], {
    cwd: root,
    env: {
      ...process.env,
      GROK_HOME: workspace,
      GROK_POOL_BASE_URL: `http://127.0.0.1:${port}/v1`,
      GROK_POOL_WRAPPER_STATE: path.join(workspace, 'wrapper-sessions.json'),
      XAI_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const exit = await new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
  const afterEvents = readEvents(pool.logFile);
  const newRequestIds = new Set(afterEvents
    .filter(event => event.type === 'request' && !beforeRequestIds.has(event.requestId))
    .map(event => event.requestId));
  const runEvents = afterEvents.filter(event => event.type === 'run-start' || newRequestIds.has(event.requestId));
  const parsed = (() => { try { return JSON.parse(stdout); } catch { return null; } })();
  return {
    name,
    exit,
    outputJson: Boolean(parsed),
    outputTextPresent: typeof parsed?.text === 'string' && parsed.text.length > 0,
    stderrClass: stderr ? 'non-empty' : 'empty',
    events: summarizeEvents(runEvents),
  };
}

let activePool = null;
const runs = [];
let restored = false;
try {
  activePool = await startPool('source');
  runs.push(await runClient(activePool, 'new-account-a', ['--single', 'Reply exactly D04_OK. Do not call tools.', '--session-id', sessions.accountA]));
  runs.push(await runClient(activePool, 'new-account-b', ['--single', 'Reply exactly D04_OK. Do not call tools.', '--session-id', sessions.accountB]));
  runs.push(await runClient(activePool, 'same-account-a', ['--single', 'Reply exactly D04_OK. Do not call tools.', '--resume', sessions.accountA]));
  runs.push(await runClient(activePool, 'same-account-b', ['--single', 'Reply exactly D04_OK. Do not call tools.', '--resume', sessions.accountB]));
  await stopPool(activePool);
  activePool = null;

  const current = readAccounts();
  const byId = new Map(current.map(account => [account.id, account]));
  writeAccounts([...originalOrder].reverse().map(id => byId.get(id)));

  activePool = await startPool('cross-account');
  runs.push(await runClient(activePool, 'account-a-conversation-via-b', ['--single', 'Reply exactly D04_OK. Do not call tools.', '--resume', sessions.accountA]));
  runs.push(await runClient(activePool, 'account-b-conversation-via-a', ['--single', 'Reply exactly D04_OK. Do not call tools.', '--resume', sessions.accountB]));
  await stopPool(activePool);
  activePool = null;

  const latest = readAccounts();
  const latestById = new Map(latest.map(account => [account.id, account]));
  writeAccounts(originalOrder.map(id => latestById.get(id)));
  restored = true;

  const report = {
    taskId: 'M05-D04-real-smoke',
    date: new Date().toISOString(),
    client: version.stdout.trim(),
    fixture: 'two-authorized-real-accounts',
    effects: ['real-upstream-requests', 'quota-consumption', 'credential-refresh-rotation', 'upstream-conversation-creation'],
    accountOrderRestored: restored,
    runs,
    assertions: {
      allProcessesSucceeded: runs.every(run => run.exit.code === 0 && run.exit.signal === null),
      everyRunProducedJsonText: runs.every(run => run.outputJson && run.outputTextPresent),
      everyRunUsedOneAccount: runs.every(run => run.events.accountHashCount === 1),
      everyRunCompletedModelResponse: runs.every(run => run.events.completedModelResponses >= 1),
      noOwnershipOrAuthorizationDenial: runs.every(run => run.events.ownershipOrAuthorizationDenials.length === 0),
      crossAccountRunsSucceeded: runs.slice(-2).every(run => run.exit.code === 0 && run.outputTextPresent && run.events.completedModelResponses >= 1 && run.events.ownershipOrAuthorizationDenials.length === 0),
    },
  };
  console.log(JSON.stringify(report, null, 2));
  if (!Object.values(report.assertions).every(Boolean)) process.exitCode = 1;
} finally {
  if (activePool) await stopPool(activePool).catch(() => {});
  if (!restored) {
    try {
      const latest = readAccounts();
      const latestById = new Map(latest.map(account => [account.id, account]));
      if (originalOrder.every(id => latestById.has(id))) writeAccounts(originalOrder.map(id => latestById.get(id)));
    } catch {}
  }
  fs.rmSync(workspace, { recursive: true, force: true });
}
