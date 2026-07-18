import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${server.address().port}`;
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.closeAllConnections();
    server.close(error => error ? reject(error) : resolve());
  });
}

export async function startActualPoolFixture({ upstreamHandler, protocolLog = false, storeMode = 0o600 } = {}) {
  if (typeof upstreamHandler !== 'function') throw new TypeError('upstreamHandler is required');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'm02-actual-pool-'));
  fs.chmodSync(root, 0o700);
  const storePath = path.join(root, 'accounts.json');
  fs.writeFileSync(storePath, `${JSON.stringify([{
    id: 'synthetic-account-a', email: null, user_id: 'synthetic-account-a',
    refresh_token: 'synthetic-refresh-value', added_at: '2026-07-17T00:00:00.000Z',
  }], null, 2)}\n`, { mode: storeMode });
  fs.chmodSync(storePath, storeMode);

  const authObservations = [];
  let authOrigin;
  const authServer = http.createServer(async (request, response) => {
    const url = new URL(request.url, authOrigin);
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    authObservations.push({ method: request.method, path: url.pathname, bodyBytes: Buffer.concat(chunks).length });
    if (url.pathname === '/.well-known/openid-configuration') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ authorization_endpoint: `${authOrigin}/authorize`, token_endpoint: `${authOrigin}/token` }));
    } else if (url.pathname === '/token') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ access_token: 'synthetic-access-value', refresh_token: 'synthetic-refresh-value', expires_in: 3600 }));
    } else response.writeHead(404).end();
  });
  authOrigin = await listen(authServer);

  const upstreamObservations = [];
  let upstreamOrigin;
  const upstreamServer = http.createServer(async (request, response) => {
    const url = new URL(request.url, upstreamOrigin);
    const observation = {
      method: request.method, path: url.pathname, query: url.search,
      conversationId: request.headers['x-grok-pool-conversation-id'] ?? null,
      authorizationPresent: Boolean(request.headers.authorization),
      headerNames: Object.keys(request.headers).sort(),
      closedAt: null,
    };
    upstreamObservations.push(observation);
    request.socket.once('close', () => { observation.closedAt = performance.now(); });
    await upstreamHandler({ request, response, url, observation });
  });
  upstreamOrigin = await listen(upstreamServer);

  const child = spawn(process.execPath, ['pool.mjs'], {
    cwd: repositoryRoot,
    env: {
      ...process.env,
      GROK_POOL_PORT: '0',
      GROK_POOL_STORE: storePath,
      GROK_POOL_OIDC_ISSUER: authOrigin,
      GROK_POOL_UPSTREAM: `${upstreamOrigin}/v1`,
      ...(protocolLog ? { GROK_POOL_PROTOCOL_LOG: path.join(root, 'protocol.jsonl') } : {}),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const match = await Promise.race([
    new Promise((resolve, reject) => {
      const inspect = chunk => {
        stdout += '';
        const found = stdout.match(/grok-account-pool on (http:\/\/127\.0\.0\.1:\d+)/);
        if (found) resolve(found);
      };
      child.stdout.on('data', inspect);
      child.once('exit', code => reject(new Error(`pool exited before ready: ${code}`)));
    }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('pool readiness timeout')), 5_000)),
  ]);

  let closed = false;
  return {
    root,
    origin: match[1],
    upstreamOrigin,
    pid: child.pid,
    authObservations,
    upstreamObservations,
    output() { return { stdout, stderr }; },
    async close() {
      if (closed) return;
      closed = true;
      if (child.exitCode === null && child.signalCode === null) {
        await new Promise(resolve => {
          let timer;
          const finish = () => { clearTimeout(timer); resolve(); };
          child.once('exit', finish);
          timer = setTimeout(() => { if (child.exitCode === null) child.kill('SIGKILL'); finish(); }, 1_000);
          child.kill('SIGTERM');
        });
      }
      await closeServer(upstreamServer);
      await closeServer(authServer);
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
