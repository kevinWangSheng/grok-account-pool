import assert from 'node:assert/strict';
import test from 'node:test';

import { standardScenarios, startMockUpstream } from '../src/evidence/mock-upstream.mjs';

async function withServer(run) {
  const server = await startMockUpstream(standardScenarios);
  try { await run(server.origin); } finally { await server.close(); }
}

test('mock upstream produces deterministic successful SSE', async () => {
  await withServer(async origin => {
    const first = await (await fetch(`${origin}/v1/responses?scenario=success`)).text();
    const second = await (await fetch(`${origin}/v1/responses?scenario=success`)).text();
    assert.equal(first, second);
    assert.equal(first, 'data: {"type":"delta","text":"one"}\n\ndata: [DONE]\n\n');
  });
});

test('mock upstream selects status, headers, and body', async () => {
  await withServer(async origin => {
    const response = await fetch(`${origin}/v1/responses?scenario=selectedStatus`);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('retry-after'), '3');
    assert.deepEqual(await response.json(), { error: 'rate-limited' });
  });
});

test('mock upstream exposes malformed and partial-disconnect boundaries', async () => {
  await withServer(async origin => {
    const malformed = await (await fetch(`${origin}/?scenario=malformed`)).text();
    assert.match(malformed, /not-sse/);
    const partial = await fetch(`${origin}/?scenario=partialDisconnect`);
    await assert.rejects(partial.text());
  });
});

test('mock upstream delayed scenario can be aborted and cleaned up', async () => {
  await withServer(async origin => {
    const controller = new AbortController();
    const pending = fetch(`${origin}/?scenario=delayed`, { signal: controller.signal }).then(response => response.text());
    setTimeout(() => controller.abort(), 25);
    await assert.rejects(pending, error => error.name === 'AbortError');
  });
});
