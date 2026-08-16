import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createManagementHandler } from '../src/management/transport.mjs';
import { webContentSecurityPolicy } from '../src/management/web-assets.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = path.join(root, 'dist', 'web');
const port = Number(process.env.PHASE3_FIXTURE_PORT ?? 4173);
const origin = `http://127.0.0.1:${port}`;
const transportRuntime = {
  status: () => ({ state: 'ready', ready: true, activeRequests: 0 }),
  admit: () => ({ id: 'fixture-management-admission', signal: new AbortController().signal, finish() {} }),
};
const t01Handler = createManagementHandler({
  origin, runtime: transportRuntime, protectionKey: Buffer.alloc(32, 0x54),
  config: { requestTimeoutMs: 5_000, managementRateWindowMs: 60_000, managementRateLimit: 1_000, managementConcurrency: 32, managementBodyBytes: 1024 * 1024 },
  productVersion: '0.1.0-t01-fixture',
});
const t01Paths = new Set(['/compatibility', '/protection', '/openapi.json', '/registry', '/transport/health']);

/* ------------------------------------------------------------------ *
 * Deterministic fixture pool (mirrors the approved visual baselines) *
 * ------------------------------------------------------------------ */

const T0 = '2026-07-18T09:41:22.000Z';

function baseAccounts() {
  return [
    {
      id: 'acct-3f9a2c81d4e5b706', label: 'personal-main', state: 'enabled', authorization: 'authorized', health: 'healthy',
      plan: 'GrokPro', planQuality: 'authoritative',
      priority: 0, weight: 1.0, revision: 'revision-12', credentialPresent: true,
      quota: { source: 'upstream', quality: 'authoritative', freshness: 'fresh', observedAt: T0 },
      usage: { totals: { input: 986_000, output: 471_000, reasoning: 84_000, cached: 152_000, total: 1_457_000 }, observationCount: 1204, qualities: ['authoritative'], freshness: ['fresh'] },
      capacity: { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh', observedAt: T0, source: 'upstream' },
      profile: { planClass: 'pro', profileSource: 'verified-id-token', planSource: 'provider', capabilities: ['chat', 'vision'], capabilitiesSource: 'provider', quality: 'authoritative', freshness: 'fresh', observedAt: T0, freshUntil: null, authorizedAt: '2026-07-02T14:20:00.000Z', refreshedAt: '2026-07-18T09:12:00.000Z', lastErrorClass: null },
      scheduling: { eligible: true, reasons: ['eligible'], priority: 0, configuredWeight: 1.0, effectiveWeight: 1.0, capacityClass: 'available', capacityQuality: 'authoritative', capacityFreshness: 'fresh', capacityTreatment: 'available', active: 2, limit: 4, schedulerHealth: { state: 'healthy', cooldownUntil: null, probeInFlight: false } },
      updatedAt: T0,
    },
    {
      id: 'acct-8b16f0a9c2d3e415', label: 'backup-pro', state: 'enabled', authorization: 'authorized', health: 'healthy',
      plan: 'SuperGrokLite', planQuality: 'authoritative',
      priority: 0, weight: 1.0, revision: 'revision-7', credentialPresent: true,
      quota: { source: 'upstream', quality: 'authoritative', freshness: 'fresh', observedAt: T0 },
      usage: { totals: { input: 238_000, output: 147_000, total: 385_000 }, observationCount: 2891, qualities: ['authoritative'], freshness: ['fresh'] },
      capacity: { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh', observedAt: T0, source: 'upstream' },
      profile: { planClass: 'pro', profileSource: 'verified-id-token', planSource: 'provider', capabilities: ['chat'], capabilitiesSource: 'provider', quality: 'authoritative', freshness: 'fresh', observedAt: T0, freshUntil: null, authorizedAt: '2026-07-05T10:02:00.000Z', refreshedAt: '2026-07-18T08:31:00.000Z', lastErrorClass: null },
      scheduling: { eligible: true, reasons: ['eligible'], priority: 0, configuredWeight: 1.0, effectiveWeight: 1.0, capacityClass: 'available', capacityQuality: 'authoritative', capacityFreshness: 'fresh', capacityTreatment: 'available', active: 1, limit: 4, schedulerHealth: { state: 'healthy', cooldownUntil: null, probeInFlight: false } },
      updatedAt: T0,
    },
    {
      id: 'acct-c47d19e6f8a2b530', label: 'work-alt', state: 'enabled', authorization: 'authorized', health: 'cooldown',
      priority: 0, weight: 0.5, revision: 'revision-21', credentialPresent: true,
      quota: { source: 'upstream', quality: 'authoritative', freshness: 'fresh', observedAt: T0 },
      usage: { totals: { input: 96_000, output: 41_000, total: 137_000 }, observationCount: 640, qualities: ['authoritative'], freshness: ['fresh'] },
      capacity: { capacityClass: 'quota-exhausted', quality: 'authoritative', freshness: 'fresh', observedAt: T0, source: 'upstream' },
      profile: { planClass: 'free', profileSource: 'verified-id-token', planSource: 'provider', capabilities: ['chat'], capabilitiesSource: 'provider', quality: 'authoritative', freshness: 'fresh', observedAt: T0, freshUntil: null, authorizedAt: '2026-07-11T16:44:00.000Z', refreshedAt: '2026-07-18T09:02:00.000Z', lastErrorClass: null },
      scheduling: { eligible: false, reasons: ['health-cooldown', 'capacity-quota-exhausted'], priority: 0, configuredWeight: 0.5, effectiveWeight: 0, capacityClass: 'quota-exhausted', capacityQuality: 'authoritative', capacityFreshness: 'fresh', capacityTreatment: 'quota-exhausted', active: 0, limit: 4, schedulerHealth: { state: 'cooldown', cooldownUntil: '2026-07-18T10:12:00.000Z', probeInFlight: false } },
      updatedAt: T0,
    },
    {
      id: 'acct-91e5d3b7a0c4f682', label: 'spare-01', state: 'enabled', authorization: 'reauthorization-required', health: 'unknown',
      priority: 0, weight: 1.0, revision: 'revision-41', credentialPresent: true,
      quota: { source: 'unobserved', quality: 'unknown', freshness: 'missing', observedAt: null },
      usage: { totals: {}, observationCount: 0, qualities: ['unknown'], freshness: ['unknown'] },
      capacity: { capacityClass: 'authorization-invalid', quality: 'unknown', freshness: 'missing', observedAt: null, source: 'unobserved' },
      profile: { planClass: 'free', profileSource: 'derived', planSource: 'derived', capabilities: ['chat', 'vision'], capabilitiesSource: 'derived', quality: 'derived', freshness: 'stale', observedAt: '2026-07-12T08:00:00.000Z', freshUntil: null, authorizedAt: '2026-07-02T14:20:00.000Z', refreshedAt: '2026-07-17T22:04:00.000Z', lastErrorClass: 'refresh-rejected' },
      scheduling: { eligible: false, reasons: ['authorization-reauthorization-required'], priority: 0, configuredWeight: 1.0, effectiveWeight: 0, capacityClass: 'authorization-invalid', capacityQuality: 'unknown', capacityFreshness: 'missing', capacityTreatment: 'unavailable', active: 0, limit: 4, schedulerHealth: null },
      updatedAt: T0,
    },
    {
      id: 'acct-6a0b8f24d9e1c753', label: 'spare-02', state: 'draining', authorization: 'authorized', health: 'healthy',
      priority: 0, weight: 1.0, revision: 'revision-9', credentialPresent: true,
      quota: { source: 'upstream', quality: 'authoritative', freshness: 'fresh', observedAt: T0 },
      usage: { totals: { input: 12_000, output: 5_100, total: 17_100 }, observationCount: 88, qualities: ['authoritative'], freshness: ['fresh'] },
      capacity: { capacityClass: 'available', quality: 'authoritative', freshness: 'fresh', observedAt: T0, source: 'upstream' },
      profile: { planClass: 'pro', profileSource: 'verified-id-token', planSource: 'provider', capabilities: ['chat'], capabilitiesSource: 'provider', quality: 'authoritative', freshness: 'fresh', observedAt: T0, freshUntil: null, authorizedAt: '2026-07-06T11:11:00.000Z', refreshedAt: '2026-07-18T07:52:00.000Z', lastErrorClass: null },
      scheduling: { eligible: false, reasons: ['administrative-draining'], priority: 0, configuredWeight: 1.0, effectiveWeight: 0, capacityClass: 'available', capacityQuality: 'authoritative', capacityFreshness: 'fresh', capacityTreatment: 'available', active: 1, limit: 4, schedulerHealth: { state: 'healthy', cooldownUntil: null, probeInFlight: false } },
      updatedAt: T0,
    },
    {
      id: 'acct-d2c7e491b5f0a368', label: 'retired-old', state: 'disabled', authorization: 'unknown', health: 'unknown',
      priority: 0, weight: 1.0, revision: 'revision-3', credentialPresent: false,
      quota: { source: 'unobserved', quality: 'unknown', freshness: 'missing', observedAt: null },
      usage: { totals: {}, observationCount: 0, qualities: ['unknown'], freshness: ['unknown'] },
      capacity: { capacityClass: 'unknown', quality: 'unknown', freshness: 'missing', observedAt: null, source: 'unobserved' },
      profile: null,
      scheduling: { eligible: false, reasons: ['administrative-disabled'], priority: 0, configuredWeight: 1.0, effectiveWeight: 0, capacityClass: 'unknown', capacityQuality: 'unknown', capacityFreshness: 'missing', capacityTreatment: 'unavailable', active: 0, limit: 4, schedulerHealth: null },
      updatedAt: '2026-07-12T09:00:00.000Z',
    },
  ];
}

function baseRequests() {
  return [
    {
      id: 'req-8f21c4a9b6e34d01', turnId: 'turn-01c4a9b6e34d0188', routeClass: 'model', state: 'completed', receivedAt: '2026-07-18T09:40:12.000Z',
      account: { pseudonym: 'acct-3f9a2c81d4e5b706', label: 'personal-main', plan: 'pro', planQuality: 'authoritative' }, accountCount: 1,
      model: 'grok-4', modelCount: 1, attemptCount: 1, durationMs: 1000, failureClass: null,
      tokens: {
        input: { value: 1200, complete: true }, output: { value: 842, complete: true }, reasoning: { value: 312, complete: true },
        cached: { value: 256, complete: true }, total: { value: 2610, complete: true },
      },
      attempts: [
        { id: 'att-01', ordinal: 1, state: 'completed', account: 'acct-3f9a2c81d4e5b706', failureClass: null, outputBoundary: 'complete', sideEffectState: 'none', startedAt: '2026-07-18T09:40:12.000Z', completedAt: '2026-07-18T09:40:13.000Z' },
      ],
      timeline: [
        { id: 'evt-0001', type: 'runtime.request.admitted', sequence: 1, occurredAt: '2026-07-18T09:40:12.000Z', causalEventId: null },
        { id: 'evt-0002', type: 'scheduler.selection.made', sequence: 2, occurredAt: '2026-07-18T09:40:12.100Z', causalEventId: 'evt-0001' },
        { id: 'evt-0003', type: 'runtime.request.completed', sequence: 3, occurredAt: '2026-07-18T09:40:13.000Z', causalEventId: 'evt-0002' },
      ],
      timelineCompleteness: 'complete',
    },
    {
      id: 'req-3ac0d7b2e4f54821', turnId: 'turn-02d7b2e4f5482199', routeClass: 'model', state: 'failed', receivedAt: '2026-07-18T09:33:41.000Z',
      account: { pseudonym: 'acct-91e5d3b7a0c4f682', label: 'spare-01', plan: 'free', planQuality: 'derived' }, accountCount: 2,
      model: 'grok-4', modelCount: 1, attemptCount: 2, durationMs: 4000, failureClass: 'authorization',
      tokens: {
        input: { value: 480, complete: false }, output: { value: null, complete: false }, reasoning: { value: null, complete: false },
        cached: { value: null, complete: false }, total: { value: null, complete: false },
      },
      attempts: [
        { id: 'att-02', ordinal: 1, state: 'failed', account: 'acct-c47d19e6f8a2b530', failureClass: 'rate-limit', outputBoundary: 'no-output', sideEffectState: 'none', startedAt: '2026-07-18T09:33:41.000Z', completedAt: '2026-07-18T09:33:42.000Z' },
        { id: 'att-03', ordinal: 2, state: 'failed', account: 'acct-91e5d3b7a0c4f682', failureClass: 'authorization', outputBoundary: 'partial-output', sideEffectState: 'possible', startedAt: '2026-07-18T09:33:43.000Z', completedAt: '2026-07-18T09:33:44.000Z' },
      ],
      timeline: [
        { id: 'evt-0004', type: 'runtime.request.admitted', sequence: 1, occurredAt: '2026-07-18T09:33:41.000Z', causalEventId: null },
        { id: 'evt-0005', type: 'scheduler.health.changed', sequence: 2, occurredAt: '2026-07-18T09:33:42.000Z', causalEventId: 'evt-0004' },
        { id: 'evt-0006', type: 'recovery.decision.made', sequence: 3, occurredAt: '2026-07-18T09:33:44.500Z', causalEventId: 'evt-0005' },
        { id: 'evt-0007', type: 'runtime.request.completed', sequence: 4, occurredAt: '2026-07-18T09:33:45.000Z', causalEventId: 'evt-0006' },
      ],
      timelineCompleteness: 'complete',
    },
    {
      id: 'req-7d02e8c3f5a65932', turnId: 'turn-03e8c3f5a6593200', routeClass: 'model-auxiliary', state: 'running', receivedAt: '2026-07-18T09:41:02.000Z',
      account: { pseudonym: 'acct-8b16f0a9c2d3e415', label: 'backup-pro', plan: 'pro', planQuality: 'authoritative' }, accountCount: 1,
      model: null, modelCount: 0, attemptCount: 1, durationMs: null, failureClass: null,
      tokens: {
        input: { value: null, complete: false }, output: { value: null, complete: false }, reasoning: { value: null, complete: false },
        cached: { value: null, complete: false }, total: { value: null, complete: false },
      },
      attempts: [
        { id: 'att-04', ordinal: 1, state: 'running', account: 'acct-8b16f0a9c2d3e415', failureClass: null, outputBoundary: 'partial-output', sideEffectState: 'unknown', startedAt: '2026-07-18T09:41:02.000Z', completedAt: null },
      ],
      timeline: [
        { id: 'evt-0008', type: 'runtime.request.admitted', sequence: 1, occurredAt: '2026-07-18T09:41:02.000Z', causalEventId: null },
      ],
      timelineCompleteness: 'retention-gap',
    },
    {
      id: 'req-1be4f9d4a6b77043', turnId: 'turn-04f9d4a6b7704311', routeClass: 'management', state: 'cancelled', receivedAt: '2026-07-18T08:12:55.000Z',
      account: null, accountCount: 0,
      model: null, modelCount: 0, attemptCount: 0, durationMs: 1000, failureClass: null,
      tokens: {
        input: { value: null, complete: false }, output: { value: null, complete: false }, reasoning: { value: null, complete: false },
        cached: { value: null, complete: false }, total: { value: null, complete: false },
      },
      attempts: [],
      timeline: [
        { id: 'evt-0009', type: 'runtime.request.admitted', sequence: 1, occurredAt: '2026-07-18T08:12:55.000Z', causalEventId: null },
        { id: 'evt-0010', type: 'runtime.request.completed', sequence: 2, occurredAt: '2026-07-18T08:12:56.000Z', causalEventId: 'evt-0009' },
      ],
      timelineCompleteness: 'complete',
    },
  ];
}

function baseSessions() {
  return [
    { id: 'b2c4d6e8-1a2b-4c5d-8e9f-0a1b2c3d4e01', parentId: null, state: 'active', contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'observed-account-bound', version: 14, updatedAt: '2026-07-18T09:40:12.000Z' },
    { id: 'c3d5e7f9-2b3c-4d5e-9f0a-1b2c3d4e5f02', parentId: null, state: 'active', contextQuality: 'compacted', ownershipQuality: 'portable', version: 8, updatedAt: '2026-07-18T09:22:03.000Z' },
    { id: 'd4e6f8a0-3c4d-4e5f-0a1b-2c3d4e5f6a03', parentId: 'b2c4d6e8-1a2b-4c5d-8e9f-0a1b2c3d4e01', state: 'completed', contextQuality: 'upstream-only', ownershipQuality: 'non-portable', version: 3, updatedAt: '2026-07-17T22:12:41.000Z' },
  ];
}

function sessionDetail(id) {
  const base = baseSessions().find(session => session.id === id);
  if (!base) return null;
  return {
    ...base,
    binding: base.state === 'active' ? { account: 'acct-3f9a2c81d4e5b706', state: 'active', version: 4 } : null,
    turns: [
      { id: 'turn-01c4a9b6e34d0188', operation: 'continue', state: 'completed', contextQuality: base.contextQuality, createdAt: '2026-07-18T09:39:00.000Z', updatedAt: '2026-07-18T09:40:13.000Z' },
      { id: 'turn-00b3a8c5d24e0177', operation: base.parentId ? 'fork' : 'new', state: 'completed', contextQuality: base.contextQuality, createdAt: '2026-07-18T08:55:00.000Z', updatedAt: '2026-07-18T09:00:00.000Z' },
    ],
    recoveries: base.id.startsWith('c3d5') ? [{ turnId: 'turn-00b3a8c5d24e0177', previousState: 'interrupted', recoveredState: 'resumed', reason: 'process-restart', recoveredAt: '2026-07-18T09:05:00.000Z' }] : [],
    usage: [{ observationId: 'use-0042', linkedAt: '2026-07-18T09:40:13.000Z' }],
    migrations: base.id.startsWith('b2c4') ? [{ migrationId: 'mig-40ab12cd34ef5601', linkedAt: '2026-07-18T09:41:00.000Z' }] : [],
  };
}

function baseMigrations() {
  return [
    {
      id: 'mig-40ab12cd34ef5601', conversationId: 'b2c4d6e8-1a2b-4c5d-8e9f-0a1b2c3d4e01', turnId: 'turn-01c4a9b6e34d0188',
      sourceAccount: 'acct-91e5d3b7a0c4f682', targetAccount: 'acct-3f9a2c81d4e5b706', state: 'committed', reason: 'authorization-invalid',
      contextQuality: 'complete-cumulative-text-no-compaction', ownershipQuality: 'portable', attemptCount: 1, version: 6,
      createdAt: '2026-07-18T09:36:00.000Z', updatedAt: '2026-07-18T09:41:00.000Z',
      history: [
        { from: '', to: 'proposed', reason: 'authorization-invalid', attemptCount: 0, sequence: 1, occurredAt: '2026-07-18T09:36:00.000Z' },
        { from: 'proposed', to: 'eligible', reason: 'context-verified', attemptCount: 0, sequence: 2, occurredAt: '2026-07-18T09:36:30.000Z' },
        { from: 'eligible', to: 'reconstructing', reason: 'replay-started', attemptCount: 1, sequence: 3, occurredAt: '2026-07-18T09:37:00.000Z' },
        { from: 'reconstructing', to: 'ready', reason: 'replay-complete', attemptCount: 1, sequence: 4, occurredAt: '2026-07-18T09:39:00.000Z' },
        { from: 'ready', to: 'committed', reason: 'binding-committed', attemptCount: 1, sequence: 5, occurredAt: '2026-07-18T09:41:00.000Z' },
      ],
    },
    {
      id: 'mig-12de34ab56cd7802', conversationId: 'c3d5e7f9-2b3c-4d5e-9f0a-1b2c3d4e5f02', turnId: 'turn-00b3a8c5d24e0177',
      sourceAccount: 'acct-c47d19e6f8a2b530', targetAccount: null, state: 'manual-action', reason: 'partial-output-ambiguous',
      contextQuality: 'compacted', ownershipQuality: 'portable', attemptCount: 2, version: 3,
      createdAt: '2026-07-18T09:20:00.000Z', updatedAt: '2026-07-18T09:33:45.000Z',
      history: [
        { from: '', to: 'proposed', reason: 'quota-exhausted', attemptCount: 0, sequence: 1, occurredAt: '2026-07-18T09:20:00.000Z' },
        { from: 'proposed', to: 'eligible', reason: 'context-verified', attemptCount: 0, sequence: 2, occurredAt: '2026-07-18T09:21:00.000Z' },
        { from: 'eligible', to: 'reconstructing', reason: 'replay-started', attemptCount: 1, sequence: 3, occurredAt: '2026-07-18T09:22:00.000Z' },
        { from: 'reconstructing', to: 'failed', reason: 'partial-output', attemptCount: 2, sequence: 4, occurredAt: '2026-07-18T09:33:44.000Z' },
        { from: 'failed', to: 'manual-action', reason: 'side-effect-ambiguous', attemptCount: 2, sequence: 5, occurredAt: '2026-07-18T09:33:45.000Z' },
      ],
    },
  ];
}

// M10-T07 historical report fixture. Buckets are UTC-aligned and half-open like the real
// query, and the shape mirrors grok-pool-historical-report/v1 exactly — the L1 suite asserts
// the page's own rendering, so an approximate shape here would hide contract drift.
const REPORT_PRESETS = { '1d': { windowMs: 86_400_000, bucketSeconds: 3_600, mode: 'hour' }, '7d': { windowMs: 7 * 86_400_000, bucketSeconds: 21_600, mode: 'six-hour' }, '30d': { windowMs: 30 * 86_400_000, bucketSeconds: 86_400, mode: 'day' } };

// `unattributed` reproduces the real-pool shape where traffic is dominated by requests with no
// usage leaf (session polls): a byModel distribution whose every request is unattributable.
function reportFor({ preset, from, to, bucket }, empty = false, unattributed = false) {
  const nowMs = Date.parse(T0);
  let fromMs; let toMs; let bucketSeconds; let mode;
  if (preset) {
    const spec = REPORT_PRESETS[preset] ?? REPORT_PRESETS['7d'];
    bucketSeconds = spec.bucketSeconds; mode = spec.mode;
    toMs = Math.floor(nowMs / (bucketSeconds * 1000)) * (bucketSeconds * 1000);
    fromMs = toMs - spec.windowMs;
  } else {
    fromMs = Date.parse(from); toMs = Date.parse(to);
    mode = bucket === 'hour' ? 'hour' : 'day';
    bucketSeconds = mode === 'hour' ? 3_600 : 86_400;
  }
  const bucketMs = bucketSeconds * 1000;
  const firstStartMs = Math.floor(fromMs / bucketMs) * bucketMs;
  const count = Math.max(0, Math.ceil((toMs - firstStartMs) / bucketMs));
  const tokens = (input, output, reasoning, cached) => ({ input, output, reasoning, cached, total: input + output + reasoning });
  const series = Array.from({ length: count }, (_, index) => {
    const startMs = firstStartMs + index * bucketMs;
    // Deterministic synthetic shape: a weekly-ish rhythm, no randomness, so baselines are stable.
    const scale = empty ? 0 : 6 + ((index * 7) % 11);
    const failed = empty ? 0 : index % 5 === 3 ? 2 : 0;
    const success = Math.max(0, scale - failed);
    return {
      from: new Date(startMs).toISOString(), to: new Date(startMs + bucketMs).toISOString(),
      partial: startMs < fromMs || startMs + bucketMs > toMs,
      requests: success + failed, attempts: success + failed + failed, success, failed, cancelled: 0,
      errorRate: success + failed > 0 ? failed / (success + failed) : null,
      averageLatencyMs: empty ? null : 640 + ((index * 37) % 480),
      tokens: empty ? tokens(0, 0, 0, 0) : tokens(scale * 1_450, scale * 690, scale * 120, scale * 310),
    };
  });
  const sum = key => series.reduce((total, row) => total + row[key], 0);
  const sumTokens = key => series.reduce((total, row) => total + (row.tokens[key] ?? 0), 0);
  const requests = { total: sum('requests'), success: sum('success'), failed: sum('failed'), cancelled: 0, attempts: sum('attempts'), errorRate: sum('success') + sum('failed') > 0 ? sum('failed') / (sum('success') + sum('failed')) : null, lastHour: empty ? 0 : 9 };
  const share = (value, denominator) => (denominator > 0 ? value / denominator : null);
  const accountRows = empty ? [] : [
    { account: 'acct-3f9a2c81d4e5b706', requests: Math.round(requests.total * 0.58), attempts: Math.round(requests.attempts * 0.58), failedAttempts: 3 },
    { account: 'acct-8b16f0a9c2d3e415', requests: Math.round(requests.total * 0.29), attempts: Math.round(requests.attempts * 0.29), failedAttempts: 1 },
    { account: 'acct-c47d19e6f8a2b530', requests: requests.total - Math.round(requests.total * 0.58) - Math.round(requests.total * 0.29), attempts: 0, failedAttempts: 0 },
  ].filter(row => row.requests > 0);
  const modelRows = empty || unattributed ? [] : [
    { model: 'grok-4', requests: Math.round(requests.total * 0.62), tokens: tokens(Math.round(sumTokens('input') * 0.62), Math.round(sumTokens('output') * 0.62), 0, 0) },
    { model: 'grok-4-mini', requests: requests.total - Math.round(requests.total * 0.62), tokens: tokens(Math.round(sumTokens('input') * 0.38), Math.round(sumTokens('output') * 0.38), 0, 0) },
  ].filter(row => row.requests > 0);
  const routeRows = empty ? [] : [
    { routeClass: 'model', requests: Math.round(requests.total * 0.9), success: Math.round(requests.success * 0.9), failed: requests.failed, cancelled: 0 },
    { routeClass: 'model-auxiliary', requests: requests.total - Math.round(requests.total * 0.9), success: requests.success - Math.round(requests.success * 0.9), failed: 0, cancelled: 0 },
  ].filter(row => row.requests > 0);
  const distribution = (metric, rows, unattributed = null) => {
    const denominator = rows.reduce((total, row) => total + row.requests, 0) + (unattributed?.requests ?? 0);
    return {
      metric, denominator,
      rows: rows.map(row => ({ ...row, share: share(row.requests, denominator) })),
      other: null,
      unattributed: unattributed ? { ...unattributed, share: share(unattributed.requests, denominator) } : null,
      truncated: false, groups: rows.length,
    };
  };
  const previous = empty ? null : {
    requests: { ...requests, total: Math.round(requests.total * 0.82), success: Math.round(requests.success * 0.82), attempts: Math.round(requests.attempts * 0.82) },
    latency: { count: 120, missingCount: 2, averageMs: 910, p50Ms: 780, p95Ms: 1_640 },
    tokens: tokens(Math.round(sumTokens('input') * 0.74), Math.round(sumTokens('output') * 0.74), Math.round(sumTokens('reasoning') * 0.74), Math.round(sumTokens('cached') * 0.74)),
  };
  return {
    contractVersion: 'grok-pool-historical-report/v1',
    preset: preset ?? null,
    range: { from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString() },
    timezone: 'UTC',
    bucket: { mode, seconds: bucketSeconds, count, alignment: 'UTC', halfOpen: true, partial: 'first/last buckets are partial when a custom range cuts into their UTC boundary' },
    summary: {
      requests,
      topError: empty || requests.failed === 0 ? null : { class: 'upstream-timeout', count: requests.failed },
      latency: empty ? null : { count: 148, missingCount: 3, averageMs: 812, p50Ms: 690, p95Ms: 1_480 },
      tokens: tokens(sumTokens('input'), sumTokens('output'), sumTokens('reasoning'), sumTokens('cached')),
      accountsActive: { count: accountRows.length, definition: { rule: 'distinct accounts that served at least one attempt on a request received in the range' } },
    },
    series,
    distributions: {
      byAccount: distribution('request-account attributions: a request retried or migrated across accounts counts once per serving account', accountRows, empty ? null : { requests: 2, attempts: 2, failedAttempts: 0, reason: 'requests without any account-attributed attempt' }),
      byModel: distribution('logical requests with an active usage correction leaf per observed model', modelRows, empty ? null : { requests: unattributed ? requests.total : 4, reason: 'requests without an active usage leaf, or whose usage leaves carry no model observation' }),
      bySession: distribution('logical requests per session (conversation)', empty ? [] : [{ sessionId: 'b2c4d6e8-1a2b-4c5d-8e9f-0a1b2c3d4e01', requests: 37, success: 36, failed: 1, cancelled: 0 }]),
      byRouteClass: distribution('logical requests per observed route class', routeRows),
    },
    comparison: { canCompare: !empty, earliestRetainedAt: empty ? null : '2026-06-01T00:00:00.000Z', previous },
    coverage: { earliestRetainedAt: empty ? null : '2026-06-01T00:00:00.000Z', truncated: false, coveredFrom: new Date(fromMs).toISOString(), definition: 'retained request history begins at earliestRetainedAt; ranges reaching before it are truncated and flagged' },
    sourceQuality: {
      requests: 'authoritative requests ledger through the transactionally maintained request_operational_facts projection',
      attempts: 'authoritative attempts ledger; attempts never inflate logical request counts',
      tokens: 'active usage_observations correction leaves; unobserved categories are known zero, observed-only-unknown categories are null',
      latency: 'terminal request durations; missing or clock-skewed durations are excluded and counted',
      accountsActive: 'distinct accounts that served at least one attempt on a request received in the range',
      cost: 'unavailable: no accepted provider cost source exists (M07); cost is null and never inferred from token counts',
    },
    cost: null,
    snapshotAt: T0,
  };
}

function analyticsFor(groupBy, unknown = false) {
  const make = (dimensions, input, output, extra = {}) => ({
    dimensions,
    values: {
      input: { value: unknown ? null : input, unit: 'tokens', knownCount: unknown ? 0 : 10, unknownCount: unknown ? 10 : 0, quality: unknown ? 'unknown' : 'authoritative', freshness: 'fresh' },
      output: { value: unknown ? null : output, unit: 'tokens', knownCount: unknown ? 0 : 10, unknownCount: unknown ? 10 : 0, quality: unknown ? 'unknown' : 'authoritative', freshness: 'fresh' },
      total: { value: unknown ? null : input + output, unit: 'tokens', knownCount: unknown ? 0 : 10, unknownCount: unknown ? 10 : 0, quality: unknown ? 'unknown' : 'authoritative', freshness: 'fresh' },
      ...extra,
    },
  });
  if (groupBy === 'account') {
    return {
      contractVersion: 'grok-pool-accounting-query/v1', groupBy: ['account'],
      series: [
        make({ account: 'acct-3f9a2c81d4e5b706' }, 986_000, 471_000),
        make({ account: 'acct-8b16f0a9c2d3e415' }, 238_000, 147_000),
        make({ account: 'acct-c47d19e6f8a2b530' }, 96_000, 41_000),
      ],
      observationCount: 4132, quality: unknown ? 'unknown' : 'authoritative', freshness: 'fresh',
    };
  }
  if (groupBy === 'session') {
    return {
      contractVersion: 'grok-pool-accounting-query/v1', groupBy: ['session'],
      series: [
        make({ session: 'b2c4d6e8-1a2b-4c5d-8e9f-0a1b2c3d4e01' }, 640_000, 302_000),
        make({ session: 'c3d5e7f9-2b3c-4d5e-9f0a-1b2c3d4e5f02' }, 581_000, 316_000),
      ],
      observationCount: 1839, quality: unknown ? 'unknown' : 'authoritative', freshness: 'fresh',
    };
  }
  return {
    contractVersion: 'grok-pool-accounting-query/v1', groupBy: ['model'],
    series: [
      { dimensions: { model: 'grok-4' }, values: { input: { value: 986_000, unit: 'tokens', knownCount: 1204, unknownCount: 0, quality: 'authoritative', freshness: 'fresh' }, output: { value: 471_000, unit: 'tokens', knownCount: 1204, unknownCount: 0, quality: 'authoritative', freshness: 'fresh' }, total: { value: 1_457_000, unit: 'tokens', knownCount: 1204, unknownCount: 0, quality: 'authoritative', freshness: 'fresh' } } },
      { dimensions: { model: 'grok-4-mini' }, values: { input: { value: 238_000, unit: 'tokens', knownCount: 2891, unknownCount: 0, quality: 'authoritative', freshness: 'fresh' }, output: { value: 147_000, unit: 'tokens', knownCount: 2891, unknownCount: 0, quality: 'authoritative', freshness: 'fresh' }, total: { value: 385_000, unit: 'tokens', knownCount: 2891, unknownCount: 0, quality: 'authoritative', freshness: 'fresh' } } },
      { dimensions: { model: null }, values: { input: { value: null, unit: 'tokens', knownCount: 0, unknownCount: 37, quality: 'unknown', freshness: 'fresh' }, output: { value: null, unit: 'tokens', knownCount: 0, unknownCount: 37, quality: 'unknown', freshness: 'fresh' }, total: { value: null, unit: 'tokens', knownCount: 0, unknownCount: 37, quality: 'unknown', freshness: 'fresh' } } },
    ],
    observationCount: 4132, quality: unknown ? 'unknown' : 'derived', freshness: 'fresh',
  };
}

function quotaRows() {
  return [
    { id: 'quo-001', active: true, corrects: null, account: 'acct-3f9a2c81d4e5b706', sessionId: null, model: null, scope: 'account', metric: 'remaining-percent', value: 84, unit: 'percent', source: 'upstream', quality: 'authoritative', freshness: 'fresh', capacityClass: 'available', observedAt: T0, freshUntil: '2026-07-18T10:41:00.000Z', resetAt: null },
    { id: 'quo-002', active: true, corrects: null, account: 'acct-c47d19e6f8a2b530', sessionId: null, model: null, scope: 'account', metric: 'remaining-percent', value: 0, unit: 'percent', source: 'upstream', quality: 'authoritative', freshness: 'fresh', capacityClass: 'quota-exhausted', observedAt: T0, freshUntil: '2026-07-18T10:41:00.000Z', resetAt: '2026-07-18T10:12:00.000Z' },
    { id: 'quo-003', active: true, corrects: null, account: 'acct-8b16f0a9c2d3e415', sessionId: null, model: 'grok-4', scope: 'model', metric: 'rate-limit-remaining', value: 42, unit: 'requests', source: 'upstream', quality: 'derived', freshness: 'fresh', capacityClass: 'available', observedAt: T0, freshUntil: null, resetAt: null },
    // R2 batch 3: latest subscription-credit monthly window for the account-detail Usage card.
    { id: 'quo-004', active: true, corrects: null, account: 'acct-3f9a2c81d4e5b706', sessionId: null, model: null, scope: 'account', metric: 'subscription-credit.monthly.used-percent', value: 30, unit: 'percent', source: 'grok-cli-oauth', quality: 'authoritative', freshness: 'fresh', capacityClass: 'available', observedAt: T0, freshUntil: '2026-07-18T10:41:00.000Z', resetAt: '2026-07-25T00:00:00.000Z' },
    { id: 'quo-005', active: true, corrects: null, account: 'acct-3f9a2c81d4e5b706', sessionId: null, model: null, scope: 'account', metric: 'subscription-credit.monthly.used', value: 4500, unit: 'credits', source: 'grok-cli-oauth', quality: 'authoritative', freshness: 'fresh', capacityClass: 'available', observedAt: T0, freshUntil: '2026-07-18T10:41:00.000Z', resetAt: '2026-07-25T00:00:00.000Z' },
    { id: 'quo-006', active: true, corrects: null, account: 'acct-3f9a2c81d4e5b706', sessionId: null, model: null, scope: 'account', metric: 'subscription-credit.monthly.limit', value: 15_000, unit: 'credits', source: 'grok-cli-oauth', quality: 'authoritative', freshness: 'fresh', capacityClass: 'available', observedAt: T0, freshUntil: '2026-07-18T10:41:00.000Z', resetAt: '2026-07-25T00:00:00.000Z' },
  ];
}

// R2 batch 3: deterministic 7-day used-percent series (every 6h, ending one step
// before T0 — the T0 sample is quo-004 above). Derived from T0 + index only.
function quotaTrendRows() {
  const t0Ms = Date.parse(T0);
  const rows = [];
  for (let index = 0; index < 27; index += 1) {
    const stepsBeforeT0 = 27 - index; // 27 → 1
    const observedAt = new Date(t0Ms - stepsBeforeT0 * 6 * 3_600_000).toISOString();
    const value = Math.round((10 + (20 * index) / 27) * 10) / 10; // rises 10 → ~29.3
    rows.push({
      id: `quo-trend-${String(index).padStart(2, '0')}`, active: true, corrects: null,
      account: 'acct-3f9a2c81d4e5b706', sessionId: null, model: null, scope: 'account',
      metric: 'subscription-credit.monthly.used-percent', value, unit: 'percent',
      source: 'grok-cli-oauth', quality: 'authoritative', freshness: 'fresh', capacityClass: 'available',
      observedAt, freshUntil: null, resetAt: '2026-07-25T00:00:00.000Z',
    });
  }
  return rows;
}

function auditRows() {
  return [
    { auditId: 'aud-0001', actorType: 'operator', action: 'recovery.migration.changed', targetType: 'migration', targetPseudonym: 'mig-40ab12cd34ef5601', observedAt: '2026-07-18T09:41:00.000Z', detail: { newState: 'committed' } },
    { auditId: 'aud-0002', actorType: 'operator', action: 'createBackup', targetType: 'maintenance', targetPseudonym: 'bak-20260718-0938', observedAt: '2026-07-18T09:38:00.000Z', detail: { status: 'succeeded', bytes: 2_200_000 } },
    { auditId: 'aud-0003', actorType: 'operator', action: 'settings.update', targetType: 'settings', targetPseudonym: 'management-settings', observedAt: '2026-07-18T08:57:00.000Z', detail: { changedNames: ['management.rateLimit'], newRevision: 18 } },
    { auditId: 'aud-0004', actorType: 'operator', action: 'account.authorization.changed', targetType: 'account', targetPseudonym: 'acct-8b16f0a9c2d3e415', observedAt: '2026-07-18T08:31:00.000Z', detail: { previousState: 'refreshing', newState: 'authorized' } },
  ];
}

function backupsSeed() {
  return [
    { kind: 'backup', backupId: 'bak-20260718-0938', status: 'succeeded', createdAt: '2026-07-18T09:38:00.000Z', schemaVersion: '1.0.0', bytes: 2_200_000, protectedRecordCount: 6, download: { available: true, mediaType: 'application/x-directory', filename: 'grok-pool-backup-bak-20260718-0938.bundle' } },
    { kind: 'backup', backupId: 'bak-20260717-2355', status: 'succeeded', createdAt: '2026-07-17T23:55:00.000Z', schemaVersion: '1.0.0', bytes: 2_100_000, protectedRecordCount: 6, download: { available: true, mediaType: 'application/x-directory', filename: 'grok-pool-backup-bak-20260717-2355.bundle' } },
  ];
}

/* ---------------- mutable fixture state ---------------- */

const fixtureState = {
  accounts: baseAccounts(),
  backups: backupsSeed(),
  settings: {
    revision: 18,
    items: [
      { name: 'management.pageSize', type: 'integer', source: 'default', restartRequired: false, writeOnly: false, value: 50 },
      { name: 'management.rateLimit', type: 'integer', source: 'stored', restartRequired: false, writeOnly: false, value: 900 },
      { name: 'runtime.requestTimeoutMs', type: 'integer', source: 'default', restartRequired: true, writeOnly: false, value: 120000 },
      { name: 'oauth.clientSecret', type: 'string', source: 'default', restartRequired: true, writeOnly: true, configured: true },
    ],
  },
  workflows: new Map(),
  auditExtra: [],
};

function json(response, status, body, contentType = 'application/json', headers = {}) {
  response.writeHead(status, { 'content-type': `${contentType}; charset=utf-8`, 'cache-control': 'no-store', 'x-fixture-kind': 'simulated', 'x-content-type-options': 'nosniff', ...headers });
  response.end(JSON.stringify(body));
}

function problem(response, status, code, title, retryable = status >= 500) {
  json(response, status, { type: `https://grok-pool.local/problems/${code}`, title, status, code, correlationId: 'corr_simulated', retryable }, 'application/problem+json');
}

function fixtureOf(request, url) { return request.headers['x-simulated-fixture'] ?? url.searchParams.get('fixture') ?? 'normal'; }

function accountPage(url, state) {
  const limit = Math.min(Number(url.searchParams.get('limit') ?? 100), 200);
  const search = url.searchParams.get('search')?.toLowerCase() ?? '';
  const stateFilter = url.searchParams.get('state');
  const cursor = url.searchParams.get('cursor');
  let items = state === 'empty' ? [] : fixtureState.accounts.slice();
  if (search) items = items.filter(account => (account.label ?? '').toLowerCase().includes(search) || account.id.includes(search));
  if (stateFilter) items = items.filter(account => account.state === stateFilter);
  const total = items.length;
  if (state === 'large') {
    items = [];
    for (let index = 0; index < 100; index += 1) {
      const base = fixtureState.accounts[index % fixtureState.accounts.length];
      items.push({ ...base, id: `acct-${String(index).padStart(16, '0')}`, label: `scale-${String(index).padStart(3, '0')}`, revision: 'revision-1' });
    }
  }
  const start = cursor ? Number(cursor) : 0;
  const slice = items.slice(start, start + limit);
  const nextCursor = start + limit < items.length ? String(start + limit) : null;
  return { contractVersion: 'fixture', items: slice, nextCursor, snapshotId: 'snap_fixture_0042', total: state === 'large' ? items.length : total, limit, sort: url.searchParams.get('sort') ?? 'label' };
}

// M10-T05 snapshot contract (grok-pool-dashboard-snapshot/v1). Bucket specs mirror the
// real composer's operational-analytics windows; everything is derived from T0 and the
// bucket index so the payload stays byte-deterministic across runs.
const dashboardTimeframes = {
  '1d': { bucketSeconds: 3_600, bucketCount: 24 },
  '7d': { bucketSeconds: 21_600, bucketCount: 28 },
  '30d': { bucketSeconds: 86_400, bucketCount: 30 },
};

function dashboardBody(state, timeframeKey = '7d') {
  const empty = state === 'empty';
  const unknown = state === 'unknown';
  const stale = state === 'stale';
  const freshness = stale ? 'stale' : 'fresh';
  const t0Ms = Date.parse(T0);
  const { bucketSeconds, bucketCount } = dashboardTimeframes[timeframeKey];
  const bucketMs = bucketSeconds * 1000;
  const windowTo = Math.floor(t0Ms / bucketMs) * bucketMs;
  const windowFrom = windowTo - bucketCount * bucketMs;
  const iso = ms => new Date(ms).toISOString();

  const buckets = Array.from({ length: bucketCount }, (_, index) => {
    const from = iso(windowFrom + index * bucketMs);
    const to = iso(windowFrom + (index + 1) * bucketMs);
    if (unknown) return { from, to, requests: null, tokens: null, errorRate: null, latency: null };
    if (empty || index % 11 === 3) return { from, to, requests: 0, tokens: 0, errorRate: null, latency: null };
    const requests = 6 + ((index * 7) % 13);
    return {
      from, to, requests,
      tokens: requests * (2_600 + (index % 5) * 180),
      errorRate: index % 9 === 4 ? 0.08 : 0,
      latency: index % 13 === 6 ? null : 900 + ((index * 53) % 700),
    };
  });
  const trend = pick => buckets.map(bucket => ({ from: bucket.from, to: bucket.to, value: pick(bucket) }));

  const accounts = empty ? [] : fixtureState.accounts;
  const states = {};
  for (const account of accounts) states[account.state] = (states[account.state] ?? 0) + 1;
  const enabled = states.enabled ?? 0;

  const operationalQuality = unknown
    ? { source: 'M08.operational-analytics', quality: 'unknown', freshness: 'missing', observedAt: null }
    : { source: 'M08.operational-analytics', quality: 'authoritative', freshness, observedAt: T0 };

  const requests = unknown
    ? { total: null, lastHour: null, success: null, failed: null, cancelled: null, attempts: null, errorRate: null, topError: null, latency: null, quality: operationalQuality }
    : empty
      ? { total: 0, lastHour: 0, success: 0, failed: 0, cancelled: 0, attempts: 0, errorRate: null, topError: null, latency: { count: 0, missingCount: 0, averageMs: null, p50Ms: null, p95Ms: null }, quality: operationalQuality }
      : { total: 412, lastHour: 37, success: 396, failed: 12, cancelled: 4, attempts: 421, errorRate: 0.02, topError: { class: 'upstream-server', count: 5 }, latency: { count: 396, missingCount: 16, averageMs: 1240, p50Ms: 980, p95Ms: 3120 }, quality: operationalQuality };
  const tokens = unknown
    ? { input: null, output: null, reasoning: null, cached: null, total: null, quality: operationalQuality }
    : empty
      ? { input: 0, output: 0, reasoning: 0, cached: 0, total: 0, quality: operationalQuality }
      : { input: 812_000, output: 386_000, reasoning: 86_000, cached: 210_000, total: 1_284_000, quality: operationalQuality };
  const sessions = unknown
    ? { active: null, total: null, activityTtlSeconds: null, definition: null, quality: operationalQuality }
    : { active: empty ? 0 : 3, total: empty ? 0 : 9, activityTtlSeconds: 1_800, definition: { basis: 'binding-activity', activityTtlSeconds: 1_800 }, quality: operationalQuality };

  const comparison = unknown
    ? { canCompare: false, earliestRetainedAt: null, requests: { current: null, previous: null }, tokens: { current: null, previous: null }, errors: { current: null, previous: null }, latency: { current: null, previous: null } }
    : empty
      ? { canCompare: false, earliestRetainedAt: null, requests: { current: 0, previous: null }, tokens: { current: 0, previous: null }, errors: { current: null, previous: null }, latency: { current: null, previous: null } }
      : { canCompare: true, earliestRetainedAt: '2026-05-19T00:00:00.000Z', requests: { current: 412, previous: 380 }, tokens: { current: 1_284_000, previous: 1_120_500 }, errors: { current: 0.02, previous: 0.03 }, latency: { current: 1240, previous: 1315 } };

  // Quota + projections reuse the fixture pool identities (never emails or raw ids).
  const [primary, secondary] = baseAccounts();
  const cell = (value, quality) => ({ value, unit: 'provider-raw-unknown', source: 'grok-cli-oauth.billing', quality, freshness, observedAt: T0 });
  const periodStart = '2026-06-25T00:00:00.000Z';
  const resetAt = '2026-07-25T00:00:00.000Z';
  const monthlyWindow = {
    periodKind: 'monthly', periodStart, resetAt, observationCount: 2,
    limit: cell(15_000, 'authoritative'), used: cell(8, 'authoritative'),
    usedPercent: cell(0.05, 'derived'), remaining: cell(14_992, 'derived'),
  };
  const quota = empty
    ? { accounts: [], aggregate: { groups: [], excludedAccounts: [] }, quality: { source: 'M07.quota-reconciliation', quality: 'unknown', freshness: 'missing', observedAt: null } }
    : {
      accounts: [
        { account: primary.id, label: primary.label, plan: 'GrokPro', planQuality: 'authoritative', state: 'enabled', windows: [monthlyWindow], currentWindow: monthlyWindow, reason: null },
        { account: secondary.id, label: secondary.label, plan: 'SuperGrokLite', planQuality: 'authoritative', state: 'enabled', windows: [], currentWindow: null, reason: 'no-quota-observations' },
      ],
      aggregate: {
        groups: [{ periodKind: 'monthly', unit: 'provider-raw-unknown', accountsIncluded: 1, limit: 15_000, used: 8, remaining: 14_992, usedPercent: 0.05, excluded: [] }],
        excludedAccounts: [{ account: secondary.id, reason: 'no-quota-observations' }],
      },
      quality: { source: 'M07.quota-reconciliation', quality: 'authoritative', freshness, observedAt: T0 },
    };

  const paceBody = {
    scheduledUsedPercent: 23, paceDeltaPercent: -22.95, throttleToSchedulePercent: null,
    absolute: { total: 15_000, used: 8, remaining: 14_992, unit: 'provider-raw-unknown' }, absoluteReason: null,
  };
  const projections = empty
    ? { prerequisites: { satisfied: false, missing: [] }, accounts: [], depletion: null, pace: null, quality: { source: 'M07.quota-projection', quality: 'unknown', freshness: 'missing', observedAt: null } }
    : {
      prerequisites: { satisfied: true, missing: [{ account: secondary.id, reason: 'no-current-window' }] },
      accounts: [
        {
          account: primary.id, label: primary.label, eligible: true, reason: 'linear-observed-rate', quality: 'estimated', sampleCount: 2, prerequisites: null,
          burnRatePercentPerHour: 0.01, usedPercent: 0.05, remainingPercent: 99.95, periodStart, resetAt,
          projectedExhaustionAt: null, exhaustsBeforeReset: false, pace: paceBody,
        },
        {
          account: secondary.id, label: secondary.label, eligible: false, reason: 'no-current-window', quality: 'unknown', sampleCount: 0,
          prerequisites: { observedWindows: 0, requiredObservations: 2 },
          burnRatePercentPerHour: null, usedPercent: null, remainingPercent: null, periodStart: null, resetAt: null,
          projectedExhaustionAt: null, exhaustsBeforeReset: null, pace: null,
        },
      ],
      depletion: { account: primary.id, label: primary.label, burnRatePercentPerHour: 0.01, projectedExhaustionAt: null, exhaustsBeforeReset: false, resetAt, quality: 'estimated' },
      pace: { account: primary.id, label: primary.label, ...paceBody },
      quality: { source: 'M07.quota-projection', quality: 'estimated', freshness, observedAt: T0 },
    };

  const unavailable = empty
    ? [
      { field: 'quota', reason: 'no-quota-observations', requiredEvidence: 'M07-T03 provider quota collection run' },
      { field: 'projections', reason: 'prerequisites-unmet', requiredEvidence: 'at least two ordered quota observations for one account' },
    ]
    : unknown
      ? [{ field: 'requests', reason: 'operational-analytics-unavailable', requiredEvidence: 'M08-T03 operational analytics query' }]
      : [];

  return {
    contractVersion: 'grok-pool-dashboard-snapshot/v1',
    snapshotId: `dashboard-${timeframeKey}-${t0Ms}`,
    observedAt: T0,
    timeframe: { key: timeframeKey, from: iso(windowFrom), to: iso(windowTo), bucketSeconds, bucketCount },
    pool: { total: accounts.length, eligible: empty ? 0 : 2, excluded: empty ? 0 : 4, active: empty ? 0 : 4 },
    runtime: null,
    accounts: {
      total: accounts.length, serving: empty ? 0 : 2, active: enabled, attention: accounts.length - enabled, states,
      quality: { source: 'M03/M04', quality: 'authoritative', freshness, observedAt: T0 },
    },
    requests, tokens, sessions,
    trends: {
      requests: trend(bucket => bucket.requests),
      tokens: trend(bucket => bucket.tokens),
      errorRate: trend(bucket => bucket.errorRate),
      latency: trend(bucket => bucket.latency),
    },
    comparison, quota, projections, unavailable,
  };
}

function diagnosticsBody(state) {
  const dependency = state === 'dependency';
  return {
    contractVersion: 'grok-pool-m10-t04-domain/v1', generatedAt: T0,
    compatibility: { apiVersion: 'v1', schemaVersion: '1.0.0', productVersion: '0.1.0-fixture', protocolVersion: '2026-07-01', status: dependency ? 'conditional' : 'supported', conditional: [] },
    health: { status: dependency ? 'blocked' : 'healthy', live: true, ready: !dependency, degraded: false, activeRequests: 2, dependencies: dependency ? [{ code: 'durable-store', status: 'degraded' }] : [] },
    readiness: { ready: !dependency, status: dependency ? 'blocked' : 'ready', blockers: dependency ? [{ code: 'durable-store', status: 'degraded' }] : [] },
    observability: { eventCount: 4182, earliestCursor: 1, latestCursor: 4182, retentionDeleted: 0, subscribers: 1, gaps: 0, live: { backlogSize: 0, subscribers: 1 } },
    settingsRevision: fixtureState.settings.revision,
  };
}

function newWorkflow(accountId = null) {
  const workflowId = `oauth-${crypto.randomBytes(12).toString('hex')}`;
  const workflow = { workflowId, status: 'pending', revision: 'revision-1', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600_000).toISOString(), completedAt: null, launchUrl: `${origin}/api/management/v1/oauth/authorizations/${workflowId}/launch`, accountId };
  fixtureState.workflows.set(workflowId, workflow);
  return workflow;
}

/* ------------------------------------------------------------------ *
 * M10-T06 operator projections (fixture instrument; derivation mirrors *
 * src/accounts/management-service.mjs #operatorRow/#attentionReason).  *
 * ------------------------------------------------------------------ */

function attentionReason(account) {
  if (['reauthorization-required', 'invalid', 'revoked'].includes(account.authorization)) return `authorization-${account.authorization}`;
  if (account.state === 'enabled' && account.scheduling && !account.scheduling.eligible) return account.scheduling.reasons[0] ?? 'scheduler-excluded';
  if (['degraded', 'unavailable', 'cooldown'].includes(account.health)) return `health-${account.health}`;
  return null;
}

function operatorRow(account, observedAt = T0) {
  const profile = account.profile;
  return {
    id: account.id, label: account.label,
    administrativeState: account.state, authorizationState: account.authorization,
    schedulerState: account.scheduling?.schedulerHealth?.state ?? 'unknown', healthState: account.health,
    capacityClass: account.capacity?.capacityClass ?? 'unknown',
    load: { active: account.scheduling?.active ?? 0, limit: account.scheduling?.limit ?? null },
    priority: account.priority, weight: account.weight,
    plan: {
      class: profile?.planClass ?? null, source: profile?.planSource ?? 'unobserved',
      quality: profile?.quality ?? 'unknown', freshness: ['fresh', 'stale'].includes(profile?.freshness) ? profile.freshness : 'unknown',
      observedAt: profile?.observedAt ?? null,
    },
    attentionReason: attentionReason(account),
    revision: account.revision, updatedAt: account.updatedAt, observedAt,
  };
}

function operatorDetail(account) {
  const attempts = [];
  for (const request of baseRequests()) for (const attempt of request.attempts ?? []) if (attempt.account === account.id) attempts.push({ request, attempt });
  const failed = attempts.filter(({ attempt }) => attempt.state === 'failed');
  const bindings = baseSessions()
    .filter(session => sessionDetail(session.id)?.binding?.account === account.id)
    .map(session => ({ sessionId: session.id, state: sessionDetail(session.id).binding.state, version: sessionDetail(session.id).binding.version, boundAt: T0, updatedAt: session.updatedAt }));
  const quota = quotaRows().filter(row => row.account === account.id)
    .map(row => ({ metric: row.metric, scope: row.scope, model: row.model, value: row.value, unit: row.unit, source: row.source, quality: row.quality, freshness: row.freshness, observedAt: row.observedAt, freshUntil: row.freshUntil, resetAt: row.resetAt, capacityClass: row.capacityClass }));
  const auditCount = [...auditRows(), ...fixtureState.auditExtra].filter(row => row.targetPseudonym === account.id).length;
  const link = (path, query) => ({ path: `/api/management/v1${path}`, query });
  const credential = account.credentialPresent;
  return {
    contractVersion: 'grok-pool-account-management/v1',
    ...operatorRow(account),
    consistency: { version: 'owner-read-snapshot/v1', mode: 'sqlite-read-snapshot-plus-post-snapshot-credential-metadata', accountRevision: account.revision, observedAt: T0 },
    profile: account.profile,
    capabilities: {
      values: account.profile?.capabilities ?? [], source: account.profile?.capabilitiesSource ?? 'unobserved',
      quality: account.profile?.quality ?? 'unknown', freshness: ['fresh', 'stale'].includes(account.profile?.freshness) ? account.profile.freshness : 'unknown',
      observedAt: account.profile?.observedAt ?? null,
    },
    authorization: {
      state: account.authorization, credentialPresent: credential,
      authorizedAt: account.profile?.authorizedAt ?? null, refreshedAt: account.profile?.refreshedAt ?? null,
      freshUntil: account.profile?.freshUntil ?? null,
      accessTokenExpiresAt: credential ? '2026-07-18T10:41:22.000Z' : null,
      tokenType: credential ? 'bearer' : null,
      expiryQuality: credential ? 'authoritative' : 'unknown',
      lastErrorClass: account.profile?.lastErrorClass ?? null,
    },
    capacity: { resetAt: null, ...account.capacity },
    quota,
    tokens: account.usage ?? { totals: {}, observationCount: 0, qualities: ['unknown'], freshness: ['unknown'] },
    requests: { requests: new Set(attempts.map(({ request }) => request.id)).size, attempts: attempts.length, failedAttempts: failed.length },
    scheduling: {
      contractVersion: 'grok-pool-scheduler-query/v1', policyVersion: 'policy-v1', activePolicyVersion: 'policy-v1', activationSequence: 1,
      ...(account.scheduling ?? { eligible: false, reasons: ['scheduler-unavailable'], priority: account.priority, configuredWeight: account.weight, effectiveWeight: 0, capacityClass: 'unknown', capacityQuality: 'unknown', capacityFreshness: 'missing', capacityTreatment: 'unavailable', active: 0, limit: null, schedulerHealth: null }),
      limit: account.scheduling?.limit ?? null,
      schedulerHealth: account.scheduling?.schedulerHealth ? { consecutiveFailures: 0, ...account.scheduling.schedulerHealth } : null,
      whyNotServing: account.scheduling && !account.scheduling.eligible ? (account.scheduling.reasons[0] ?? 'scheduler-excluded') : null,
    },
    bindings: {
      preview: bindings.slice(0, 20), previewLimit: 20, total: bindings.length, truncated: bindings.length > 20,
      counts: {
        active: bindings.filter(binding => binding.state === 'active').length,
        draining: bindings.filter(binding => binding.state === 'draining').length,
        migrationPending: bindings.filter(binding => binding.state === 'migration-pending').length,
        released: bindings.filter(binding => binding.state === 'released').length,
        total: bindings.length,
      },
    },
    recentFailures: {
      consecutive: failed.length,
      items: failed.slice(0, 50).map(({ request, attempt }) => ({ attemptId: attempt.id, requestId: request.id, state: attempt.state, failureClass: attempt.failureClass ?? null, occurredAt: attempt.completedAt ?? attempt.startedAt ?? null })),
    },
    related: {
      requests: { count: new Set(attempts.map(({ request }) => request.id)).size, link: link('/requests', { account: account.id }) },
      sessions: { count: bindings.length, link: link('/sessions', { account: account.id }) },
      usage: { count: account.usage?.observationCount ?? 0, link: link('/usage', { account: account.id }) },
      audit: { count: auditCount, link: link('/audit', { targetType: 'account', account: account.id }) },
    },
  };
}

function operatorAuthorization(workflow) {
  const pending = workflow.status === 'pending';
  const launch = pending ? `${origin}/api/management/v1/oauth/authorizations/${workflow.workflowId}/launch` : null;
  const errorClass = workflow.status === 'failed' ? 'exchange-or-commit-failed'
    : workflow.status === 'denied' ? 'provider-denied'
      : workflow.status === 'expired' ? 'authorization-expired' : null;
  const actions = [];
  if (pending) {
    if (launch) actions.push({ action: 'launch', method: 'GET', path: launch });
    actions.push({ action: 'complete-manual', method: 'POST', path: `${origin}/api/management/v1/oauth/callback` });
    actions.push({ action: 'cancel', method: 'DELETE', path: `${origin}/api/management/v1/oauth/authorizations/${workflow.workflowId}` });
  } else if (['failed', 'expired', 'denied', 'cancelled'].includes(workflow.status)) {
    actions.push({ action: 'retry', method: 'POST', path: `${origin}/api/management/v1/oauth/authorizations` });
  }
  return {
    contractVersion: 'grok-pool-account-management/v1',
    workflowId: workflow.workflowId, method: 'authorization-code-pkce', status: workflow.status, revision: 1,
    createdAt: workflow.createdAt, expiresAt: workflow.expiresAt, completedAt: workflow.completedAt,
    countdownSeconds: pending ? Math.max(0, Math.round((Date.parse(workflow.expiresAt) - Date.now()) / 1000)) : null,
    capabilities: { launchUrl: launch, manualCodeEntry: true, callback: true },
    actions,
    finalAccount: workflow.status === 'consumed' ? workflow.accountId ?? null : null,
    errorClass,
  };
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}

/* ---------------- API router ---------------- */

async function api(request, response, url) {
  const state = fixtureOf(request, url);
  const method = request.method;
  const path = url.pathname;
  const body = await readBody(request);

  // dashboard-level failure fixtures (shared state matrix)
  if (path.endsWith('/dashboard')) {
    if (state === 'error') return problem(response, 500, 'snapshot-failed', 'Dashboard snapshot failed', false);
    if (state === 'conflict') return problem(response, 409, 'snapshot-conflict', 'Dashboard snapshot changed concurrently', false);
    if (state === 'forbidden') return problem(response, 403, 'request-protection-rejected', 'Management request protection rejected access', false);
    if (state === 'terminal') return problem(response, 410, 'terminal', 'Dashboard snapshot is no longer available', false);
    if (state === 'disconnected') return problem(response, 503, 'network-disconnected', 'Management transport disconnected');
    if (state === 'retrying') return problem(response, 503, 'dependency-unavailable', 'Dashboard dependency is retryable');
    const timeframeKey = url.searchParams.get('timeframe') ?? '7d';
    if (!Object.hasOwn(dashboardTimeframes, timeframeKey)) return problem(response, 400, 'dashboard-timeframe-invalid', `timeframe must be one of ${Object.keys(dashboardTimeframes).join(', ')}`, false);
    return json(response, 200, dashboardBody(state, timeframeKey));
  }
  if (path.endsWith('/compatibility')) return json(response, 200, { apiVersion: state === 'incompatible' ? 'v2' : 'v1', productVersion: '0.1.0-fixture', status: state === 'incompatible' ? 'incompatible' : 'supported' });
  if (path.endsWith('/health')) return json(response, 200, { status: state === 'stale' ? 'degraded' : state === 'dependency' ? 'blocked' : 'healthy', live: true, ready: state !== 'stale' && state !== 'dependency', degraded: state === 'stale', activeRequests: 2, dependencies: state === 'dependency' ? [{ code: 'durable-store', status: 'degraded' }] : [] });
  if (path.endsWith('/readiness')) return json(response, 200, { ready: state !== 'dependency', status: state === 'dependency' ? 'blocked' : 'ready', blockers: state === 'dependency' ? [{ code: 'durable-store', status: 'degraded' }] : [] });
  if (path.endsWith('/pool')) return json(response, 200, { contractVersion: 'fixture', total: fixtureState.accounts.length, eligible: 2, excluded: 4, active: 4 });

  if (path.endsWith('/events')) {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-fixture-kind': 'simulated' });
    const cursor = url.searchParams.get('cursor');
    const frame = (sequence, type, payload = {}) => `data: ${JSON.stringify({ version: 'v1', cursor: `fixture-${sequence}`, sequence, type, occurredAt: T0, resource: { kind: 'event', eventId: `evt-${String(sequence).padStart(4, '0')}`, correlation: payload.correlation ?? null, accountPseudonym: payload.accountPseudonym ?? null, data: payload.data ?? {} } })}\n\n`;
    if (state === 'live-gap') { response.write(frame(0, 'runtime.request.completed')); response.write(frame(2, 'stream.gap')); }
    else if (state === 'live-duplicate') { response.write(frame(0, 'runtime.request.completed')); response.write(frame(0, 'runtime.request.completed')); response.write(frame(1, 'account.authorization.changed', { accountPseudonym: 'acct-8b16f0a9c2d3e415', data: { previousState: 'refreshing', newState: 'authorized' } })); }
    else if (state === 'live-overflow') { response.write(frame(0, 'runtime.request.completed')); response.write(frame(1, 'stream.overflow')); }
    else if (state === 'sparse-cursors') {
      // Real cursors are event row identities, not a dense counter: retention
      // deletes events and leaves permanent holes behind. Reproduce that shape
      // so the client is held to "ordered", not "contiguous".
      const opening = [0, 3, 9, 40];
      opening.forEach((sequence, index) => response.write(frame(sequence, index === 0 ? 'runtime.request.completed' : 'audit.mutation', { data: { action: 'settings.update', actorType: 'operator' } })));
      let sequence = opening.at(-1);
      const interval = setInterval(() => {
        sequence += 7;
        response.write(frame(sequence, 'audit.mutation', { data: { action: 'settings.update', actorType: 'operator' } }));
      }, 400);
      response.on('close', () => clearInterval(interval));
    }
    else {
      const base = cursor ? Number(cursor.split('-').at(-1) ?? 0) + 1 : 0;
      const events = [
        ['recovery.migration.changed', { correlation: { conversationId: 'b2c4d6e8-1a2b-4c5d-8e9f-0a1b2c3d4e01' }, data: { previousState: 'ready', newState: 'committed' } }],
        ['accounting.quota.observed', { accountPseudonym: 'acct-c47d19e6f8a2b530', data: { metric: 'remaining-percent', capacityClass: 'quota-exhausted' } }],
        ['audit.mutation', { data: { action: 'createBackup', actorType: 'operator' } }],
        ['audit.mutation', { data: { action: 'settings.update', actorType: 'operator' } }],
        ['account.authorization.changed', { accountPseudonym: 'acct-8b16f0a9c2d3e415', data: { previousState: 'refreshing', newState: 'authorized' } }],
      ];
      events.forEach(([type, payload], index) => response.write(frame(base + index, type, payload)));
      // Keep the stream live: a steady audit tick lets the audit page's
      // "N new events" snapshot banner be exercised deterministically.
      let sequence = base + events.length - 1;
      const interval = setInterval(() => {
        sequence += 1;
        response.write(frame(sequence, 'audit.mutation', { data: { action: 'settings.update', actorType: 'operator' } }));
      }, 2_000);
      response.on('close', () => clearInterval(interval));
    }
    if (state.startsWith('live-')) setTimeout(() => response.end(), 100);
    return;
  }

  // M10-T06 operator projections (must precede the generic /accounts matchers)
  if (path.endsWith('/operator/accounts') && method === 'GET') {
    if (state === 'partial') return problem(response, 503, 'partial-unavailable', 'Account collection is temporarily unavailable');
    const limit = Math.min(Number(url.searchParams.get('limit') ?? 100), 1000);
    const search = url.searchParams.get('search')?.trim().toLowerCase() || null;
    const stateFilter = url.searchParams.get('state');
    const sort = url.searchParams.get('sort') ?? 'label';
    const cursor = url.searchParams.get('cursor');
    let items = state === 'empty' ? [] : fixtureState.accounts.slice();
    if (state === 'large') {
      items = [];
      for (let index = 0; index < 100; index += 1) {
        const base = fixtureState.accounts[index % fixtureState.accounts.length];
        items.push({ ...base, id: `acct-${String(index).padStart(16, '0')}`, label: `scale-${String(index).padStart(3, '0')}`, revision: 'revision-1' });
      }
    }
    if (stateFilter) items = items.filter(account => account.state === stateFilter || account.authorization === stateFilter || account.health === stateFilter);
    else items = items.filter(account => account.state !== 'removed');
    if (search) items = items.filter(account => (account.label ?? '').toLowerCase().includes(search) || account.id.includes(search));
    const compare = sort === 'state' ? (a, b) => a.state.localeCompare(b.state) || a.id.localeCompare(b.id)
      : sort === 'priority' ? (a, b) => b.priority - a.priority || a.id.localeCompare(b.id)
        : sort === 'updatedAt' ? (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || a.id.localeCompare(b.id)
          : (a, b) => (a.label ?? '').localeCompare(b.label ?? '') || a.id.localeCompare(b.id);
    items.sort(compare);
    const start = cursor ? Number(cursor) : 0;
    const slice = items.slice(start, start + limit);
    return json(response, 200, {
      contractVersion: 'grok-pool-account-management/v1', snapshotId: 'snap_fixture_0042',
      items: slice.map(account => operatorRow(account)), nextCursor: start + limit < items.length ? String(start + limit) : null,
      total: items.length, observedAt: T0,
    });
  }
  const operatorAccountMatch = /\/operator\/accounts\/(acct-[^/]+)$/.exec(path);
  if (operatorAccountMatch && method === 'GET') {
    const account = fixtureState.accounts.find(candidate => candidate.id === operatorAccountMatch[1]);
    if (!account) return problem(response, 404, 'account-not-found', 'account does not exist', false);
    return json(response, 200, operatorDetail(account));
  }
  const operatorAuthMatch = /\/operator\/oauth\/authorizations\/(oauth-[0-9a-f]{24})$/.exec(path);
  if (operatorAuthMatch && method === 'GET') {
    const workflow = fixtureState.workflows.get(operatorAuthMatch[1]) ?? { workflowId: operatorAuthMatch[1], status: 'pending', createdAt: T0, expiresAt: new Date(Date.now() + 600_000).toISOString(), completedAt: null, accountId: null };
    // Fixture lifecycle states exercise the card's denial/expiry/failure recovery.
    if (state === 'oauth-denied') workflow.status = 'denied';
    else if (state === 'oauth-expired') workflow.status = 'expired';
    else if (state === 'oauth-failed') workflow.status = 'failed';
    return json(response, 200, operatorAuthorization(workflow));
  }

  // accounts collection
  if (path.endsWith('/accounts') && method === 'GET') {
    if (state === 'partial') return problem(response, 503, 'partial-unavailable', 'Account collection is temporarily unavailable');
    return json(response, 200, accountPage(url, state));
  }
  const accountMatch = /\/accounts\/(acct-[^/]+)(\/reauthorize|\/refresh)?$/.exec(path);
  if (accountMatch) {
    const account = fixtureState.accounts.find(candidate => candidate.id === accountMatch[1]);
    if (!account) return problem(response, 404, 'account-not-found', 'account does not exist', false);
    if (method === 'GET') return json(response, 200, account);
    if (method === 'PATCH') {
      // Optimistic-concurrency parity with the real server: a stale If-Match 409s.
      const ifMatch = request.headers['if-match'];
      if (ifMatch && ifMatch !== account.revision) return problem(response, 409, 'revision-conflict', `Account revision changed (now ${account.revision})`, false);
      const operation = body.operation ?? (body.label !== undefined ? 'set-label' : body.weight !== undefined ? 'set-weight' : body.priority !== undefined ? 'set-priority' : null);
      if (operation === 'disable') account.state = 'disabled';
      else if (operation === 'enable') account.state = 'enabled';
      else if (operation === 'drain') account.state = 'draining';
      else if (operation === 'set-label') account.label = body.label ?? null;
      else if (operation === 'set-weight') account.weight = Number(body.weight);
      else if (operation === 'set-priority') account.priority = Number(body.priority);
      account.revision = `revision-${Number(account.revision.replace('revision-', '')) + 1}`;
      account.updatedAt = new Date().toISOString();
      return json(response, 200, account);
    }
    if (method === 'DELETE') {
      fixtureState.accounts = fixtureState.accounts.filter(candidate => candidate.id !== account.id);
      return json(response, 202, {
        operation: 'remove', reasonCode: 'operator-remove', previousAdministrativeState: account.state, newAdministrativeState: 'removed',
        schedulerAdmission: 'withdrawn', bindingEffect: 'none', vaultCleanupEffect: 'deleted', metadataChanged: true,
        previousVersion: 1, newVersion: 2, operationId: 'removeAccount', status: 'succeeded', auditId: 'aud-simulated-remove',
      });
    }
    if (accountMatch[2] === '/reauthorize') {
      const workflow = newWorkflow(account.id);
      return json(response, 201, { ...workflow, operationId: 'reauthorizeAccount', auditId: 'aud-simulated-reauthorize', replayed: false });
    }
    if (accountMatch[2] === '/refresh') {
      account.authorization = 'authorized';
      return json(response, 200, { account, operationId: 'refreshAccountAuthorization', status: 'succeeded', auditId: 'aud-simulated-refresh' });
    }
  }

  // oauth
  if (path.endsWith('/oauth/authorizations') && method === 'POST') {
    const workflow = newWorkflow();
    return json(response, 201, { ...workflow, operationId: 'startAuthorization', auditId: 'aud-simulated-oauth', replayed: false });
  }
  const authMatch = /\/oauth\/authorizations\/(oauth-[0-9a-f]{24})(\/launch)?$/.exec(path);
  if (authMatch) {
    const workflow = fixtureState.workflows.get(authMatch[1]) ?? { workflowId: authMatch[1], status: 'pending', revision: 'revision-1', createdAt: T0, expiresAt: new Date(Date.now() + 600_000).toISOString(), completedAt: null, launchUrl: `${origin}/api/management/v1/oauth/authorizations/${authMatch[1]}/launch` };
    if (method === 'GET') return json(response, 200, workflow);
    if (method === 'DELETE') { workflow.status = 'cancelled'; return json(response, 200, { workflowId: workflow.workflowId, status: 'cancelled', revision: 'revision-2', auditId: 'aud-simulated-cancel', domainStatus: 'cancelled' }); }
    if (authMatch[2] === '/launch') {
      response.writeHead(303, { location: `https://identity.invalid/authorize?state=${crypto.randomUUID()}`, 'cache-control': 'no-store' });
      return response.end();
    }
  }
  if (path.endsWith('/oauth/callback') && method === 'POST') {
    if (body.error === 'access_denied' || state === 'oauth-denied') return problem(response, 400, 'authorization-denied', 'The provider denied this sign-in', false);
    if (state === 'oauth-duplicate') {
      // Duplicate identity: the provider identity matches an already-pooled account.
      return json(response, 200, { account: fixtureState.accounts[0], deduplicated: true, operationId: 'completeAuthorization', status: 'succeeded', auditId: 'aud-simulated-complete' });
    }
    const account = { ...baseAccounts()[0], id: `acct-${crypto.randomBytes(8).toString('hex')}`, label: 'New account' };
    fixtureState.accounts.push(account);
    return json(response, 200, { account, deduplicated: false, operationId: 'completeAuthorization', status: 'succeeded', auditId: 'aud-simulated-complete' });
  }

  // requests
  if (path.endsWith('/requests/export')) {
    const lines = baseRequests().map(request => JSON.stringify(request)).join('\n') + '\n';
    response.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'content-disposition': 'attachment; filename="grok-pool-requests.jsonl"', 'x-fixture-kind': 'simulated', 'cache-control': 'no-store' });
    return response.end(lines);
  }
  if (path.endsWith('/requests') && method === 'GET') {
    if (state === 'empty') return json(response, 200, { contractVersion: 'fixture', items: [], nextCursor: null, snapshotId: 'snap_fixture_0042', total: 0, limit: 50, sort: '-receivedAt,id' });
    const limit = Math.min(Number(url.searchParams.get('limit') ?? 50), 200);
    let items = baseRequests();
    const stateFilter = url.searchParams.get('state');
    const routeFilter = url.searchParams.get('routeClass');
    const search = url.searchParams.get('search')?.toLowerCase();
    const accountFilter = url.searchParams.get('account');
    if (stateFilter) items = items.filter(item => item.state === stateFilter);
    if (routeFilter) items = items.filter(item => item.routeClass === routeFilter);
    if (search) items = items.filter(item => item.id.toLowerCase().includes(search));
    if (accountFilter) items = items.filter(item => (item.attempts ?? []).some(attempt => attempt.account === accountFilter));
    if (state === 'large') {
      items = [];
      for (let index = 0; index < 120; index += 1) items.push({ id: `req-${String(index).padStart(12, '0')}`, turnId: `turn-${String(index).padStart(12, '0')}`, routeClass: index % 3 === 0 ? 'model' : 'model-auxiliary', state: index % 7 === 0 ? 'failed' : 'completed', receivedAt: T0 });
    }
    const start = url.searchParams.get('cursor') ? Number(url.searchParams.get('cursor')) : 0;
    items = [...items].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt) || b.id.localeCompare(a.id));
    const slice = items.slice(start, start + limit).map(({ attempts, timeline, timelineCompleteness, ...item }) => item);
    return json(response, 200, { contractVersion: 'fixture', items: slice, nextCursor: start + limit < items.length ? String(start + limit) : null, snapshotId: 'snap_fixture_0042', total: items.length, limit, sort: '-receivedAt,id' });
  }
  const requestMatch = /\/requests\/(req-[^/]+)(\/timeline)?$/.exec(path);
  if (requestMatch) {
    const request = baseRequests().find(candidate => candidate.id === requestMatch[1]) ?? (state === 'large' ? { id: requestMatch[1], turnId: 'turn-fixture', routeClass: 'model', state: 'completed', receivedAt: T0, attempts: [], timeline: [], timelineCompleteness: 'complete' } : null);
    if (!request) return problem(response, 404, 'not-found', 'request does not exist', false);
    if (requestMatch[2] === '/timeline') return json(response, 200, { requestId: request.id, items: request.timeline });
    return json(response, 200, request);
  }

  // sessions
  if (path.endsWith('/sessions') && method === 'GET') {
    const accountFilter = url.searchParams.get('account');
    let items = state === 'empty' ? [] : baseSessions();
    if (accountFilter) items = items.filter(session => sessionDetail(session.id)?.binding?.account === accountFilter);
    return json(response, 200, { contractVersion: 'fixture', items, nextCursor: null, snapshotId: 'snap_fixture_0042', total: items.length, limit: 50, sort: 'updatedAt,id' });
  }
  const sessionMatch = /\/sessions\/([^/]+)$/.exec(path);
  if (sessionMatch && !path.endsWith('/sessions')) {
    const detail = sessionDetail(decodeURIComponent(sessionMatch[1]));
    if (!detail) return problem(response, 404, 'not-found', 'session does not exist', false);
    return json(response, 200, detail);
  }

  // migrations
  if (path.endsWith('/migrations') && method === 'GET') {
    const items = state === 'empty' ? [] : baseMigrations().map(({ history, ...item }) => item);
    return json(response, 200, { contractVersion: 'fixture', items, nextCursor: null, snapshotId: 'snap_fixture_0042', total: items.length, limit: 50, sort: 'updatedAt,id' });
  }
  const migrationMatch = /\/migrations\/(mig-[^/]+)(\/recover)?$/.exec(path);
  if (migrationMatch) {
    const migration = baseMigrations().find(candidate => candidate.id === migrationMatch[1]);
    if (!migration) return problem(response, 404, 'not-found', 'migration does not exist', false);
    if (migrationMatch[2] === '/recover') return json(response, 202, { replayed: false, operationId: 'recoverMigration', status: migration.state === 'manual-action' ? 'recoverable' : 'succeeded', auditId: 'aud-simulated-recover', migration });
    return json(response, 200, migration);
  }

  // usage / quota
  if (path.endsWith('/usage/report')) {
    const preset = url.searchParams.get('preset');
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (preset && (from || to)) return problem(response, 400, 'report-input-conflict', 'a preset range does not accept explicit from/to/bucket', false);
    if (!preset && (!from || !to)) return problem(response, 400, 'report-range-invalid', 'a custom report range requires both from and to', false);
    if (preset && !REPORT_PRESETS[preset]) return problem(response, 400, 'report-preset-invalid', 'report preset must be one of 1d, 7d, 30d', false);
    if (from && to && Date.parse(from) >= Date.parse(to)) return problem(response, 400, 'report-range-invalid', 'report range start must be before its end', false);
    return json(response, 200, reportFor({ preset, from, to, bucket: url.searchParams.get('bucket') }, state === 'empty', state === 'unattributed'));
  }
  if (path.endsWith('/usage/analytics')) return json(response, 200, state === 'empty' ? { contractVersion: 'fixture', groupBy: ['model'], series: [], observationCount: 0, quality: 'unknown', freshness: 'fresh' } : analyticsFor(url.searchParams.get('groupBy') ?? 'model', state === 'unknown'));
  if (path.endsWith('/quota/history')) {
    const accountFilter = url.searchParams.get('account');
    const observedFrom = url.searchParams.get('observedFrom');
    const observedTo = url.searchParams.get('observedTo');
    const limit = Math.min(Number(url.searchParams.get('limit') ?? 50) || 50, 1000);
    let items = state === 'empty' ? [] : [...quotaRows(), ...quotaTrendRows()];
    if (accountFilter) items = items.filter(row => row.account === accountFilter);
    if (observedFrom) items = items.filter(row => Date.parse(row.observedAt) >= Date.parse(observedFrom));
    if (observedTo) items = items.filter(row => Date.parse(row.observedAt) <= Date.parse(observedTo));
    items = items.slice().sort((a, b) => (a.observedAt < b.observedAt ? 1 : a.observedAt > b.observedAt ? -1 : 0)).slice(0, limit);
    return json(response, 200, { contractVersion: 'fixture', snapshotId: 'quota:fixture', items, limit, nextCursor: null, quality: state === 'unknown' ? 'unknown' : 'authoritative', freshness: state === 'stale' ? 'stale' : 'fresh' });
  }
  if (path.endsWith('/usage')) {
    const accountFilter = url.searchParams.get('account');
    let rows = state === 'empty' ? [] : [
      { id: 'use-0042', active: true, corrects: null, account: 'acct-3f9a2c81d4e5b706', sessionId: 'b2c4d6e8-1a2b-4c5d-8e9f-0a1b2c3d4e01', requestId: 'req-8f21c4a9b6e34d01', attemptId: 'att-01', model: 'grok-4', category: 'total', value: 1842, unit: 'tokens', source: 'upstream', quality: 'authoritative', freshness: 'fresh', observedAt: T0 },
      { id: 'use-0043', active: true, corrects: null, account: 'acct-8b16f0a9c2d3e415', sessionId: null, requestId: null, attemptId: null, model: 'grok-4-mini', category: 'total', value: 96, unit: 'tokens', source: 'upstream', quality: 'authoritative', freshness: 'fresh', observedAt: T0 },
    ];
    if (accountFilter) rows = rows.filter(row => row.account === accountFilter);
    return json(response, 200, { contractVersion: 'fixture', snapshotId: 'usage:fixture', items: rows, limit: 50, nextCursor: null });
  }

  // audit
  if (path.endsWith('/audit/export')) {
    const lines = [...auditRows(), ...fixtureState.auditExtra].map(row => JSON.stringify(row)).join('\n') + '\n';
    response.writeHead(200, { 'content-type': 'application/jsonl; charset=utf-8', 'content-disposition': 'attachment; filename="grok-pool-audit.jsonl"', 'x-fixture-kind': 'simulated', 'cache-control': 'no-store' });
    return response.end(lines);
  }
  if (path.endsWith('/audit') && method === 'GET') {
    let items = [...auditRows(), ...fixtureState.auditExtra];
    const action = url.searchParams.get('action');
    const targetType = url.searchParams.get('targetType');
    const accountFilter = url.searchParams.get('account');
    if (action) items = items.filter(item => item.action.includes(action));
    if (targetType) items = items.filter(item => item.targetType === targetType);
    if (accountFilter) items = items.filter(item => item.targetPseudonym === accountFilter);
    if (state === 'empty') items = [];
    return json(response, 200, { contractVersion: 'fixture', items, nextCursor: null, snapshotId: 'audit:fixture' });
  }

  // settings
  if (path.endsWith('/settings')) {
    if (method === 'GET') return json(response, 200, { contractVersion: 'fixture', revision: fixtureState.settings.revision, items: fixtureState.settings.items });
    if (method === 'PATCH') {
      // Optimistic-concurrency parity with the real server: a stale If-Match 409s.
      const ifMatch = request.headers['if-match'];
      if (ifMatch && ifMatch !== `revision-${fixtureState.settings.revision}`) return problem(response, 409, 'revision-conflict', `Settings revision changed (now revision-${fixtureState.settings.revision})`, false);
      const restartRequired = [];
      for (const [name, value] of Object.entries(body.changes ?? {})) {
        const item = fixtureState.settings.items.find(candidate => candidate.name === name);
        if (!item) return problem(response, 400, 'setting-unknown', 'setting is not supported', false);
        if (item.writeOnly) { item.configured = true; item.source = 'stored'; }
        else {
          const rule = { 'management.pageSize': [1, 200], 'management.rateLimit': [1, 10000], 'runtime.requestTimeoutMs': [1000, 600000] }[name];
          if (rule && (!Number.isSafeInteger(Number(value)) || Number(value) < rule[0] || Number(value) > rule[1])) return problem(response, 400, 'setting-invalid', 'setting value is invalid', false);
          item.value = Number(value); item.source = 'stored';
        }
        if (item.restartRequired) restartRequired.push(name);
      }
      fixtureState.settings.revision += 1;
      return json(response, 200, { replayed: false, auditId: 'aud-simulated-settings', restartRequired, revision: fixtureState.settings.revision, items: fixtureState.settings.items });
    }
  }

  // backups / restores
  if (path.endsWith('/backups') && method === 'GET') return json(response, 200, { items: state === 'empty' ? [] : fixtureState.backups });
  if (path.endsWith('/backups') && method === 'POST') {
    const backup = { kind: 'backup', backupId: `bak-${Date.now()}`, status: 'succeeded', createdAt: new Date().toISOString(), schemaVersion: '1.0.0', bytes: 2_240_000, protectedRecordCount: fixtureState.accounts.length, download: { available: true, mediaType: 'application/x-directory', filename: 'grok-pool-backup-fixture.bundle' }, auditId: 'aud-simulated-backup' };
    fixtureState.backups.unshift(backup);
    return json(response, 202, backup);
  }
  const backupMatch = /\/backups\/([^/]+)$/.exec(path);
  if (backupMatch && method === 'GET') {
    const backup = fixtureState.backups.find(candidate => candidate.backupId === backupMatch[1]);
    if (!backup) return problem(response, 404, 'backup-not-found', 'backup does not exist', false);
    return json(response, 200, backup);
  }
  if (path.endsWith('/restores/preflight') && method === 'POST') {
    const backup = fixtureState.backups.find(candidate => candidate.backupId === body.backupId) ?? fixtureState.backups[0];
    if (!backup) return problem(response, 404, 'backup-not-found', 'backup is not available', false);
    return json(response, 200, {
      kind: 'restore', restoreId: crypto.randomUUID(), backupId: backup.backupId, status: 'preflight-passed',
      effect: 'replace-active-state', schemaVersion: backup.schemaVersion, createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(), confirmation: `fixture-signed.${crypto.randomBytes(12).toString('hex')}`, auditId: 'aud-simulated-preflight',
    });
  }
  if (path.endsWith('/restores') && method === 'POST') {
    return json(response, 202, {
      replayed: false, kind: 'restore', restoreId: crypto.randomUUID(), backupId: 'bak-20260718-0938', status: state === 'dependency' ? 'blocked' : 'succeeded',
      reasonCode: state === 'dependency' ? 'runtime-restart-orchestrator-required' : undefined, recovered: state !== 'dependency',
      effect: 'replace-active-state', updatedAt: new Date().toISOString(), auditId: 'aud-simulated-restore',
    });
  }
  const restoreMatch = /\/restores\/([^/]+)$/.exec(path);
  if (restoreMatch && method === 'GET') {
    return json(response, 200, { kind: 'restore', restoreId: restoreMatch[1], status: state === 'dependency' ? 'blocked' : 'succeeded', phase: 'completed', recovered: true, updatedAt: new Date().toISOString() });
  }

  // diagnostics
  if (path.endsWith('/diagnostics/download')) {
    const bodyText = JSON.stringify(diagnosticsBody(state), null, 2) + '\n';
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="grok-pool-diagnostics-2026-07-18.json"', 'x-fixture-kind': 'simulated', 'cache-control': 'no-store' });
    return response.end(bodyText);
  }
  if (path.endsWith('/diagnostics')) return json(response, 200, diagnosticsBody(state));

  // CLI-connect info (G3 data source; mirrors W2's getCliConnection shape). The
  // 'no-connect' fixture omits it so the UI's origin-fallback path is exercised.
  if (path.endsWith('/cli-connection')) {
    if (state === 'no-connect') return problem(response, 404, 'route-not-found', 'connection info unavailable', false);
    const chatBase = `${origin}/v1`;
    return json(response, 200, {
      contractVersion: 'grok-pool-cli-connection/v1',
      modelGateway: { available: true, origin, chatCompletionsBaseUrl: chatBase },
      recommendedEnv: { name: 'GROK_CLI_CHAT_PROXY_BASE_URL', value: chatBase, line: `export GROK_CLI_CHAT_PROXY_BASE_URL=${chatBase}` },
    });
  }

  return problem(response, 404, 'route-not-found', 'Fixture route not found', false);
}

const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };

function staticFile(response, pathname) {
  const requested = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = path.resolve(webRoot, requested);
  if (!filePath.startsWith(`${webRoot}${path.sep}`) && filePath !== webRoot) return problem(response, 400, 'unsafe-path', 'Unsafe asset path');
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) filePath = path.join(webRoot, 'index.html');
  const extension = path.extname(filePath);
  response.writeHead(200, {
    'content-type': contentTypes[extension] ?? 'application/octet-stream',
    'cache-control': extension === '.html' ? 'no-store' : 'public, max-age=31536000, immutable',
    'content-security-policy': webContentSecurityPolicy(webRoot),
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
  });
  fs.createReadStream(filePath).pipe(response);
}

export function createPhase3FixtureServer() {
  return http.createServer((request, response) => {
    const url = new URL(request.url, 'http://fixture.local');
    if (url.pathname.startsWith('/api/management/v1/')) {
      const relative = url.pathname.slice('/api/management/v1'.length);
      const state = fixtureOf(request, url);
      if (relative === '/compatibility' && state === 'incompatible') return json(response, 200, { apiVersion: 'v2', schemaVersion: '2.0.0', productVersion: '0.1.0-fixture', status: 'incompatible', namespace: '/api/management/v2', capabilities: { transport: 'executable', domainApis: 'pending' } });
      if (relative === '/openapi.json' && state === 'schema-mismatch') return json(response, 200, { openapi: '3.0.0', info: { version: '0.0.0' }, servers: [{ url: '/api/management/v0' }] });
      if (relative === '/protection' && state === 'forbidden') return problem(response, 403, 'request-protection-rejected', 'Management request protection rejected access', false);
      if (t01Paths.has(relative)) return void t01Handler(request, response);
      return void api(request, response, url).catch(error => { console.error(error); if (!response.headersSent) problem(response, 500, 'fixture-error', String(error?.message ?? error)); });
    }
    return staticFile(response, url.pathname);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!fs.existsSync(path.join(webRoot, 'index.html'))) throw new Error('Missing dist/web; run npm run web:build first');
  const server = createPhase3FixtureServer();
  server.listen(port, '127.0.0.1', () => process.stdout.write(`phase3 fixture http://127.0.0.1:${port}\n`));
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)));
}
