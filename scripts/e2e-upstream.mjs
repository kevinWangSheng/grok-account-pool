// L2 journey e2e — fake cli-chat-proxy upstream.
//
// TEST INFRASTRUCTURE ONLY. Injected into the real production server through the
// existing GROK_POOL_UPSTREAM env override, so the genuine gateway forwards to it.
//
// - Streams a minimal valid SSE response (modeled on test/helpers/mock-upstream.mjs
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

  // A realistic grok 0.2.112 SSE stream, not a minimal one. The live stream wraps its output in
  // item/part lifecycle events, several of which end in `.completed` — an earlier tracker counted
  // those as response terminals and recorded successful responses as failures. Every fake here
  // emitted a single-part stream, so no test could reproduce it. Keep the part events.
  // The trailing bearer tail lets a journey assert which account served the request without
  // exposing the full token; the response-level terminal carries the usage payload.
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
  const frame = payload => response.write(`data: ${JSON.stringify(payload)}\n\n`);
  frame({ type: 'response.created' });
  frame({ type: 'response.in_progress' });
  frame({ type: 'response.output_item.added', output_index: 0 });
  frame({ type: 'response.reasoning_summary_part.added', output_index: 0 });
  frame({ type: 'response.reasoning_summary_part.completed', output_index: 0 });
  frame({ type: 'response.content_part.added', output_index: 0 });
  frame({ type: 'output_text.delta', text: `echo:${bearer.slice(-6)}` });
  frame({ type: 'response.content_part.done', output_index: 0 });
  frame({ type: 'response.output_item.completed', output_index: 0 });
  frame({ type: 'response.completed', response: { usage: { input_tokens: 12, output_tokens: 8, total_tokens: 20 } } });
  response.write('data: [DONE]\n\n');
  response.end();
});

server.listen(PORT, '127.0.0.1', () => process.stdout.write(`[e2e-upstream] listening on http://127.0.0.1:${PORT}\n`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
