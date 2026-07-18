import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm05-e02-context-'));
fs.chmodSync(root, 0o700);
fs.writeFileSync(path.join(root, 'config.toml'), '[cli]\nauto_update = false\n[features]\ntelemetry = false\n', { mode: 0o600 });
const retainedGrokHome = path.resolve(process.env.GROK_REAL_HOME ?? path.join(os.homedir(), '.grok'));
fs.copyFileSync(path.join(retainedGrokHome, 'auth.json'), path.join(root, 'auth.json'));
fs.chmodSync(path.join(root, 'auth.json'), 0o600);

const values = Object.freeze({
  userA: 'M05_CONTEXT_USER_A_47f15e', assistantA: 'M05_CONTEXT_ASSISTANT_A_851bd2',
  userB: 'M05_CONTEXT_USER_B_a863c1', assistantB: 'M05_CONTEXT_ASSISTANT_B_16ea9c',
  userC: 'M05_CONTEXT_USER_C_fork_83a2d4', assistantC: 'M05_CONTEXT_ASSISTANT_C_fork_c719a0',
  userD: 'M05_CONTEXT_USER_D_source_f0c37b', assistantD: 'M05_CONTEXT_ASSISTANT_D_source_2a4b51',
});
const valueNames = Object.keys(values);
const observations = [];
let responseOrdinal = 0;
let activeRun = null;

function strings(value, result = []) {
  if (typeof value === 'string') result.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, result);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) strings(item, result);
  return result;
}

function present(haystack, needle) {
  return haystack.some(value => value.includes(needle));
}

function assistantFor(bodyStrings) {
  if (present(bodyStrings, values.userD)) return values.assistantD;
  if (present(bodyStrings, values.userC)) return values.assistantC;
  if (present(bodyStrings, values.userB)) return values.assistantB;
  return values.assistantA;
}

function responseEvents(text) {
  const id = `resp_synthetic_${++responseOrdinal}`;
  const itemId = `msg_synthetic_${responseOrdinal}`;
  const completed = {
    id, object: 'response', created_at: responseOrdinal, status: 'completed', model: 'grok-build',
    output: [{ id: itemId, type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] }],
    usage: { input_tokens: 1, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 2 },
  };
  return [
    { type: 'response.created', response: { ...completed, status: 'in_progress', output: [] } },
    { type: 'response.output_item.added', output_index: 0, item: { id: itemId, type: 'message', status: 'in_progress', role: 'assistant', content: [] } },
    { type: 'response.content_part.added', item_id: itemId, output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } },
    { type: 'response.output_text.delta', item_id: itemId, output_index: 0, content_index: 0, delta: text },
    { type: 'response.output_text.done', item_id: itemId, output_index: 0, content_index: 0, text },
    { type: 'response.content_part.done', item_id: itemId, output_index: 0, content_index: 0, part: { type: 'output_text', text, annotations: [] } },
    { type: 'response.output_item.done', output_index: 0, item: completed.output[0] },
    { type: 'response.completed', response: completed },
  ].map((event, sequenceNumber) => ({ ...event, sequence_number: sequenceNumber }));
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://fixture');
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (url.pathname === '/v1/models') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ object: 'list', data: [{ id: 'grok-build', object: 'model', context_window: 256000 }] }));
    return;
  }
  if (url.pathname === '/v1/responses') {
    const raw = Buffer.concat(chunks);
    let body;
    try { body = JSON.parse(raw); } catch { body = {}; }
    const bodyStrings = strings(body);
    observations.push({
      run: activeRun,
      operation: request.headers['x-grok-pool-conversation-operation'] ?? null,
      conversationId: request.headers['x-grok-pool-conversation-id'] ?? null,
      parentConversationId: request.headers['x-grok-pool-parent-conversation-id'] ?? null,
      inputLength: Array.isArray(body.input) ? body.input.length : null,
      contains: Object.fromEntries(valueNames.map(name => [name, present(bodyStrings, values[name])])),
      bodyDigest: crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16),
    });
    const events = responseEvents(assistantFor(bodyStrings));
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const event of events) response.write(`data: ${JSON.stringify(event)}\n\n`);
    response.end('data: [DONE]\n\n');
    return;
  }
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end('{}');
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const target = `http://127.0.0.1:${server.address().port}/v1`;
const source = '00000000-0000-4000-8000-000000000061';
const fork = '00000000-0000-4000-8000-000000000062';
const common = ['--output-format', 'json', '--no-memory', '--no-subagents', '--disable-web-search', '--max-turns', '1'];

function run(name, args) {
  activeRun = name;
  let stdout = '';
  let stderr = '';
  const child = spawn(process.execPath, ['scripts/grok-pool-wrapper.mjs', ...args, ...common], {
    cwd: path.resolve('.'),
    env: {
      ...process.env, GROK_HOME: root, GROK_POOL_BASE_URL: target,
      GROK_POOL_WRAPPER_STATE: path.join(root, 'wrapper-sessions.json'),
      GROK_CLI_CHAT_PROXY_BASE_URL: target, XAI_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  return new Promise(resolve => child.once('exit', (code, signal) => {
    activeRun = null;
    resolve({
      name, code, signal, outputJson: (() => { try { return Boolean(JSON.parse(stdout)); } catch { return false; } })(),
      stderrClass: stderr ? 'non-empty' : 'empty',
    });
  }));
}

function best(runName, operation, currentName) {
  return observations
    .filter(item => item.run === runName && item.operation === operation && item.contains[currentName])
    .sort((a, b) => (b.inputLength ?? 0) - (a.inputLength ?? 0))[0] ?? null;
}

try {
  const runs = [];
  runs.push(await run('new-source', ['--single', values.userA, '--session-id', source]));
  runs.push(await run('resume-source', ['--single', values.userB, '--resume', source]));
  runs.push(await run('fork-source', ['--single', values.userC, '--resume', source, '--fork-session', '--session-id', fork]));
  runs.push(await run('continue-source', ['--single', values.userD, '--resume', source]));
  const selected = {
    new: best('new-source', 'new', 'userA'),
    resume: best('resume-source', 'resume', 'userB'),
    fork: best('fork-source', 'fork', 'userC'),
    sourceAfterFork: best('continue-source', 'resume', 'userD'),
  };
  const report = {
    taskId: 'M05-E02', client: 'grok 0.2.93', fixture: 'simulated-upstream',
    runs, requestCount: observations.length,
    selected: Object.fromEntries(Object.entries(selected).map(([name, item]) => [name, item && {
      operation: item.operation, conversationRole: item.conversationId === source ? 'source' : item.conversationId === fork ? 'fork' : 'unexpected',
      parentRole: item.parentConversationId === source ? 'source' : item.parentConversationId === null ? null : 'unexpected',
      inputLength: item.inputLength, contains: item.contains, bodyDigest: item.bodyDigest,
    }])),
    assertions: {
      processesSucceeded: runs.every(item => item.code === 0 && item.signal === null),
      newHasCurrentOnly: Boolean(selected.new?.contains.userA && !selected.new?.contains.userB && !selected.new?.contains.userC && !selected.new?.contains.userD),
      resumeHasPriorPairAndCurrent: Boolean(selected.resume?.contains.userA && selected.resume?.contains.assistantA && selected.resume?.contains.userB),
      forkHasSourceHistoryAndCurrent: Boolean(selected.fork?.contains.userA && selected.fork?.contains.assistantA && selected.fork?.contains.userB && selected.fork?.contains.assistantB && selected.fork?.contains.userC && selected.fork?.parentConversationId === source),
      sourceExcludesForkOnlyTurn: Boolean(selected.sourceAfterFork?.contains.userA && selected.sourceAfterFork?.contains.userB && selected.sourceAfterFork?.contains.userD && !selected.sourceAfterFork?.contains.userC && !selected.sourceAfterFork?.contains.assistantC),
    },
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(root, { recursive: true, force: true });
}
