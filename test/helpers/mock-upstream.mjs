import http from 'node:http';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function startMockUpstream(scenarios) {
  const catalog = new Map(Object.entries(scenarios));
  const observations = new Map([...catalog.keys()].map(name => [name, { started: 0, aborted: 0, completed: 0, chunks: 0 }]));
  const server = http.createServer(async (request, response) => {
    const name = new URL(request.url, 'http://mock.local').searchParams.get('scenario');
    const scenario = catalog.get(name);
    if (!scenario) {
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end('{"error":"unknown-scenario"}');
      return;
    }
    const observed = observations.get(name);
    observed.started += 1;
    let completed = false;
    let abortedRecorded = false;
    const recordAbort = () => {
      if (!completed && !abortedRecorded) {
        abortedRecorded = true;
        observed.aborted += 1;
      }
    };
    response.on('close', () => {
      recordAbort();
    });

    if (scenario.beforeHeadersDelayMs) await sleep(scenario.beforeHeadersDelayMs);
    if (request.destroyed || response.destroyed) { recordAbort(); return; }

    response.writeHead(scenario.status ?? 200, {
      'content-type': scenario.contentType ?? 'text/event-stream',
      ...scenario.headers,
    });
    response.flushHeaders();

    if (scenario.body !== undefined) {
      response.end(typeof scenario.body === 'string' ? scenario.body : JSON.stringify(scenario.body));
      completed = true;
      observed.completed += 1;
      return;
    }

    for (const [index, chunk] of (scenario.chunks ?? []).entries()) {
      if (chunk.delayMs) await sleep(chunk.delayMs);
      if (request.destroyed || response.destroyed) { recordAbort(); return; }
      response.write(chunk.data);
      observed.chunks += 1;
      if (scenario.disconnectAfterChunk === index) {
        await new Promise(resolve => setImmediate(resolve));
        response.destroy();
        return;
      }
    }
    response.end();
    completed = true;
    observed.completed += 1;
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  return {
    origin: `http://127.0.0.1:${address.port}`,
    observations,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}

export const standardScenarios = Object.freeze({
  success: { chunks: [{ data: 'data: {"type":"delta","text":"one"}\n\n' }, { data: 'data: [DONE]\n\n' }] },
  selectedStatus: { status: 429, headers: { 'retry-after': '3' }, body: { error: 'rate-limited' } },
  delayed: { chunks: [{ delayMs: 250, data: 'data: late\n\n' }] },
  malformed: { chunks: [{ data: 'not-sse\n' }, { data: 'data: {broken-json}\n\n' }] },
  partialDisconnect: { chunks: [{ data: 'data: partial\n\n' }, { data: 'data: unreachable\n\n' }], disconnectAfterChunk: 0 },
  beforeContentDisconnect: { chunks: [{ data: 'data: unreachable\n\n' }], disconnectAfterChunk: -1 },
  toolDisconnect: { chunks: [{ data: 'event: tool\ndata: {"type":"tool.call"}\n\n' }], disconnectAfterChunk: 0 },
  terminalDuplicate: { chunks: [{ data: 'data: {"type":"response.completed"}\n\n' }, { data: 'data: {"type":"response.completed"}\n\n' }] },
  badRequest: { status: 400, body: { error: 'bad-request' } },
  unauthorized: { status: 401, body: { error: 'unauthorized' } },
  ownership: { status: 403, body: { error: 'ownership' } },
  serverError: { status: 500, body: { error: 'server-error' } },
});
