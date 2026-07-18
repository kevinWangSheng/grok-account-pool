import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  EventReconciler, RestoreConfirmation, SnapshotCollection, assertCleanupInventory, assertPhase3Coverage,
  auditManagementCoverage, checkThresholds, compareArtifactBaseline, completePhase3Manifest,
  createContractCoverageFixture, createManagementDataset, createOpaqueCursor, createVisualBaselineResult,
  loadManagementContract, measureCompressedAssets, parseOpaqueCursor, phase3FixtureCatalog,
  phase3HarnessCatalog, scanDownload, scanSecurityChannels, validateManagementContract,
  validateManagementRequest,
} from '../src/evidence/phase3-harness.mjs';

test('canonical management contract covers every required operation and boundary owner', () => {
  const result = validateManagementContract(loadManagementContract());
  assert.deepEqual(result, { ok: true, errors: [], operations: phase3HarnessCatalog.requiredOperations.length });
  const missing = loadManagementContract();
  delete missing.paths['/events'];
  assert.match(validateManagementContract(missing).errors.join('\n'), /subscribeEvents/);
});

test('line coverage audit binds every operation or event to requirements, owners, M11 workflows, states, verifier, and evidence', () => {
  const contract = loadManagementContract();
  const rows = createContractCoverageFixture(contract);
  const requiredRequirements = [
    ...Array.from({ length: 13 }, (_, index) => `M10-R${String(index + 1).padStart(2, '0')}`),
    ...Array.from({ length: 14 }, (_, index) => `M11-R${String(index + 1).padStart(2, '0')}`),
  ];
  const result = auditManagementCoverage({ contract, rows, requiredRequirements, requireAllStates: true });
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.rows, phase3HarnessCatalog.requiredOperations.length);
  assert.equal(result.operations, phase3HarnessCatalog.requiredOperations.length);
  assert.equal(result.requirements, requiredRequirements.length);

  const missingOperation = auditManagementCoverage({ contract, rows: rows.slice(1) });
  assert.match(missingOperation.errors.join('\n'), /missing coverage operation getCompatibility/);
  const missingOwner = structuredClone(rows);
  missingOwner.find(row => row.endpoint.operationId === 'getDashboard').backendOwners = [];
  assert.match(auditManagementCoverage({ contract, rows: missingOwner }).errors.join('\n'), /missing backend owner M01/);
  const missingEvent = structuredClone(rows);
  missingEvent.find(row => row.endpoint.operationId === 'subscribeEvents').eventTypes = [];
  assert.match(auditManagementCoverage({ contract, rows: missingEvent }).errors.join('\n'), /missing event types/);
  const missingEvidence = structuredClone(rows);
  missingEvidence[0].evidence = '';
  assert.match(auditManagementCoverage({ contract, rows: missingEvidence }).errors.join('\n'), /missing evidence/);
});

test('deterministic management datasets cover declared account and large-data fixtures', () => {
  for (const accounts of [0, 1, 2, 10, 100, 1_000]) {
    const left = createManagementDataset({ accounts, requests: 3, sessions: 2, events: 4, seed: 51 });
    const right = createManagementDataset({ accounts, requests: 3, sessions: 2, events: 4, seed: 51 });
    assert.deepEqual(left, right);
    assert.equal(left.accounts.length, accounts);
  }
  const large = createManagementDataset(phase3HarnessCatalog.largeDataset);
  assert.deepEqual({ accounts: large.accounts.length, requests: large.requests.length, sessions: large.sessions.length, events: large.events.length }, phase3HarnessCatalog.largeDataset);
});

test('fixture catalog declares the complete reusable Phase 3 fault and data dimensions without claiming assembled proof', () => {
  assert.equal(phase3FixtureCatalog.fixtureKind, 'simulated');
  assert.deepEqual(phase3FixtureCatalog.accountCounts, [0, 1, 2, 10, 100, 1_000]);
  for (const required of ['authorization-invalid', 'removed', 'recovery-probe']) assert.ok(phase3FixtureCatalog.accountStates.includes(required));
  for (const required of ['concurrent-write', 'retention-delete', 'restart-recovery']) assert.ok(phase3FixtureCatalog.requestSessionCases.includes(required));
  for (const required of ['stale-precondition', 'schema-mismatch', 'version-mismatch']) assert.ok(phase3FixtureCatalog.apiFailures.includes(required));
  for (const required of ['resume', 'slow-consumer', 'bounded-backlog', 'overflow']) assert.ok(phase3FixtureCatalog.liveCases.includes(required));
  assert.deepEqual(phase3FixtureCatalog.resourceCounts, phase3HarnessCatalog.largeDataset);
});

test('opaque cursors preserve snapshot semantics and reject tampering', () => {
  const cursor = createOpaqueCursor({ snapshot: 'snap-1', sort: ['occurredAt', 'id'], after: ['2026-07-17T00:00:00Z', 'req-2'] });
  assert.equal(parseOpaqueCursor(cursor).snapshot, 'snap-1');
  assert.throws(() => parseOpaqueCursor(`${cursor.slice(0, -1)}x`), /signature/);
  assert.throws(() => parseOpaqueCursor('not-a-cursor'), /invalid-cursor/);
});

test('management protection rejects origin, token, size, precondition, and idempotency faults', () => {
  assert.deepEqual(validateManagementRequest(), { accepted: true, status: 200, code: 'accepted' });
  assert.equal(validateManagementRequest({ origin: 'https://foreign.invalid' }).code, 'forbidden-origin');
  assert.equal(validateManagementRequest({ bodyBytes: 2_000_000 }).code, 'request-too-large');
  assert.equal(validateManagementRequest({ method: 'PATCH' }).code, 'invalid-request-token');
  assert.equal(validateManagementRequest({ method: 'PATCH', requestToken: 'fixture-request-token' }).code, 'precondition-required');
  assert.equal(validateManagementRequest({ method: 'PATCH', requestToken: 'fixture-request-token', ifMatch: 'rev-1', idempotencyKey: 'short' }).code, 'invalid-idempotency-key');
  assert.deepEqual(validateManagementRequest({ method: 'PATCH', requestToken: 'fixture-request-token', ifMatch: 'rev-1', idempotencyKey: 'fixture-key-00000001' }), { accepted: true, status: 200, code: 'accepted' });
});

test('snapshot pages remain stable while a later snapshot observes concurrent retention and inserts', () => {
  const collection = new SnapshotCollection();
  const initial = Array.from({ length: 11 }, (_, index) => ({ id: index }));
  const before = collection.create(initial);
  const after = collection.create([{ id: 99 }, ...initial.slice(3)]);
  const first = collection.page({ snapshotId: before, limit: 5 });
  const second = collection.page({ snapshotId: before, after: first.nextAfter, limit: 6 });
  assert.deepEqual([...first.items, ...second.items].map(item => item.id), initial.map(item => item.id));
  assert.deepEqual(collection.page({ snapshotId: after, limit: 20 }).items.map(item => item.id), [99, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('restore confirmation rejects tamper, expiry, and replay before a destructive operation', () => {
  let now = 1_000;
  const confirmations = new RestoreConfirmation({ clock: () => now });
  const first = confirmations.preflight({ backupId: 'backup-1', effect: 'replace-active-state', ttlMs: 10 });
  assert.deepEqual(confirmations.confirm(first.confirmation), { accepted: true, backupId: 'backup-1', effect: 'replace-active-state' });
  assert.throws(() => confirmations.confirm(first.confirmation), /replayed/);
  const expiring = confirmations.preflight({ backupId: 'backup-2', effect: 'replace-active-state', ttlMs: 10 });
  now = 1_011;
  assert.throws(() => confirmations.confirm(expiring.confirmation), /expired/);
  const [payload, signature] = expiring.confirmation.split('.');
  const changedSignature = `${signature[0] === 'a' ? 'b' : 'a'}${signature.slice(1)}`;
  assert.throws(() => confirmations.confirm(`${payload}.${changedSignature}`), /signature/);
});

test('live reconciler detects duplicates, gaps, overflow, and snapshot recovery', () => {
  const reconciler = new EventReconciler({ maxBacklog: 2 });
  assert.equal(reconciler.push({ sequence: 0 }).disposition, 'accepted');
  assert.equal(reconciler.push({ sequence: 0 }).disposition, 'duplicate');
  assert.deepEqual(reconciler.push({ sequence: 2 }), { disposition: 'gap', expected: 1, actual: 2 });
  assert.equal(reconciler.push({ sequence: 1 }).disposition, 'accepted');
  assert.equal(reconciler.push({ sequence: 2 }).disposition, 'overflow');
  assert.deepEqual(reconciler.reconcile(9), { disposition: 'reconciled', sequence: 9 });
  assert.equal(reconciler.push({ sequence: 10 }).disposition, 'accepted');
});

test('assembled Phase 3 coverage rejects missing surfaces, engines, states, channels, and thresholds', () => {
  assert.deepEqual(assertPhase3Coverage(completePhase3Manifest), { ok: true, errors: [] });
  const incomplete = assertPhase3Coverage({ surfaces: ['dashboard'], browserEngines: ['chromium'] });
  assert.equal(incomplete.ok, false);
  assert.match(incomplete.errors.join('\n'), /missing surfaces accounts/);
  assert.match(incomplete.errors.join('\n'), /missing independent browser engine webkit/);
  assert.throws(() => assertPhase3Coverage({ ...completePhase3Manifest, note: 'Authorization: Bearer syntheticsecret123' }), /bearer-token/);
});

test('multi-channel canary scanner covers every declared privacy channel and attributes findings', () => {
  const clean = Object.fromEntries(phase3FixtureCatalog.securityChannels.map(channel => [channel, { kind: 'synthetic', safe: true }]));
  assert.deepEqual(scanSecurityChannels(clean), { ok: true, scanned: [...phase3FixtureCatalog.securityChannels].sort(), findings: [] });
  const contaminated = structuredClone(clean);
  contaminated.dom = 'fixture_prompt_canary';
  contaminated['url-history'] = 'oauth_state=syntheticstate123';
  contaminated.log = 'Authorization: Bearer syntheticsecret123';
  assert.deepEqual(scanSecurityChannels(contaminated).findings, [
    { channel: 'dom', canary: 'prompt-content' },
    { channel: 'log', canary: 'bearer-token' },
    { channel: 'url-history', canary: 'oauth-state' },
  ]);
  const incomplete = scanSecurityChannels({ api: { safe: true } });
  assert.equal(incomplete.ok, false);
  assert.match(incomplete.findings.map(item => `${item.channel}:${item.canary}`).join('\n'), /screenshot:channel-not-scanned/);
});

test('cleanup inventory requires every temporary resource class and rejects any remaining resource', () => {
  const clean = Object.fromEntries(phase3FixtureCatalog.cleanupResources.map(kind => [kind, 0]));
  assert.deepEqual(assertCleanupInventory(clean), { ok: true, errors: [], checked: 12 });
  const leaked = { ...clean, sockets: ['127.0.0.1:4173'], browserProfiles: 1 };
  assert.deepEqual(assertCleanupInventory(leaked).errors, ['cleanup leak sockets:1', 'cleanup leak browserProfiles:1']);
  const incomplete = { ...clean };
  delete incomplete.keys;
  assert.match(assertCleanupInventory(incomplete).errors.join('\n'), /missing cleanup inventory keys/);
});

test('production assets remain inside the predeclared compressed shell budget', { skip: !fs.existsSync(path.resolve('dist/web')) }, () => {
  const report = measureCompressedAssets(path.resolve('dist/web'));
  assert.ok(report.files.length >= 2);
  assert.ok(report.compressedBytes <= completePhase3Manifest.thresholds.assetBytes, `${report.compressedBytes} compressed bytes`);
});

test('asset measurement is deterministic and includes JavaScript and CSS only', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'phase3-assets-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, 'app.js'), 'export const value = 42;');
  fs.writeFileSync(path.join(directory, 'app.css'), ':root{color:black}');
  fs.writeFileSync(path.join(directory, 'ignored.txt'), 'not an asset');
  const report = measureCompressedAssets(directory);
  assert.deepEqual(report.files.map(file => file.file), ['app.css', 'app.js']);
  assert.ok(report.compressedBytes > 0);
});

test('download, visual baseline, and threshold controls detect intentional negative products', () => {
  assert.deepEqual(scanDownload({ filename: 'diagnostics-20260717.json', bytes: '{"kind":"synthetic"}' }), { filename: 'diagnostics-20260717.json', bytes: 20, safe: true });
  assert.throws(() => scanDownload({ filename: '../unsafe.json', bytes: '{}' }), /unsafe-download/);
  assert.throws(() => scanDownload({ filename: 'unsafe.json', bytes: 'Authorization: Bearer syntheticsecret123' }), /bearer-token/);
  assert.equal(compareArtifactBaseline(Buffer.from('same'), Buffer.from('same')).matches, true);
  assert.equal(compareArtifactBaseline(Buffer.from('changed'), Buffer.from('same')).matches, false);
  assert.deepEqual(checkThresholds({ apiP95: 90, liveP95: 450 }, { apiP95: 100, liveP95: 500 }), { ok: true, failures: [] });
  assert.deepEqual(checkThresholds({ apiP95: 101 }, { apiP95: 100, liveP95: 500 }), { ok: false, failures: ['apiP95:101>100', 'liveP95:missing'] });
});

test('visual result model separates automated pixel evidence, semantic accessibility, and required human review', () => {
  const matching = createVisualBaselineResult({
    baseline: Buffer.from('same'), actual: Buffer.from('same'), browser: 'chromium',
    viewport: { width: 1440, height: 1000 }, diffPixels: 0, totalPixels: 1_440_000,
  });
  assert.equal(matching.automatedVisual, 'pass');
  assert.equal(matching.byteIdentical, true);
  assert.equal(matching.semanticAccessibility, 'not-evaluated');
  assert.equal(matching.humanReview, 'required');
  const changed = createVisualBaselineResult({
    baseline: Buffer.from('baseline'), actual: Buffer.from('changed'), browser: 'webkit',
    viewport: { width: 390, height: 844 }, diffPixels: 20, totalPixels: 329_160,
    maxDiffPixels: 10, maxDiffRatio: 0.0001, semanticResult: 'pass', humanReview: 'pending',
  });
  assert.equal(changed.automatedVisual, 'fail');
  assert.equal(changed.byteIdentical, false);
  assert.equal(changed.semanticAccessibility, 'pass');
  assert.equal(changed.humanReview, 'pending');
});
