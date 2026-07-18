import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm02-e04-grok-'));
fs.chmodSync(root, 0o700);
fs.writeFileSync(path.join(root, 'config.toml'), '[cli]\nauto_update = false\n[features]\ntelemetry = false\n', { mode: 0o600 });
const retainedGrokHome = path.resolve(process.env.GROK_REAL_HOME ?? path.join(os.homedir(), '.grok'));
fs.copyFileSync(path.join(retainedGrokHome, 'auth.json'), path.join(root, 'auth.json'));
fs.chmodSync(path.join(root, 'auth.json'), 0o600);
const observations = [];
const hash = value => value == null ? null : crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 16);
const responseId = 'resp_synthetic';
const itemId = 'msg_synthetic';
const completedResponse = {
  id: responseId, object: 'response', created_at: 1, status: 'completed', model: 'grok-build',
  output: [{ id: itemId, type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text: 'OK', annotations: [] }] }],
  usage: {
    input_tokens: 1, input_tokens_details: { cached_tokens: 0 },
    output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 2,
  },
};
const sse = [
  { type: 'response.created', response: { ...completedResponse, status: 'in_progress', output: [] } },
  { type: 'response.output_item.added', output_index: 0, item: { id: itemId, type: 'message', status: 'in_progress', role: 'assistant', content: [] } },
  { type: 'response.content_part.added', item_id: itemId, output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } },
  { type: 'response.output_text.delta', item_id: itemId, output_index: 0, content_index: 0, delta: 'OK' },
  { type: 'response.output_text.done', item_id: itemId, output_index: 0, content_index: 0, text: 'OK' },
  { type: 'response.content_part.done', item_id: itemId, output_index: 0, content_index: 0, part: { type: 'output_text', text: 'OK', annotations: [] } },
  { type: 'response.output_item.done', output_index: 0, item: { id: itemId, type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text: 'OK', annotations: [] }] } },
  { type: 'response.completed', response: completedResponse },
].map((event, sequenceNumber) => ({ ...event, sequence_number: sequenceNumber }));

const server = http.createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  observations.push({
    method: request.method,
    path: new URL(request.url, 'http://fixture').pathname,
    conversationId: request.headers['x-grok-pool-conversation-id'] ?? null,
    clientId: request.headers['x-grok-pool-client-id'] ?? null,
    parentConversationId: request.headers['x-grok-pool-parent-conversation-id'] ?? null,
    operation: request.headers['x-grok-pool-conversation-operation'] ?? null,
    nativeSessionHash: hash(request.headers['x-grok-session-id']),
    nativeConversationHash: hash(request.headers['x-grok-conv-id']),
    nativeRequestHash: hash(request.headers['x-grok-req-id']),
    nativeTurnIndexPresent: request.headers['x-grok-turn-idx'] !== undefined,
    turnIdPresent: Boolean(request.headers['x-grok-pool-turn-id']),
    bodyBytes: Buffer.concat(chunks).length,
  });
  if (request.url.startsWith('/v1/models')) {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ object: 'list', data: [{ id: 'grok-build', object: 'model', context_window: 256000 }] }));
    return;
  }
  if (request.url.startsWith('/v1/responses')) {
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const event of sse) response.write(`data: ${JSON.stringify(event)}\n\n`);
    response.end('data: [DONE]\n\n');
    return;
  }
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end('{}');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const target = `http://127.0.0.1:${server.address().port}/v1`;
const sessions = {
  a: '00000000-0000-4000-8000-000000000041',
  b: '00000000-0000-4000-8000-000000000042',
  fork: '00000000-0000-4000-8000-000000000043',
  direct: '00000000-0000-4000-8000-000000000044',
};
const common = ['--output-format', 'json', '--no-memory', '--no-subagents', '--disable-web-search', '--max-turns', '1'];

function run({ name, args, wrapper = true }) {
  const before = observations.length;
  let stdout = '';
  let stderr = '';
  const executable = wrapper ? process.execPath : (process.env.GROK_POOL_GROK_BIN ?? 'grok');
  const childArgs = wrapper ? ['scripts/grok-pool-wrapper.mjs', ...args, ...common] : [...args, ...common];
  const child = spawn(executable, childArgs, {
    cwd: path.resolve('.'),
    env: {
      ...process.env,
      GROK_HOME: root,
      GROK_POOL_BASE_URL: target,
      GROK_POOL_WRAPPER_STATE: path.join(root, 'wrapper-sessions.json'),
      GROK_CLI_CHAT_PROXY_BASE_URL: target,
      XAI_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  return new Promise(resolve => child.once('exit', (code, signal) => {
    const parsed = (() => { try { return JSON.parse(stdout); } catch { return null; } })();
    resolve({
      name, wrapper, exit: { code, signal }, outputEquivalent: parsed?.text === 'OK',
      stderrClass: stderr ? 'non-empty' : 'empty',
      stderrSummary: stderr.replaceAll(root, '<temporary-root>').slice(0, 500),
      observationStart: before,
    });
  }));
}

try {
  const direct = await run({ name: 'direct-control', wrapper: false, args: ['--single', 'Return the fixture acknowledgement.', '--session-id', sessions.direct] });
  const [newA, newB] = await Promise.all([
    run({ name: 'new-a', args: ['--single', 'Return the fixture acknowledgement.', '--session-id', sessions.a] }),
    run({ name: 'new-b-concurrent', args: ['--single', 'Return the fixture acknowledgement.', '--session-id', sessions.b] }),
  ]);
  const resumeA = await run({ name: 'resume-a', args: ['--single', 'Return the fixture acknowledgement.', '--resume', sessions.a] });
  const forkA = await run({ name: 'fork-a', args: ['--single', 'Return the fixture acknowledgement.', '--resume', sessions.a, '--fork-session', '--session-id', sessions.fork] });
  const sourceA = await run({ name: 'source-after-fork', args: ['--single', 'Return the fixture acknowledgement.', '--resume', sessions.a] });
  const continued = await run({ name: 'continue-recent', args: ['--single', 'Return the fixture acknowledgement.', '--continue'] });
  const runs = [direct, newA, newB, resumeA, forkA, sourceA, continued];
  const modelRequests = observations.filter(item => item.path === '/v1/responses');
  const wrapperRequests = modelRequests.filter(item => item.conversationId !== null);
  const nativeSessionGroups = Object.fromEntries([...new Set(wrapperRequests.map(item => item.conversationId))].map(conversationId => [
    conversationId,
    [...new Set(wrapperRequests.filter(item => item.conversationId === conversationId).map(item => item.nativeSessionHash))],
  ]));
  const report = {
    taskId: 'M02-E04',
    client: 'grok 0.2.93',
    fixture: 'simulated-upstream',
    sessions,
    runs: runs.map(({ observationStart: _observationStart, ...item }) => item),
    modelRequestCount: modelRequests.length,
    wrapperModelRequestCount: wrapperRequests.length,
    distinctWrapperConversations: [...new Set(wrapperRequests.map(item => item.conversationId))].sort(),
    stableWrapperClient: new Set(wrapperRequests.map(item => item.clientId)).size === 1,
    operationsObserved: [...new Set(wrapperRequests.map(item => item.operation))].sort(),
    nativeSessionSignal: {
      presentOnEveryWrapperModelRequest: wrapperRequests.every(item => item.nativeSessionHash !== null),
      hashesPerWrapperConversation: nativeSessionGroups,
      stableWithinWrapperConversation: Object.values(nativeSessionGroups).every(values => values.length === 1),
      distinctAcrossWrapperConversations: new Set(Object.values(nativeSessionGroups).flat()).size === Object.keys(nativeSessionGroups).length,
      equalsLaunchSessionId: Object.entries(nativeSessionGroups).every(([conversationId, values]) => values[0] === hash(conversationId)),
      nativeConversationHeaderPresent: wrapperRequests.every(item => item.nativeConversationHash !== null),
      nativeRequestHeaderPresent: wrapperRequests.every(item => item.nativeRequestHash !== null),
      turnIndexPresent: wrapperRequests.every(item => item.nativeTurnIndexPresent),
    },
    concurrentSeparated: wrapperRequests.some(item => item.conversationId === sessions.a) && wrapperRequests.some(item => item.conversationId === sessions.b),
    resumePreserved: wrapperRequests.filter(item => item.conversationId === sessions.a).length >= 3,
    forkLinked: wrapperRequests.some(item => item.conversationId === sessions.fork && item.parentConversationId === sessions.a),
    sourcePreservedAfterFork: wrapperRequests.filter(item => item.conversationId === sessions.a).length >= 4,
    allWrapperRequestsIdentified: wrapperRequests.length > 0 && wrapperRequests.every(item => item.turnIdPresent),
    directVersusWrapperEquivalent: direct.outputEquivalent && runs.filter(item => item.wrapper).every(item => item.outputEquivalent),
    allProcessesSucceeded: runs.every(item => item.exit.code === 0 && item.exit.signal === null),
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(root, { recursive: true, force: true });
}
