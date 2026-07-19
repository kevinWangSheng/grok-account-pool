// L2 journey e2e — fake cli-chat-proxy upstream.
//
// TEST INFRASTRUCTURE ONLY. Injected into the real production server through the
// existing GROK_POOL_UPSTREAM env override, so the genuine gateway forwards to it.
//
// - Streams a minimal valid SSE response (modeled on src/evidence/mock-upstream.mjs
//   `success` scenario) so the gateway records a completed model request.
// - Distinguishes accounts by the forwarded Authorization bearer token.
// - Injects HTTP 429 with a `subscription:free-usage-exhausted` body for chosen
//   accounts via /_control (drives the cooldown/migration journey, J6).
// - Emits an authoritative token `usage` payload on the terminal event so the
//   gateway's accounting ledger records per-account usage observations (J9 asserts
//   these diverge on Activity › Usage; J6 rides the same successful-stream path).
//
// SSE completion semantics mirror the existing mock upstream and the token-usage
// shape the protocol transport parses (`response.usage.{input,output,total}_tokens`).

import http from 'node:http';

const PORT = Number(process.env.E2E_UPSTREAM_PORT || 4261);
const EXHAUSTION_CODE = 'subscription:free-usage-exhausted';

// Set of Authorization bearer values (or 'all') that should receive a 429.
let exhausted = new Set();
const seen = new Map(); // bearer → request count (per-account distinction for J9)

const json = (response, status, body) => { response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); response.end(JSON.stringify(body)); };

async function readBody(request) { const chunks = []; for await (const chunk of request) chunks.push(chunk); return Buffer.concat(chunks).toString('utf8'); }

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://127.0.0.1:${PORT}`);
  const bearer = (request.headers.authorization || '').replace(/^Bearer\s+/i, '');

  // ---- control plane (test-only) ----
  if (request.method === 'POST' && url.pathname === '/_control') {
    const patch = JSON.parse((await readBody(request)) || '{}');
    if (Array.isArray(patch.exhaust)) exhausted = new Set(patch.exhaust);
    if (patch.exhaustAll === true) exhausted = new Set(['all']);
    return json(response, 200, { ok: true, exhausted: [...exhausted] });
  }
  if (request.method === 'POST' && url.pathname === '/_reset') { exhausted = new Set(); seen.clear(); return json(response, 200, { ok: true }); }
  if (url.pathname === '/_health') return json(response, 200, { ok: true });
  if (url.pathname === '/_seen') return json(response, 200, { seen: Object.fromEntries(seen) });

  // Drain the request body (the gateway forwards the CLI payload).
  await readBody(request);
  seen.set(bearer, (seen.get(bearer) ?? 0) + 1);

  if (exhausted.has('all') || exhausted.has(bearer)) {
    response.writeHead(429, { 'content-type': 'application/json', 'retry-after': '600' });
    response.end(JSON.stringify({ error: { code: EXHAUSTION_CODE, message: 'free usage exhausted' } }));
    return;
  }

  // Minimal successful SSE stream. The trailing bearer tail lets a journey assert
  // which account served the request without exposing the full token. The terminal
  // event carries a token-usage payload so the gateway records a usage observation
  // attributed to the serving account.
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
  response.write(`data: ${JSON.stringify({ type: 'output_text.delta', text: `echo:${bearer.slice(-6)}` })}\n\n`);
  response.write(`data: ${JSON.stringify({ type: 'response.completed', response: { usage: { input_tokens: 12, output_tokens: 8, total_tokens: 20 } } })}\n\n`);
  response.write('data: [DONE]\n\n');
  response.end();
});

server.listen(PORT, '127.0.0.1', () => process.stdout.write(`[e2e-upstream] listening on http://127.0.0.1:${PORT}\n`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
