import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { startPhase2Application } from '../src/runtime/application.mjs';
import { InMemoryMasterKeyProvider } from '../src/security/key-provider.mjs';

const headersFor = (clientId, conversationId) => ({
  'content-type': 'application/json',
  'x-grok-pool-client-id': clientId,
  'x-grok-pool-conversation-id': conversationId,
  'x-grok-pool-turn-id': crypto.randomUUID(),
  'x-grok-pool-conversation-operation': 'new',
  'x-grok-pool-client-version': '0.2.93',
});

test('M01-V01 independently reconciles a 100-request assembled graph and resource bounds', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'm01-gateway-verifier-')); const dataDir = path.join(root, 'state');
  let active = 0; let maximumActive = 0;
  const upstream = http.createServer(async (_request, response) => {
    active += 1; maximumActive = Math.max(maximumActive, active); await new Promise(resolve => setTimeout(resolve, 10)); active -= 1;
    response.writeHead(200, { 'content-type': 'text/event-stream' }); response.end('data: {"type":"response.completed"}\n\n');
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const application = await startPhase2Application({
    config: { dataDir, host: '127.0.0.1', modelPort: 0, managementPort: 0, schemaMinVersion: 5, schemaMaxVersion: 5, requestTimeoutMs: 2000, idleStreamTimeoutMs: 1000, shutdownGraceMs: 1000, modelConcurrency: 32, managementConcurrency: 2, modelBodyBytes: 1024, managementBodyBytes: 1024, headerBytes: 8192 },
    upstreamBaseUrl: `http://127.0.0.1:${upstream.address().port}`, keyProvider: new InMemoryMasterKeyProvider(), pseudonymKey: 'm01-verifier-pseudonym-key-32-bytes', scheduler: { perAccountLimit: 4, globalLimit: 32, maxQueued: 100, queueTimeoutMs: 1000, pollIntervalMs: 1 },
  });
  t.after(async () => { if (application.runtime.state !== 'stopped') await application.shutdown(); upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve)); await fs.rm(root, { recursive: true, force: true }); });
  for (let index = 0; index < 10; index += 1) {
    const account = application.store.createAccount({ upstreamIdentityHash: crypto.createHash('sha256').update(`m01-verifier-${index}`).digest('hex'), authorizationState: 'authorized', healthState: 'healthy', weight: index + 1 });
    await application.vault.put({ accountId: account.id, expectedGeneration: 0, credentials: { accessToken: `verifier-access-${index}`, expiresAt: '2099-01-01T00:00:00.000Z' } });
  }
  const endpoint = `http://127.0.0.1:${application.address().port}/responses`; const clientId = crypto.randomUUID(); const canary = 'm01-private-content-canary';
  const responses = await Promise.all(Array.from({ length: 100 }, async () => {
    const response = await fetch(endpoint, { method: 'POST', headers: headersFor(clientId, crypto.randomUUID()), body: JSON.stringify({ prompt: canary }) });
    return { status: response.status, body: await response.text() };
  }));
  assert.equal(responses.every(item => item.status === 200 && item.body === 'data: {"type":"response.completed"}\n\n'), true);
  const scalar = sql => application.store.rawForVerification(sql)[0].count;
  assert.deepEqual({ conversations: scalar('SELECT count(*) AS count FROM conversations'), turns: scalar('SELECT count(*) AS count FROM turns'), requests: scalar('SELECT count(*) AS count FROM requests'), attempts: scalar('SELECT count(*) AS count FROM attempts'), bindings: scalar('SELECT count(*) AS count FROM bindings'), admissions: scalar('SELECT count(*) AS count FROM scheduler_admissions') }, { conversations: 100, turns: 100, requests: 100, attempts: 100, bindings: 100, admissions: 100 });
  assert.equal(scalar("SELECT count(*) AS count FROM turns WHERE state!='completed'"), 0); assert.equal(scalar("SELECT count(*) AS count FROM requests WHERE state!='completed'"), 0); assert.equal(scalar("SELECT count(*) AS count FROM attempts WHERE state!='completed'"), 0); assert.equal(scalar("SELECT count(*) AS count FROM scheduler_admissions WHERE state!='released'"), 0);
  assert.equal(scalar('SELECT count(*) AS count FROM requests r LEFT JOIN turns t ON t.id=r.turn_id WHERE t.id IS NULL'), 0); assert.equal(scalar('SELECT count(*) AS count FROM attempts a LEFT JOIN requests r ON r.id=a.request_id WHERE r.id IS NULL'), 0);
  const timelines = application.store.rawForVerification('SELECT request_id,count(*) AS count FROM events GROUP BY request_id'); assert.equal(timelines.length, 100); assert.equal(timelines.every(row => row.count >= 12), true);
  assert.equal(application.store.rawForVerification('SELECT payload_json FROM events').some(row => row.payload_json.includes(canary) || row.payload_json.includes('verifier-access')), false);
  assert.ok(maximumActive > 1); assert.ok(maximumActive <= 32); assert.equal((await application.runtime.checkHealth()).ready, true);
});
