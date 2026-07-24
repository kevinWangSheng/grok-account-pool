#!/usr/bin/env node
// M07-E02 — Grok CLI billing and rate-limit discovery (read-only, real-account probe).
//
// DEFAULT IS DRY-RUN: prints the request plan and sends nothing upstream.
// Live mode requires BOTH:
//   - CLI flag:      --live
//   - Env ack:       M07_E02_LIVE_ACK=I-AUTHORIZE-READONLY-PROBE
//
// Fixed safety boundary (task file M07-E02):
//   - One GET each to /billing?format=credits, /billing, /user?include=subscription
//     against the cli-chat-proxy.grok.com/v1 provider; one retry per GET allowed only
//     after the existing credential refresh path reports an expired access token.
//   - One minimal POST /responses only when the three GETs did not supply the
//     allowlisted rate-limit header observation; smallest output, no personal data.
//   - No plan/billing mutation, no revocation, no payment, no Web/API-key endpoints.
//   - Bearer tokens, cookies, emails and response bodies are NEVER printed. Raw
//     captures go only to ignored .local/evidence/M07-E02/raw/ (mode 0600).
//
// Credential access goes through the repository services (Phase2Store +
// CredentialVault + OAuthLifecycleService refresh), never through hand-copied tokens.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { OAuthLifecycleService } from '../src/accounts/oauth-lifecycle.mjs';
import { findSecretClasses } from '../src/evidence/redaction.mjs';
import { CredentialVault } from '../src/security/credential-vault.mjs';
import { FileMasterKeyProvider } from '../src/security/key-provider.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const TASK_ID = 'M07-E02';
const LIVE_ACK_VALUE = 'I-AUTHORIZE-READONLY-PROBE';
const UPSTREAM_BASE_URL = (process.env.GROK_POOL_UPSTREAM || 'https://cli-chat-proxy.grok.com/v1').replace(/\/$/, '');
const DATA_DIR = path.resolve(process.env.GROK_POOL_DATA_DIR || '.local/grok-pool');
const RAW_DIR = path.resolve('.local/evidence/M07-E02/raw');
const SANITIZED_DIR = path.resolve('.local/evidence/M07-E02/sanitized');
const ORIGINAL_CAPTURE_DIR = path.resolve('.local/evidence/M07-E02');
const ORIGINAL_BUNDLE_PATH = path.join(ORIGINAL_CAPTURE_DIR, 'sanitized-bundle.json');
const ORIGINAL_SANITIZED_DIR = path.resolve('.local/evidence/M07-E02/sanitized-original-attempt');
const OAUTH_CLIENT_ID = 'b1a00492-073a-47ea-816f-4c329264a828';
const OIDC_TOKEN_ENDPOINT = process.env.GROK_POOL_TOKEN_ENDPOINT || 'https://auth.x.ai/oauth2/token';
const OIDC_AUTHORIZATION_ENDPOINT = 'https://auth.x.ai/oauth2/authorize';
const OAUTH_REDIRECT_URI = 'http://127.0.0.1:8788/callback';
const TOKEN_AUTH_MARKER = 'xai-grok-cli'; // non-secret fixed marker the pool always sends (src/runtime/gateway.mjs)
const CLI_CLIENT_VERSION = '0.2.93';
const REQUEST_TIMEOUT_MS = 15000;
const MAX_BODY_BYTES = 256 * 1024;

// Request plan. `budget.maxAttempts` includes the single refresh-gated retry.
const PLAN = Object.freeze([
  Object.freeze({ key: 'billing-credits', method: 'GET', pathAndQuery: '/billing?format=credits', budget: Object.freeze({ maxAttempts: 2 }) }),
  Object.freeze({ key: 'billing', method: 'GET', pathAndQuery: '/billing', budget: Object.freeze({ maxAttempts: 2 }) }),
  Object.freeze({ key: 'user-subscription', method: 'GET', pathAndQuery: '/user?include=subscription', budget: Object.freeze({ maxAttempts: 2 }) }),
  Object.freeze({
    key: 'responses-minimal', method: 'POST', pathAndQuery: '/responses', conditional: true,
    body: { model: 'grok-4.5', input: 'Reply with the single word OK.', stream: false, store: false, max_output_tokens: 16 },
    budget: Object.freeze({ maxAttempts: 2 }),
  }),
]);

// Headers sent upstream. Names mirror what the accepted CLI client sends and what
// the pool itself contributes (authorization + x-xai-token-auth are pool-swapped).
// Values of authorization are never logged anywhere.
const REQUEST_HEADER_NAMES = Object.freeze(['authorization', 'x-xai-token-auth', 'accept', 'content-type', 'user-agent', 'x-grok-client-version']);

// Allowlisted response header names worth classifying for rate-limit evidence.
// Values are never recorded; only name, inferred scope/unit and value shape.
const RATE_LIMIT_HEADER_ALLOWLIST = /^x-ratelimit-|^retry-after$|^x-request-id$|^x-zero-data-retention/;

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const nowIso = () => new Date().toISOString();

function fail(message) {
  console.error(`m07-e02: ${message}`);
  process.exit(2);
}

function printPlan() {
  const host = new URL(UPSTREAM_BASE_URL).host;
  console.log(JSON.stringify({
    taskId: TASK_ID,
    mode: 'dry-run',
    providerHost: host,
    upstreamRequestsSent: 0,
    requestPlan: PLAN.map(item => ({
      key: item.key,
      method: item.method,
      url: `${UPSTREAM_BASE_URL}${item.pathAndQuery}`,
      conditional: Boolean(item.conditional),
      condition: item.conditional ? 'issued only when the three GETs supplied no allowlisted rate-limit header observation' : null,
      maxAttemptsIncludingRefreshRetry: item.budget.maxAttempts,
      requestHeaderNames: REQUEST_HEADER_NAMES,
    })),
    gates: {
      liveCliFlag: '--live',
      liveEnvAck: `M07_E02_LIVE_ACK=${LIVE_ACK_VALUE}`,
    },
    rawCaptureDir: path.relative(process.cwd(), RAW_DIR),
    note: 'dry-run sent zero upstream requests and accessed no credentials',
  }, null, 2));
}

// ── Sanitizing field walk ─────────────────────────────────────────────────────
// Records nested field paths and JSON types only — never values. Numbers are
// classified by range validity, strings by shape; nothing raw survives.
function walkFields(value, pathParts, out) {
  const here = pathParts.join('.');
  if (value === null) { out.push({ path: here || '(root)', type: 'null' }); return; }
  if (Array.isArray(value)) {
    out.push({ path: here || '(root)', type: 'array', length: value.length });
    for (const item of value.slice(0, 50)) walkFields(item, [...pathParts, '[]'], out);
    return;
  }
  if (typeof value === 'object') {
    out.push({ path: here || '(root)', type: 'object', keys: Object.keys(value).sort() });
    for (const [key, child] of Object.entries(value)) walkFields(child, [...pathParts, key], out);
    return;
  }
  if (typeof value === 'number') {
    out.push({
      path: here, type: 'number',
      finite: Number.isFinite(value),
      negative: value < 0,
      integer: Number.isInteger(value),
      percentRangeValid: value >= 0 && value <= 100,
    });
    return;
  }
  if (typeof value === 'boolean') { out.push({ path: here, type: 'boolean' }); return; }
  // string: classify shape only.
  const parsed = Date.parse(value);
  out.push({
    path: here, type: 'string',
    empty: value.length === 0,
    shape: /^https?:\/\//.test(value) ? 'url'
      : Number.isFinite(parsed) && /^\d{4}-\d{2}-\d{2}T/.test(value) ? 'iso-timestamp'
      : /@/.test(value) ? 'email-like(redacted)'
      : /^[0-9a-f-]{36}$/i.test(value) ? 'uuid-like(redacted)'
      : 'string(redacted)',
  });
}

function findPaths(fields, pattern) {
  return fields.filter(field => pattern.test(field.path));
}

function classifyHeaderValueShape(name, value) {
  const text = String(value ?? '');
  if (/^-?\d+$/.test(text)) {
    const numeric = Number(text);
    if (/reset|retry-after/.test(name)) return { shape: 'integer', unitHint: name === 'retry-after' ? 'seconds-duration-or-epoch' : 'epoch-or-duration-seconds' };
    return { shape: 'integer', unitHint: 'count', nonNegative: numeric >= 0 };
  }
  if (Number.isFinite(Date.parse(text))) return { shape: 'iso-timestamp', unitHint: 'time' };
  if (text === 'true' || text === 'false') return { shape: 'boolean-string' };
  return { shape: 'other-string' };
}

function headerScope(name) {
  if (/requests?/.test(name)) return 'request';
  if (/tokens?/.test(name)) return 'token';
  if (name === 'retry-after') return 'response';
  return 'unknown';
}

// Analyze a parsed JSON body for period semantics without keeping timestamps.
function analyzePeriods(fields) {
  const objects = fields.filter(field => field.type === 'object' && Array.isArray(field.keys));
  const periods = [];
  for (const object of objects) {
    // snake_case and camelCase period keys: currentPeriod.start/end,
    // billingPeriodStart/billingPeriodEnd, period_start/period_end, ...
    const startKey = object.keys.find(key => /(^|_)(start|begin|from)(_|$)/i.test(key) || /(Start|Begin|From)$/.test(key));
    const endKey = object.keys.find(key => /(^|_)(end|until|to|reset)(_|$)/i.test(key) || /(End|Until|Reset|ResetAt)$/.test(key));
    if (!startKey && !endKey) continue;
    periods.push({
      containerPath: object.path,
      startField: startKey ? `${object.path}.${startKey}` : null,
      endField: endKey ? `${object.path}.${endKey}` : null,
      startParseable: null, endParseable: null, orderingValid: null, durationClass: null,
    });
  }
  return periods;
}

function analyzeBody(bodyText) {
  const result = {
    bodyBytes: Buffer.byteLength(bodyText),
    bodySha256: sha256(bodyText),
    jsonParseable: false,
    fields: [],
    presence: {
      plan: false,
      usageLimitOrRemaining: false,
      productUsage: false,
      periodStartEndOrReset: false,
      cost: false,
      emailLikeFieldPresent: false,
    },
    periods: [],
    numericViolations: [],
  };
  let parsed;
  try { parsed = JSON.parse(bodyText); } catch { return result; }
  result.jsonParseable = true;
  if (parsed === null || typeof parsed !== 'object') return result;
  walkFields(parsed, [], result.fields);
  const byPath = new Map(result.fields.map(field => [field.path, field]));
  result.presence.plan = findPaths(result.fields, /plan|subscription|tier|product/i).length > 0;
  result.presence.usageLimitOrRemaining = findPaths(result.fields, /usage|limit|remaining|used|percent|credits?/i).length > 0;
  result.presence.productUsage = findPaths(result.fields, /product/i).length > 0;
  result.presence.periodStartEndOrReset = findPaths(result.fields, /period|start|end|reset|window/i).length > 0;
  result.presence.cost = findPaths(result.fields, /cost|usd|price|amount/i).length > 0;
  result.presence.emailLikeFieldPresent = result.fields.some(field => field.shape === 'email-like(redacted)');

  // Period semantics: re-walk the parsed value to validate parseability and
  // ordering, then discard the timestamps themselves.
  const periodContainers = analyzePeriods(result.fields);
  const readAt = dotted => dotted.split('.').reduce((value, key) => {
    if (value === undefined || value === null) return undefined;
    if (key === '[]') return Array.isArray(value) ? value[0] : undefined;
    return value[key];
  }, parsed);
  result.periods = periodContainers.map(period => {
    const startValue = period.startField ? readAt(period.startField) : undefined;
    const endValue = period.endField ? readAt(period.endField) : undefined;
    const startMs = typeof startValue === 'string' ? Date.parse(startValue) : Number.isFinite(startValue) ? Number(startValue) : NaN;
    const endMs = typeof endValue === 'string' ? Date.parse(endValue) : Number.isFinite(endValue) ? Number(endValue) : NaN;
    const startParseable = period.startField ? Number.isFinite(startMs) : null;
    const endParseable = period.endField ? Number.isFinite(endMs) : null;
    let orderingValid = null; let durationClass = null;
    if (startParseable && endParseable) {
      orderingValid = endMs > startMs;
      const days = (endMs - startMs) / 86400000;
      durationClass = days >= 6.5 && days <= 7.5 ? 'weekly-7d'
        : days >= 27 && days <= 31.5 ? 'monthly-28-31d'
        : days >= 0.19 && days <= 0.26 ? 'five-hour-class'
        : orderingValid ? 'other' : 'invalid';
    }
    return { ...period, startParseable, endParseable, orderingValid, durationClass };
  });

  // Numeric range validity for usage-like numbers: negative, non-finite, or
  // out-of-range percentages are violations (never coerced to zero).
  for (const field of result.fields) {
    if (field.type !== 'number') continue;
    if (field.finite === false) result.numericViolations.push({ path: field.path, violation: 'non-finite' });
    else if (field.negative) result.numericViolations.push({ path: field.path, violation: 'negative' });
    else if (/percent/i.test(field.path) && !field.percentRangeValid) result.numericViolations.push({ path: field.path, violation: 'percent-out-of-range' });
  }
  void byPath;
  return result;
}

function statusClassification(status) {
  if (status === 200) return 'ok';
  if (status === 204) return 'empty-no-content';
  if (status === 401) return 'authorization';
  if (status === 403) return 'ownership-or-authorization';
  if (status === 404) return 'route-not-found';
  if (status === 429) return 'rate-limit-or-exhaustion';
  if (status >= 500) return 'upstream-server';
  if (status >= 400) return 'upstream-client';
  return 'unexpected-status';
}

function runClassificationVerification() {
  const planned = PLAN[0];
  const cases = [
    { name: 'no-content', result: { outcome: 'http', status: 204, headers: {}, bodyText: '' }, classification: 'empty-no-content', jsonParseable: false },
    { name: 'unauthorized', result: { outcome: 'http', status: 401, headers: {}, bodyText: '{"error":"unauthorized"}' }, classification: 'authorization', jsonParseable: true },
    { name: 'forbidden', result: { outcome: 'http', status: 403, headers: {}, bodyText: '{"error":"forbidden"}' }, classification: 'ownership-or-authorization', jsonParseable: true },
    { name: 'not-found', result: { outcome: 'http', status: 404, headers: {}, bodyText: '{"error":"not-found"}' }, classification: 'route-not-found', jsonParseable: true },
    { name: 'rate-limit', result: { outcome: 'http', status: 429, headers: { 'retry-after': '10' }, bodyText: '{"error":"rate-limit"}' }, classification: 'rate-limit-or-exhaustion', jsonParseable: true },
    { name: 'server-error', result: { outcome: 'http', status: 503, headers: {}, bodyText: '{"error":"unavailable"}' }, classification: 'upstream-server', jsonParseable: true },
    { name: 'malformed-json', result: { outcome: 'http', status: 200, headers: { 'content-type': 'application/json' }, bodyText: '{not-json' }, classification: 'ok', jsonParseable: false },
    { name: 'timeout', result: { outcome: 'timeout', status: null, headers: {}, bodyText: '' }, classification: 'timeout', jsonParseable: false },
    { name: 'network-error', result: { outcome: 'network-error', status: null, headers: {}, bodyText: '' }, classification: 'network-error', jsonParseable: false },
  ];
  const results = cases.map(testCase => {
    const observation = captureObservation(planned, testCase.result, { writeRaw: false });
    const pass = observation.classification === testCase.classification
      && observation.jsonParseable === testCase.jsonParseable;
    return {
      name: testCase.name,
      expectedClassification: testCase.classification,
      actualClassification: observation.classification,
      expectedJsonParseable: testCase.jsonParseable,
      actualJsonParseable: observation.jsonParseable,
      pass,
    };
  });
  const report = {
    taskId: TASK_ID,
    mode: 'classification-verification',
    networkAccess: false,
    credentialAccess: false,
    cases: results,
    pass: results.every(result => result.pass),
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exitCode = 1;
}

// Build one sanitized observation from a probe result. The raw capture (status,
// headers, body) goes only to ignored .local/evidence/M07-E02/raw/ with 0600.
function captureObservation(planned, result, {
  writeRaw = true,
  observedAt = nowIso(),
  includeRawReference = writeRaw,
} = {}) {
  const contentType = result.headers['content-type'] ?? null;
  const analysis = result.outcome === 'http' ? analyzeBody(result.bodyText) : null;
  const rawPath = path.join(RAW_DIR, `${planned.key}.json`);
  if (writeRaw) {
    fs.writeFileSync(rawPath, JSON.stringify({
      taskId: TASK_ID, route: planned.key, method: planned.method, pathAndQuery: planned.pathAndQuery,
      observedAt, status: result.status, outcome: result.outcome, headers: result.headers, body: result.bodyText,
    }), { mode: 0o600 });
    fs.chmodSync(rawPath, 0o600);
  }
  const rateLimitHeaders = Object.entries(result.headers)
    .filter(([name]) => RATE_LIMIT_HEADER_ALLOWLIST.test(name))
    .map(([name, value]) => ({ name, scope: headerScope(name), ...classifyHeaderValueShape(name, value) }));
  return {
    route: planned.key,
    method: planned.method,
    pathAndQuery: planned.pathAndQuery,
    observedAt,
    outcome: result.outcome,
    status: result.status,
    classification: result.outcome === 'http' ? statusClassification(result.status) : result.outcome,
    contentType,
    bodySha256: analysis?.bodySha256 ?? null,
    bodyBytes: analysis?.bodyBytes ?? 0,
    jsonParseable: analysis?.jsonParseable ?? false,
    fields: analysis?.fields ?? [],
    presence: analysis?.presence ?? null,
    periods: analysis?.periods ?? [],
    numericViolations: analysis?.numericViolations ?? [],
    rateLimitHeaders,
    ...(includeRawReference ? { rawCaptureRelativePath: path.relative(process.cwd(), rawPath) } : {}),
  };
}

function readJson(filePath, missingMessage) {
  if (!fs.existsSync(filePath)) fail(missingMessage);
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function normalizeHeaders(headers) {
  return Object.fromEntries(Object.entries(headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]));
}

function retainedLineageSummary() {
  const rawWrapperFiles = PLAN.map(planned => path.join(RAW_DIR, `${planned.key}.json`));
  const originalAttemptFiles = PLAN.map(planned => path.join(ORIGINAL_CAPTURE_DIR, `${planned.key}.attempt1.json`));
  const rawWrappersPresent = rawWrapperFiles.every(filePath => fs.existsSync(filePath));
  const originalAttemptsPresent = originalAttemptFiles.every(filePath => fs.existsSync(filePath))
    && fs.existsSync(ORIGINAL_BUNDLE_PATH);
  if (!rawWrappersPresent || !originalAttemptsPresent) {
    return { rawWrappersPresent, originalAttemptsPresent, conflict: false, conflictingRoutes: [] };
  }

  const conflictingRoutes = [];
  for (const planned of PLAN) {
    const wrapper = JSON.parse(fs.readFileSync(path.join(RAW_DIR, `${planned.key}.json`), 'utf8'));
    const attempt = JSON.parse(fs.readFileSync(path.join(ORIGINAL_CAPTURE_DIR, `${planned.key}.attempt1.json`), 'utf8'));
    const wrapperBody = String(wrapper.body ?? '');
    const attemptBody = Buffer.from(String(attempt.bodyBase64 ?? ''), 'base64');
    if (sha256(wrapperBody) !== sha256(attemptBody)
      || Buffer.byteLength(wrapperBody) !== attemptBody.byteLength
      || wrapper.observedAt !== attempt.observedAt) {
      conflictingRoutes.push(planned.key);
    }
  }
  const bundle = JSON.parse(fs.readFileSync(ORIGINAL_BUNDLE_PATH, 'utf8'));
  const rawBudgetPath = path.join(SANITIZED_DIR, 'request-budget.json');
  const rawRefreshCount = fs.existsSync(rawBudgetPath)
    ? Number(JSON.parse(fs.readFileSync(rawBudgetPath, 'utf8')).refreshEvents ?? 0)
    : null;
  const originalRefreshCount = Number(bundle.refreshCount ?? 0);
  const refreshCountConflict = rawRefreshCount !== null && rawRefreshCount !== originalRefreshCount;
  return {
    rawWrappersPresent,
    originalAttemptsPresent,
    conflict: conflictingRoutes.length > 0 || refreshCountConflict,
    conflictingRoutes,
    refreshCountConflict,
  };
}

function originalBundleCorrelation(observations, bundle) {
  const bundleByRoute = new Map((bundle.observations ?? []).map(item => [item.routeKey, item]));
  const routes = observations.map(observation => {
    const expected = bundleByRoute.get(observation.route);
    return {
      route: observation.route,
      statusMatches: Boolean(expected) && observation.status === expected.status,
      bodyHashMatches: Boolean(expected) && observation.bodySha256 === expected.bodySha256,
      bodyBytesMatch: Boolean(expected) && observation.bodyBytes === expected.bodyBytes,
      observedAtMatches: Boolean(expected) && observation.observedAt === expected.observedAt,
    };
  });
  return {
    routes,
    pass: routes.length === PLAN.length
      && routes.every(route => route.statusMatches && route.bodyHashMatches
        && route.bodyBytesMatch && route.observedAtMatches),
  };
}

function originalBudgetFromBundle(bundle) {
  const counts = Object.fromEntries(PLAN.map(planned => [
    planned.key,
    Number(bundle.requestBudget?.[planned.key] ?? 0),
  ]));
  const limits = Object.fromEntries(PLAN.map(planned => [
    planned.key,
    Number(bundle.requestBudget?.limit?.[planned.key] ?? planned.budget.maxAttempts),
  ]));
  return {
    taskId: TASK_ID,
    lineage: 'original-attempt',
    source: 'retained original sanitized bundle request counters',
    counts,
    limits,
    totalRecorded: Object.values(counts).reduce((sum, count) => sum + count, 0),
    refreshCount: Number(bundle.refreshCount ?? 0),
    individuallyWithinDeclaredBudget: PLAN.every(planned => counts[planned.key] <= limits[planned.key]),
    authorizationComplianceProvable: false,
    provenanceAnomaly: 'a separate retained raw-wrapper lineage exists; actual upstream total is not provable from retained evidence',
  };
}

async function reanalyzeOriginalAttempt() {
  const bundle = readJson(ORIGINAL_BUNDLE_PATH, 'original sanitized bundle missing');
  const observations = PLAN.map(planned => {
    const capture = readJson(
      path.join(ORIGINAL_CAPTURE_DIR, `${planned.key}.attempt1.json`),
      `original attempt capture missing for ${planned.key}`,
    );
    if (capture.routeKey !== planned.key || capture.attempt !== 1) {
      fail(`original attempt metadata mismatch for ${planned.key}`);
    }
    return captureObservation(planned, {
      outcome: 'http',
      status: capture.status,
      headers: normalizeHeaders(capture.headers),
      bodyText: Buffer.from(String(capture.bodyBase64 ?? ''), 'base64').toString('utf8'),
    }, { writeRaw: false, observedAt: capture.observedAt, includeRawReference: false });
  });
  const correlation = originalBundleCorrelation(observations, bundle);
  if (!correlation.pass) fail('original attempt captures do not correlate to the retained sanitized bundle');

  const safeEnvironment = {
    commit: bundle.environment?.commit ?? null,
    cliVersion: bundle.environment?.cliVersion ?? null,
    providerHost: bundle.environment?.providerHost ?? null,
    accountClass: bundle.environment?.accountClass ?? null,
  };
  const report = {
    taskId: TASK_ID,
    lineage: 'original-attempt',
    reanalyzedAt: nowIso(),
    environment: safeEnvironment,
    observations,
    hypotheses: buildHypothesisMatrix(observations),
    bundleCorrelation: correlation,
    provenanceStatus: 'conflicted-retained-lineages',
  };
  const budget = originalBudgetFromBundle(bundle);
  fs.mkdirSync(ORIGINAL_SANITIZED_DIR, { recursive: true, mode: 0o700 });
  fs.chmodSync(ORIGINAL_SANITIZED_DIR, 0o700);
  const sanitizedPaths = writeSanitized(report, budget, { targetDir: ORIGINAL_SANITIZED_DIR });
  const redactionReport = scanArtifacts(sanitizedPaths, '\u0000never-match');
  redactionReport.networkAccess = false;
  redactionReport.credentialAccess = false;
  fs.writeFileSync(
    path.join(ORIGINAL_SANITIZED_DIR, 'redaction-report.json'),
    `${JSON.stringify(redactionReport, null, 2)}\n`,
    { mode: 0o600 },
  );
  console.log(JSON.stringify({
    taskId: TASK_ID,
    mode: 'reanalyze-local',
    lineage: 'original-attempt',
    networkAccess: false,
    credentialAccess: false,
    routes: correlation.routes,
    bundleCorrelationPassed: correlation.pass,
    authorizationComplianceProvable: false,
    redactionOk: redactionReport.ok,
  }, null, 2));
  if (!redactionReport.ok) process.exitCode = 1;
}

// Offline re-analysis is fail-closed when more than one contradictory retained
// lineage is present. A caller must explicitly name a lineage for forensic
// regeneration; selecting one never resolves or accepts the provenance anomaly.
async function runReanalyzeLocal({ lineage = null } = {}) {
  const lineageSummary = retainedLineageSummary();
  if (!lineage && lineageSummary.conflict) {
    fail(`conflicting retained evidence lineages detected (${lineageSummary.conflictingRoutes.length} route-body/timestamp conflicts; refresh-count conflict=${Boolean(lineageSummary.refreshCountConflict)}); rerun with an explicit --lineage for forensic regeneration`);
  }
  if (lineage === 'original-attempt') {
    await reanalyzeOriginalAttempt();
    return;
  }
  if (lineage && lineage !== 'raw-wrapper') fail(`unsupported retained lineage: ${lineage}`);
  if (!fs.existsSync(RAW_DIR)) fail('no raw captures found; run the gated live probe first');
  const budgetPath = path.join(SANITIZED_DIR, 'request-budget.json');
  if (!fs.existsSync(budgetPath)) fail('request-budget.json missing; cannot re-analyze without the live budget record');
  const budget = JSON.parse(fs.readFileSync(budgetPath, 'utf8'));
  const previous = JSON.parse(fs.readFileSync(path.join(SANITIZED_DIR, 'observations.json'), 'utf8'));
  const observations = [];
  for (const planned of PLAN) {
    const rawPath = path.join(RAW_DIR, `${planned.key}.json`);
    if (!fs.existsSync(rawPath)) continue;
    const raw = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
    observations.push(captureObservation(planned, {
      outcome: raw.outcome, status: raw.status, headers: raw.headers, bodyText: raw.body,
    }, { writeRaw: false, observedAt: raw.observedAt, includeRawReference: false }));
  }
  const report = {
    taskId: TASK_ID,
    observedAt: previous.observedAt,
    reanalyzedAt: nowIso(),
    environment: previous.environment,
    selection: previous.selection,
    observations,
    hypotheses: buildHypothesisMatrix(observations),
  };
  const sanitizedPaths = writeSanitized(report, budget, { targetDir: SANITIZED_DIR });
  // The raw account UUID is never persisted, so the raw-account-id scan ran at
  // live capture time; re-analysis repeats all other checks.
  const redactionReport = scanArtifacts(sanitizedPaths, '\u0000never-match');
  redactionReport.rawAccountIdCheck = 'performed-at-live-capture (raw id is never persisted)';
  fs.writeFileSync(path.join(SANITIZED_DIR, 'redaction-report.json'), `${JSON.stringify(redactionReport, null, 2)}\n`, { mode: 0o600 });
  console.log(JSON.stringify({
    taskId: TASK_ID, mode: 'reanalyze-local', networkAccess: false,
    routes: observations.map(item => ({ route: item.route, status: item.status, periods: item.periods })),
    redactionOk: redactionReport.ok,
  }, null, 2));
  if (!redactionReport.ok) process.exitCode = 1;
}
async function runLive() {
  fs.mkdirSync(RAW_DIR, { recursive: true, mode: 0o700 });
  fs.mkdirSync(SANITIZED_DIR, { recursive: true, mode: 0o700 });
  fs.chmodSync(path.dirname(RAW_DIR), 0o700);
  fs.chmodSync(RAW_DIR, 0o700);
  fs.chmodSync(SANITIZED_DIR, 0o700);

  const budget = {
    taskId: TASK_ID,
    observedAt: nowIso(),
    providerHost: new URL(UPSTREAM_BASE_URL).host,
    gates: { cliFlag: true, envAck: true },
    plan: PLAN.map(item => ({ key: item.key, method: item.method, pathAndQuery: item.pathAndQuery, maxAttempts: item.budget.maxAttempts, conditional: Boolean(item.conditional) })),
    attempts: [],
    refreshEvents: 0,
    responsesRequestIssued: false,
    responsesSkipReason: null,
    budgetExceeded: false,
  };
  const attemptCounts = new Map();
  const recordAttempt = (key, classification) => {
    const count = (attemptCounts.get(key) ?? 0) + 1;
    attemptCounts.set(key, count);
    const planned = PLAN.find(item => item.key === key);
    if (count > planned.budget.maxAttempts) {
      budget.budgetExceeded = true;
      throw new Error(`request budget exceeded for ${key}`);
    }
    budget.attempts.push({ key, ordinal: count, classification, at: nowIso() });
  };

  // Environment metadata (no secrets).
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim() ?? 'unknown';
  const grokVersion = spawnSync(process.env.GROK_POOL_GROK_BIN ?? 'grok', ['--version'], { encoding: 'utf8' }).stdout?.trim() ?? 'unavailable';
  const environment = {
    repoCommit: commit,
    grokCliVersion: grokVersion,
    nodeVersion: process.version,
    platform: process.platform,
    providerHost: budget.providerHost,
    dataDirRelative: path.relative(process.cwd(), DATA_DIR),
  };

  // Repository credential services. The store open acquires the data-directory
  // writer lease; it is released in the finally block below.
  const store = await Phase2Store.open({ dataDir: DATA_DIR });
  let vault = null;
  try {
    const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(DATA_DIR, 'keys') });
    vault = await CredentialVault.open({ store, keyProvider });

    // The existing refresh path: identical provider wiring to scripts/production-server.mjs
    // (public PKCE client, refresh_token grant against the discovered auth.x.ai
    // token endpoint). Only refresh is used by this probe.
    const provider = {
      exchangeCode: async () => { throw new Error('exchange-not-used-by-m07-e02'); },
      async refresh({ refreshToken, clientId }) {
        const form = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId });
        const response = await fetch(OIDC_TOKEN_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: form, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          const error = new Error(`token endpoint responded ${response.status}`);
          if (typeof body.error === 'string') { error.oauthError = body.error; error.code = body.error; }
          throw error;
        }
        if (typeof body.access_token !== 'string') throw new Error('token response is missing an access token');
        const expiresIn = Number.isFinite(Number(body.expires_in)) && Number(body.expires_in) > 0 ? Number(body.expires_in) : 900;
        return {
          accessToken: body.access_token,
          refreshToken: typeof body.refresh_token === 'string' && body.refresh_token ? body.refresh_token : refreshToken,
          expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
          tokenType: String(body.token_type ?? 'bearer').toLowerCase() === 'session' ? 'session' : 'bearer',
        };
      },
    };
    const oauthService = new OAuthLifecycleService({
      store, vault, keyProvider, provider,
      identityVerifier: async () => { throw new Error('identity-verification-not-used-by-m07-e02'); },
      clientId: OAUTH_CLIENT_ID,
      authorizationEndpoint: OIDC_AUTHORIZATION_ENDPOINT,
      redirectUri: OAUTH_REDIRECT_URI,
    });

    // Select ONE active subscription account through the repository account
    // records: enabled + authorized + healthy + credential present. Deterministic
    // (first by id); only the pseudonymous hash is ever recorded.
    const candidates = store.listAccounts({ limit: 1000 })
      .filter(account => account.administrative_state === 'enabled'
        && account.authorization_state === 'authorized'
        && account.health_state === 'healthy'
        && vault.metadata(account.id) !== null)
      .sort((a, b) => a.id.localeCompare(b.id));
    if (candidates.length === 0) fail('no active (enabled/authorized/healthy/credentialed) account available');
    const account = candidates[0];
    const accountPseudonym = sha256(`${TASK_ID}${account.id}`).slice(0, 12);
    const selection = {
      accountClass: 'grok-cli-oauth-subscription',
      accountPseudonym,
      eligibleAccountCount: candidates.length,
      selectionRule: 'first-by-id among enabled+authorized+healthy+credentialed',
      planClassFromOidcMetadata: store.getAuthorizationMetadata(account.id)?.plan_class ?? null,
    };

    // Token access helper mirroring the gateway: the vault reports an expired
    // access token, the existing refresh path rotates it once, then one retry.
    async function withAccessToken(operation) {
      try {
        return await vault.withAccessToken(account.id, operation);
      } catch (error) {
        if (error?.code !== 'access-token-expired') throw error;
        budget.refreshEvents += 1;
        await oauthService.refresh(account.id);
        return vault.withAccessToken(account.id, operation);
      }
    }

    async function sendProbeRequest(planned) {
      const headers = {
        accept: 'application/json',
        'user-agent': `grok-cli/${CLI_CLIENT_VERSION}`,
        'x-grok-client-version': CLI_CLIENT_VERSION,
        'x-xai-token-auth': TOKEN_AUTH_MARKER,
      };
      let body;
      if (planned.method === 'POST') {
        headers['content-type'] = 'application/json';
        body = JSON.stringify(planned.body);
      }
      return withAccessToken(async accessToken => {
        headers.authorization = `Bearer ${accessToken}`;
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(new Error('timeout')), REQUEST_TIMEOUT_MS);
          let response;
          try {
            response = await fetch(`${UPSTREAM_BASE_URL}${planned.pathAndQuery}`, { method: planned.method, headers, body, signal: controller.signal });
          } catch (error) {
            const outcome = error?.name === 'TimeoutError' || /timeout/i.test(error?.message ?? '') ? 'timeout' : 'network-error';
            recordAttempt(planned.key, outcome);
            return { outcome, status: null, headers: {}, bodyText: '' };
          } finally {
            clearTimeout(timer);
          }
          const responseHeaders = {};
          for (const [name, value] of response.headers.entries()) responseHeaders[name] = value;
          delete responseHeaders['set-cookie'];
          let bodyText = await response.text();
          if (Buffer.byteLength(bodyText) > MAX_BODY_BYTES) bodyText = bodyText.slice(0, MAX_BODY_BYTES);
          recordAttempt(planned.key, statusClassification(response.status));
          return { outcome: 'http', status: response.status, headers: responseHeaders, bodyText };
        } finally {
          delete headers.authorization;
        }
      });
    }

    const observations = [];
    let rateLimitHeadersSeen = false;
    for (const planned of PLAN) {
      if (planned.conditional && rateLimitHeadersSeen) {
        budget.responsesSkipReason = 'rate-limit headers already observed on billing/user GETs';
        continue;
      }
      if (planned.conditional) budget.responsesRequestIssued = true;
      const result = await sendProbeRequest(planned);
      const observation = captureObservation(planned, result);
      if (observation.rateLimitHeaders.some(header => header.name.startsWith('x-ratelimit-'))) rateLimitHeadersSeen = true;
      observations.push(observation);
    }

    const report = {
      taskId: TASK_ID,
      observedAt: nowIso(),
      environment,
      selection,
      observations,
      hypotheses: buildHypothesisMatrix(observations),
    };

    // Write sanitized artifacts, then scan every artifact for secret classes,
    // emails, JWTs and the raw account identity before anything leaves .local.
    const sanitizedPaths = writeSanitized(report, budget);
    const redactionReport = scanArtifacts(sanitizedPaths, account.id);
    fs.writeFileSync(path.join(SANITIZED_DIR, 'redaction-report.json'), `${JSON.stringify(redactionReport, null, 2)}\n`, { mode: 0o600 });

    // Safe console summary: statuses and counts only.
    console.log(JSON.stringify({
      taskId: TASK_ID,
      mode: 'live',
      providerHost: budget.providerHost,
      accountPseudonym: selection.accountPseudonym,
      eligibleAccountCount: selection.eligibleAccountCount,
      refreshEvents: budget.refreshEvents,
      requests: observations.map(item => ({ route: item.route, status: item.status, classification: item.classification, contentType: item.contentType, jsonParseable: item.jsonParseable, fieldCount: item.fields.length, rateLimitHeaderNames: item.rateLimitHeaders.map(header => header.name) })),
      responsesRequestIssued: budget.responsesRequestIssued,
      responsesSkipReason: budget.responsesSkipReason,
      budgetExceeded: budget.budgetExceeded,
      redactionOk: redactionReport.ok,
      sanitizedDir: path.relative(process.cwd(), SANITIZED_DIR),
    }, null, 2));
    if (budget.budgetExceeded || !redactionReport.ok) process.exitCode = 1;
  } finally {
    vault?.close?.();
    await store.close();
  }
}

function buildHypothesisMatrix(observations) {
  const byRoute = new Map(observations.map(item => [item.route, item]));
  const credits = byRoute.get('billing-credits');
  const billing = byRoute.get('billing');
  const user = byRoute.get('user-subscription');
  const has = (obs, pattern) => Boolean(obs?.fields?.some(field => pattern.test(field.path)));
  const field = (obs, pattern) => obs?.fields?.find(f => pattern.test(f.path)) ?? null;
  const ok = obs => obs?.status === 200 && obs?.jsonParseable;
  return [
    {
      hypothesis: 'weekly usage percent via /billing?format=credits (creditUsagePercent)',
      source: 'grok2api+sub2api source-code',
      observedRoute: 'billing-credits',
      endpointClassification: credits?.classification ?? 'not-attempted',
      observed: ok(credits) && has(credits, /creditUsagePercent|usagePercent|percent/i),
      observedPaths: ok(credits) ? findPaths(credits.fields, /percent|credits|usage|remaining|limit/i).map(f => `${f.path}:${f.type}`) : [],
      numericViolations: credits?.numericViolations ?? [],
    },
    {
      hypothesis: 'currentPeriod.start/end via /billing?format=credits',
      source: 'grok2api+sub2api source-code',
      observedRoute: 'billing-credits',
      endpointClassification: credits?.classification ?? 'not-attempted',
      observed: ok(credits) && (credits.periods?.length ?? 0) > 0,
      periods: credits?.periods ?? [],
    },
    {
      hypothesis: 'plan via /user?include=subscription',
      source: 'existing pool adaptation + grok2api source-code',
      observedRoute: 'user-subscription',
      endpointClassification: user?.classification ?? 'not-attempted',
      observed: ok(user) && has(user, /plan|subscription|tier/i),
      observedPaths: ok(user) ? findPaths(user.fields, /plan|subscription|tier|product/i).map(f => `${f.path}:${f.type}`) : [],
    },
    {
      hypothesis: 'monthly limit/used via /billing',
      source: 'sub2api source-code',
      observedRoute: 'billing',
      endpointClassification: billing?.classification ?? 'not-attempted',
      observed: ok(billing) && has(billing, /limit|used|usage|remaining|credits/i),
      observedPaths: ok(billing) ? findPaths(billing.fields, /limit|used|usage|remaining|credits|percent/i).map(f => `${f.path}:${f.type}`) : [],
      numericViolations: billing?.numericViolations ?? [],
      periods: billing?.periods ?? [],
    },
    {
      hypothesis: 'on-demand/prepaid fields via billing endpoints',
      source: 'grok2api source-code',
      observedRoute: 'billing-credits+billing',
      endpointClassification: `${credits?.classification ?? 'not-attempted'}/${billing?.classification ?? 'not-attempted'}`,
      observed: (ok(credits) && has(credits, /on.?demand|prepaid/i)) || (ok(billing) && has(billing, /on.?demand|prepaid/i)),
      observedPaths: [...(credits?.fields ?? []), ...(billing?.fields ?? [])].filter(f => /on.?demand|prepaid/i.test(f.path)).map(f => `${f.path}:${f.type}`),
    },
    {
      hypothesis: 'per-request cost (cost_in_usd_ticks) on CLI OAuth channel',
      source: 'xAI official API-key docs (channel transfer unproven)',
      observedRoute: 'responses-minimal',
      endpointClassification: byRoute.get('responses-minimal')?.classification ?? 'not-attempted',
      observed: ok(byRoute.get('responses-minimal')) && has(byRoute.get('responses-minimal'), /cost|usd/i),
      observedPaths: (byRoute.get('responses-minimal')?.fields ?? []).filter(f => /cost|usd/i.test(f.path)).map(f => `${f.path}:${f.type}`),
    },
    {
      hypothesis: 'usage token categories on /responses (input/output/reasoning/cached/total)',
      source: 'existing M07 ledger (available-now)',
      observedRoute: 'responses-minimal',
      endpointClassification: byRoute.get('responses-minimal')?.classification ?? 'not-attempted',
      observed: ok(byRoute.get('responses-minimal')) && has(byRoute.get('responses-minimal'), /usage/i),
      observedPaths: (byRoute.get('responses-minimal')?.fields ?? []).filter(f => /usage|tokens/i.test(f.path)).map(f => `${f.path}:${f.type}`),
    },
    {
      hypothesis: 'rate-limit request/token limit+remaining headers on normal responses',
      source: 'M07-E01 real observation (names only)',
      observedRoute: 'any',
      endpointClassification: 'see per-route classifications',
      observed: observations.some(item => item.rateLimitHeaders.some(header => /^x-ratelimit-/.test(header.name))),
      headers: observations.flatMap(item => item.rateLimitHeaders.map(header => ({ route: item.route, ...header }))),
    },
    {
      hypothesis: 'resetAt derivable from billing currentPeriod.end',
      source: 'research report derivation rule',
      observedRoute: 'billing-credits',
      endpointClassification: credits?.classification ?? 'not-attempted',
      observed: (credits?.periods ?? []).some(period => period.endParseable && period.orderingValid),
      periods: credits?.periods ?? [],
    },
    {
      hypothesis: '429 exhaustion discriminator (body signal)',
      source: 'research report discovery-required',
      observedRoute: 'any',
      endpointClassification: observations.some(item => item.status === 429) ? 'observed-429' : 'not-observed',
      observed: false,
      note: 'no 429 was triggered; discrimination between transient rate-limit and exhaustion stays ambiguous by design',
    },
  ].map(item => ({ ...item, field: undefined }));
}

function writeSanitized(report, budget, { targetDir = SANITIZED_DIR } = {}) {
  const paths = [];
  const write = (name, value) => {
    const filePath = path.join(targetDir, name);
    fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    fs.chmodSync(filePath, 0o600);
    paths.push(filePath);
    return filePath;
  };
  write('observations.json', report);
  write('request-budget.json', budget);
  write('field-matrix.draft.json', {
    taskId: TASK_ID,
    ...(report.observedAt ? { observedAt: report.observedAt } : {}),
    ...(report.reanalyzedAt ? { reanalyzedAt: report.reanalyzedAt } : {}),
    ...(report.lineage ? { lineage: report.lineage } : {}),
    environment: report.environment,
    ...(report.selection ? { selection: report.selection } : {}),
    routes: report.observations.map(item => ({
      route: item.route, method: item.method, pathAndQuery: item.pathAndQuery,
      status: item.status, classification: item.classification, contentType: item.contentType,
      observedAt: item.observedAt, bodySha256: item.bodySha256, bodyBytes: item.bodyBytes,
      jsonParseable: item.jsonParseable, presence: item.presence, periods: item.periods,
      numericViolations: item.numericViolations, rateLimitHeaders: item.rateLimitHeaders,
      fields: item.fields,
    })),
    hypotheses: report.hypotheses,
  });
  return paths;
}

function scanArtifacts(paths, rawAccountId) {
  const findings = [];
  const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const jwtPattern = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/;
  const secretPaths = [/master-v\d+\.key/, /auth\.json/, /runtime-secrets\.json/];
  for (const filePath of paths) {
    const content = fs.readFileSync(filePath, 'utf8');
    const classes = findSecretClasses(content);
    if (classes.length) findings.push({ file: path.basename(filePath), kind: 'secret-class', classes });
    if (emailPattern.test(content)) findings.push({ file: path.basename(filePath), kind: 'email' });
    if (jwtPattern.test(content)) findings.push({ file: path.basename(filePath), kind: 'jwt' });
    if (content.includes(rawAccountId)) findings.push({ file: path.basename(filePath), kind: 'raw-account-id' });
    for (const pattern of secretPaths) {
      if (pattern.test(content)) findings.push({ file: path.basename(filePath), kind: 'filesystem-secret-path', pattern: String(pattern) });
    }
  }
  return {
    taskId: TASK_ID,
    scannedAt: nowIso(),
    scanner: 'src/evidence/redaction.mjs findSecretClasses + email/jwt/raw-account-id/secret-path patterns',
    files: paths.map(filePath => path.basename(filePath)),
    findings,
    ok: findings.length === 0,
  };
}

// ── Entry ─────────────────────────────────────────────────────────────────────
if (process.argv.includes('--verify-classification')) {
  if (process.argv.includes('--live') || process.env.M07_E02_LIVE_ACK) fail('--verify-classification is offline-only and cannot be combined with live gates');
  runClassificationVerification();
  process.exit(process.exitCode ?? 0);
}
if (process.argv.includes('--reanalyze-local')) {
  if (process.argv.includes('--live') || process.env.M07_E02_LIVE_ACK) fail('--reanalyze-local is offline-only and cannot be combined with live gates');
  const lineageFlagIndex = process.argv.indexOf('--lineage');
  const lineage = lineageFlagIndex >= 0 ? process.argv[lineageFlagIndex + 1] : null;
  if (lineageFlagIndex >= 0 && !lineage) fail('--lineage requires a value');
  await runReanalyzeLocal({ lineage });
  process.exit(process.exitCode ?? 0);
}
const liveFlag = process.argv.includes('--live');
if (!liveFlag) {
  if (process.env.M07_E02_LIVE_ACK) fail('env acknowledgement present without --live; refusing (both gates are required together)');
  printPlan();
  process.exit(0);
}
if (process.env.M07_E02_LIVE_ACK !== LIVE_ACK_VALUE) {
  fail(`live mode refused: set M07_E02_LIVE_ACK=${LIVE_ACK_VALUE} together with --live`);
}
await runLive();
