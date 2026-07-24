#!/usr/bin/env node
// M07-E03: one-shot, clean Grok CLI OAuth billing-source capture.
// Default mode is offline dry-run. Never point the evidence override at M07-E02.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { OAuthLifecycleService } from '../src/accounts/oauth-lifecycle.mjs';
import { findSecretClasses } from '../src/evidence/redaction.mjs';
import { CredentialVault } from '../src/security/credential-vault.mjs';
import { FileMasterKeyProvider } from '../src/security/key-provider.mjs';
import { Phase2Store } from '../src/storage/store.mjs';

const TASK_ID = 'M07-E03';
const LIVE_ACK_VALUE = 'I-AUTHORIZE-CLEAN-READONLY-PROBE-2026-07-21';
const DEFAULT_EVIDENCE_DIR = path.resolve('.local/evidence/M07-E03');
const EVIDENCE_DIR = path.resolve(process.env.M07_E03_EVIDENCE_DIR || DEFAULT_EVIDENCE_DIR);
const DATA_DIR = path.resolve(process.env.GROK_POOL_DATA_DIR || '.local/grok-pool');
const UPSTREAM_BASE_URL = (process.env.GROK_POOL_UPSTREAM || 'https://cli-chat-proxy.grok.com/v1').replace(/\/$/, '');
const OIDC_TOKEN_ENDPOINT = process.env.GROK_POOL_TOKEN_ENDPOINT || 'https://auth.x.ai/oauth2/token';
const OAUTH_CLIENT_ID = 'b1a00492-073a-47ea-816f-4c329264a828';
const OIDC_AUTHORIZATION_ENDPOINT = 'https://auth.x.ai/oauth2/authorize';
const OAUTH_REDIRECT_URI = 'http://127.0.0.1:8788/callback';
const CLI_CLIENT_VERSION = '0.2.106';
const TOKEN_AUTH_MARKER = 'xai-grok-cli';
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 256 * 1024;
const RATE_LIMIT_HEADER_ALLOWLIST = /^x-ratelimit-|^retry-after$|^x-request-id$|^x-zero-data-retention$/;

const PLAN = Object.freeze([
  Object.freeze({ key: 'billing-credits', method: 'GET', pathAndQuery: '/billing?format=credits' }),
  Object.freeze({ key: 'billing', method: 'GET', pathAndQuery: '/billing' }),
  Object.freeze({ key: 'user-subscription', method: 'GET', pathAndQuery: '/user?include=subscription' }),
  Object.freeze({
    key: 'responses-minimal',
    method: 'POST',
    pathAndQuery: '/responses',
    conditional: true,
    body: Object.freeze({
      model: 'grok-4.5',
      input: 'Reply with the single word OK.',
      stream: false,
      store: false,
      max_output_tokens: 16,
    }),
  }),
]);
const PLAN_BY_KEY = new Map(PLAN.map(item => [item.key, item]));

function fail(message) {
  console.error(`m07-e03: ${message}`);
  process.exit(2);
}

function assertE03Path(target) {
  const normalized = path.resolve(target);
  const segments = normalized.split(path.sep);
  if (segments.includes('M07-E02')) fail('refusing any M07-E02 evidence path');
  return normalized;
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function writePrivateJson(filePath, value, flag = 'w') {
  const descriptor = fs.openSync(filePath, flag, 0o600);
  try {
    fs.writeFileSync(descriptor, `${JSON.stringify(value, null, 2)}\n`);
  } finally {
    fs.closeSync(descriptor);
  }
  fs.chmodSync(filePath, 0o600);
}

function normalizeHeaders(headers) {
  return Object.fromEntries(Object.entries(headers ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)]));
}

function valueShape(value) {
  const text = String(value ?? '');
  if (/^-?\d+$/.test(text)) return 'integer';
  if (Number.isFinite(Date.parse(text))) return 'timestamp';
  if (text === 'true' || text === 'false') return 'boolean-string';
  return 'opaque-string';
}

function walkFields(value, parts, fields) {
  const fieldPath = parts.length === 0 ? '$' : parts.join('.').replaceAll('.[]', '[]');
  if (value === null) {
    fields.push({ path: fieldPath, type: 'null' });
    return;
  }
  if (Array.isArray(value)) {
    fields.push({ path: fieldPath, type: 'array', length: value.length });
    for (const child of value.slice(0, 50)) walkFields(child, [...parts, '[]'], fields);
    return;
  }
  if (typeof value === 'object') {
    fields.push({ path: fieldPath, type: 'object', keys: Object.keys(value).sort() });
    for (const [key, child] of Object.entries(value)) walkFields(child, [...parts, key], fields);
    return;
  }
  if (typeof value === 'number') {
    fields.push({
      path: fieldPath,
      type: 'number',
      finite: Number.isFinite(value),
      negative: value < 0,
      integer: Number.isInteger(value),
      percentRangeValid: !/percent/i.test(fieldPath) || (value >= 0 && value <= 100),
    });
    return;
  }
  if (typeof value === 'boolean') {
    fields.push({ path: fieldPath, type: 'boolean' });
    return;
  }
  fields.push({
    path: fieldPath,
    type: 'string',
    shape: /@/.test(value) ? 'email-like-redacted'
      : /^https?:\/\//.test(value) ? 'url'
        : Number.isFinite(Date.parse(value)) && /^\d{4}-\d{2}-\d{2}T/.test(value) ? 'timestamp'
          : 'redacted-string',
  });
}

function analyzeBody(bodyText) {
  const bodyBytes = Buffer.byteLength(bodyText);
  const bodySha256 = sha256(bodyText);
  let parsed;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return { bodyBytes, bodySha256, jsonParseable: false, fields: [] };
  }
  const fields = [];
  walkFields(parsed, [], fields);
  return { bodyBytes, bodySha256, jsonParseable: true, fields };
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

function sanitizeCapture(planned, capture) {
  const bodyText = String(capture.body ?? '');
  const analysis = capture.outcome === 'http'
    ? analyzeBody(bodyText)
    : { bodyBytes: 0, bodySha256: null, jsonParseable: false, fields: [] };
  const headers = normalizeHeaders(capture.headers);
  return {
    taskId: TASK_ID,
    runId: capture.runId,
    route: planned.key,
    method: planned.method,
    pathAndQuery: planned.pathAndQuery,
    observedAt: capture.observedAt,
    outcome: capture.outcome,
    status: capture.status,
    classification: capture.outcome === 'http' ? statusClassification(capture.status) : capture.outcome,
    contentType: headers['content-type'] ?? null,
    bodySha256: analysis.bodySha256,
    bodyBytes: analysis.bodyBytes,
    jsonParseable: analysis.jsonParseable,
    fields: analysis.fields,
    rateLimitHeaders: Object.entries(headers)
      .filter(([name]) => RATE_LIMIT_HEADER_ALLOWLIST.test(name))
      .map(([name, value]) => ({ name, shape: valueShape(value) })),
  };
}

function scanSanitized(value) {
  const text = JSON.stringify(value);
  const findings = [];
  const classes = findSecretClasses(text);
  if (classes.length > 0) findings.push({ kind: 'secret-class', classes });
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text)) findings.push({ kind: 'email-value' });
  if (/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/.test(text)) findings.push({ kind: 'jwt' });
  const forbiddenKeys = new Set(['body', 'bodyBase64', 'headers', 'authorization', 'accountId', 'accountPseudonym', 'credentialPath']);
  const visit = current => {
    if (Array.isArray(current)) return current.forEach(visit);
    if (!current || typeof current !== 'object') return;
    for (const [key, child] of Object.entries(current)) {
      if (forbiddenKeys.has(key)) findings.push({ kind: 'forbidden-key', key });
      visit(child);
    }
  };
  visit(value);
  return { ok: findings.length === 0, findings };
}

function printPlan() {
  console.log(JSON.stringify({
    taskId: TASK_ID,
    mode: 'dry-run',
    upstreamRequestsSent: 0,
    credentialAccesses: 0,
    providerHost: new URL(UPSTREAM_BASE_URL).host,
    evidenceDirectory: path.relative(process.cwd(), EVIDENCE_DIR),
    requestPlan: PLAN.map(item => ({
      key: item.key,
      method: item.method,
      pathAndQuery: item.pathAndQuery,
      maxAttempts: 1,
      conditional: Boolean(item.conditional),
      bodyBoundary: item.body ? { store: item.body.store, max_output_tokens: item.body.max_output_tokens } : null,
    })),
    credentialPreflight: { maxRefreshes: 1, mustCompleteBeforeRoutes: true },
    liveGates: { flag: '--live', acknowledgement: `M07_E03_LIVE_ACK=${LIVE_ACK_VALUE}` },
  }, null, 2));
}

function runClassificationVerification() {
  const cases = [
    { name: 'ok', result: { outcome: 'http', status: 200, headers: {}, body: '{}' }, classification: 'ok', parseable: true },
    { name: 'empty', result: { outcome: 'http', status: 204, headers: {}, body: '' }, classification: 'empty-no-content', parseable: false },
    { name: 'authorization', result: { outcome: 'http', status: 401, headers: {}, body: '{}' }, classification: 'authorization', parseable: true },
    { name: 'forbidden', result: { outcome: 'http', status: 403, headers: {}, body: '{}' }, classification: 'ownership-or-authorization', parseable: true },
    { name: 'not-found', result: { outcome: 'http', status: 404, headers: {}, body: '{}' }, classification: 'route-not-found', parseable: true },
    { name: 'rate-limit', result: { outcome: 'http', status: 429, headers: {}, body: '{}' }, classification: 'rate-limit-or-exhaustion', parseable: true },
    { name: 'server', result: { outcome: 'http', status: 503, headers: {}, body: '{}' }, classification: 'upstream-server', parseable: true },
    { name: 'malformed', result: { outcome: 'http', status: 200, headers: {}, body: '{' }, classification: 'ok', parseable: false },
    { name: 'timeout', result: { outcome: 'timeout', status: null, headers: {}, body: '' }, classification: 'timeout', parseable: false },
    { name: 'network', result: { outcome: 'network-error', status: null, headers: {}, body: '' }, classification: 'network-error', parseable: false },
  ];
  const results = cases.map(item => {
    const observation = sanitizeCapture(PLAN[0], {
      taskId: TASK_ID,
      runId: 'offline-classification',
      observedAt: '2026-07-21T00:00:00.000Z',
      ...item.result,
    });
    return {
      name: item.name,
      classification: observation.classification,
      jsonParseable: observation.jsonParseable,
      pass: observation.classification === item.classification && observation.jsonParseable === item.parseable,
    };
  });
  console.log(JSON.stringify({
    taskId: TASK_ID,
    mode: 'classification-verification',
    networkAccess: false,
    credentialAccess: false,
    cases: results,
    pass: results.every(item => item.pass),
  }, null, 2));
  if (results.some(item => !item.pass)) process.exitCode = 1;
}

function claimLiveDirectory() {
  const evidenceDir = assertE03Path(EVIDENCE_DIR);
  if (fs.existsSync(evidenceDir)) {
    if (!fs.statSync(evidenceDir).isDirectory()) fail('evidence path exists and is not a directory');
    if (fs.readdirSync(evidenceDir).length > 0) fail('live refused: E03 evidence directory is not empty or was already claimed');
  } else {
    fs.mkdirSync(evidenceDir, { recursive: true, mode: 0o700 });
  }
  fs.chmodSync(evidenceDir, 0o700);
  const runId = crypto.randomUUID();
  const lockPath = path.join(evidenceDir, '.run.lock');
  try {
    writePrivateJson(lockPath, { taskId: TASK_ID, runId, claimedAt: new Date().toISOString() }, 'wx');
  } catch (error) {
    if (error?.code === 'EEXIST') fail('live refused: E03 run lock already exists');
    throw error;
  }
  const rawDir = path.join(evidenceDir, 'raw');
  const sanitizedDir = path.join(evidenceDir, 'sanitized');
  fs.mkdirSync(rawDir, { mode: 0o700 });
  fs.mkdirSync(sanitizedDir, { recursive: true, mode: 0o700 });
  return { evidenceDir, rawDir, sanitizedDir, runId };
}

async function runLive() {
  const claimed = claimLiveDirectory();
  const startedAt = new Date().toISOString();
  const runRecord = {
    taskId: TASK_ID,
    runId: claimed.runId,
    startedAt,
    providerHost: new URL(UPSTREAM_BASE_URL).host,
    plan: PLAN.map(item => ({ key: item.key, method: item.method, pathAndQuery: item.pathAndQuery, conditional: Boolean(item.conditional), maxAttempts: 1 })),
  };
  writePrivateJson(path.join(claimed.evidenceDir, 'run.json'), runRecord, 'wx');

  const budget = {
    taskId: TASK_ID,
    runId: claimed.runId,
    credentialPreflightRefreshes: 0,
    providerRoutesStartedAt: null,
    attempts: Object.fromEntries(PLAN.map(item => [item.key, 0])),
    responsesConditionSatisfied: false,
    responsesRequestIssued: false,
  };
  const store = await Phase2Store.open({ dataDir: DATA_DIR });
  let vault;
  try {
    const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(DATA_DIR, 'keys') });
    vault = await CredentialVault.open({ store, keyProvider });
    const provider = {
      exchangeCode: async () => { throw new Error('exchange-not-used-by-m07-e03'); },
      async refresh({ refreshToken, clientId }) {
        const form = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId });
        const response = await fetch(OIDC_TOKEN_ENDPOINT, {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
          body: form,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || typeof body.access_token !== 'string') throw new Error(`credential preflight refresh failed (${response.status})`);
        const expiresIn = Number(body.expires_in) > 0 ? Number(body.expires_in) : 900;
        return {
          accessToken: body.access_token,
          refreshToken: typeof body.refresh_token === 'string' && body.refresh_token ? body.refresh_token : refreshToken,
          expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
          tokenType: String(body.token_type ?? 'bearer').toLowerCase() === 'session' ? 'session' : 'bearer',
        };
      },
    };
    const oauthService = new OAuthLifecycleService({
      store,
      vault,
      keyProvider,
      provider,
      identityVerifier: async () => { throw new Error('identity-verification-not-used-by-m07-e03'); },
      clientId: OAUTH_CLIENT_ID,
      authorizationEndpoint: OIDC_AUTHORIZATION_ENDPOINT,
      redirectUri: OAUTH_REDIRECT_URI,
    });
    const candidates = store.listAccounts({ limit: 1000 })
      .filter(account => account.administrative_state === 'enabled'
        && account.authorization_state === 'authorized'
        && account.health_state === 'healthy'
        && vault.metadata(account.id) !== null)
      .sort((left, right) => left.id.localeCompare(right.id));
    if (candidates.length === 0) throw new Error('no active CLI OAuth account available');
    const account = candidates[0];

    try {
      await vault.withAccessToken(account.id, () => undefined);
    } catch (error) {
      if (error?.code !== 'access-token-expired') throw error;
      budget.credentialPreflightRefreshes = 1;
      await oauthService.refresh(account.id);
      await vault.withAccessToken(account.id, () => undefined);
    }
    if (budget.credentialPreflightRefreshes > 1) throw new Error('credential preflight refresh budget exceeded');
    budget.providerRoutesStartedAt = new Date().toISOString();

    const observations = [];
    let rateLimitSeen = false;
    for (const planned of PLAN) {
      if (planned.conditional && rateLimitSeen) continue;
      if (planned.conditional) {
        budget.responsesConditionSatisfied = true;
        budget.responsesRequestIssued = true;
      }
      budget.attempts[planned.key] += 1;
      if (budget.attempts[planned.key] > 1) throw new Error(`route attempt budget exceeded: ${planned.key}`);
      const result = await vault.withAccessToken(account.id, async accessToken => {
        const headers = {
          accept: 'application/json',
          authorization: `Bearer ${accessToken}`,
          'user-agent': `grok-cli/${CLI_CLIENT_VERSION}`,
          'x-grok-client-version': CLI_CLIENT_VERSION,
          'x-xai-token-auth': TOKEN_AUTH_MARKER,
        };
        let body;
        if (planned.body) {
          headers['content-type'] = 'application/json';
          body = JSON.stringify(planned.body);
        }
        try {
          const response = await fetch(`${UPSTREAM_BASE_URL}${planned.pathAndQuery}`, {
            method: planned.method,
            headers,
            body,
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          });
          const responseHeaders = {};
          for (const [name, value] of response.headers.entries()) {
            if (name.toLowerCase() !== 'set-cookie') responseHeaders[name.toLowerCase()] = value;
          }
          let bodyText = await response.text();
          if (Buffer.byteLength(bodyText) > MAX_BODY_BYTES) bodyText = bodyText.slice(0, MAX_BODY_BYTES);
          return { outcome: 'http', status: response.status, headers: responseHeaders, body: bodyText };
        } catch (error) {
          return {
            outcome: error?.name === 'TimeoutError' || /timeout/i.test(error?.message ?? '') ? 'timeout' : 'network-error',
            status: null,
            headers: {},
            body: '',
          };
        }
      });
      const capture = {
        taskId: TASK_ID,
        runId: claimed.runId,
        route: planned.key,
        method: planned.method,
        pathAndQuery: planned.pathAndQuery,
        observedAt: new Date().toISOString(),
        ...result,
      };
      writePrivateJson(path.join(claimed.rawDir, `${planned.key}.json`), capture, 'wx');
      const observation = sanitizeCapture(planned, capture);
      observations.push(observation);
      if (observation.rateLimitHeaders.some(header => header.name.startsWith('x-ratelimit-'))) rateLimitSeen = true;
      if (result.outcome !== 'http' || ![200, 204].includes(result.status) || (result.status === 200 && !observation.jsonParseable)) {
        writePrivateJson(path.join(claimed.evidenceDir, 'request-budget.json'), budget, 'wx');
        throw new Error(`provider anomaly on ${planned.key}; one-shot run stopped`);
      }
    }

    writePrivateJson(path.join(claimed.evidenceDir, 'request-budget.json'), budget, 'wx');
    const sanitized = {
      taskId: TASK_ID,
      runId: claimed.runId,
      producedAt: new Date().toISOString(),
      providerHost: runRecord.providerHost,
      accountClass: 'grok-cli-oauth-subscription',
      eligibleAccountCount: candidates.length,
      observations,
    };
    const redaction = scanSanitized(sanitized);
    if (!redaction.ok) throw new Error('sanitized evidence redaction failed');
    writePrivateJson(path.join(claimed.sanitizedDir, 'observations.json'), sanitized, 'wx');
    writePrivateJson(path.join(claimed.sanitizedDir, 'redaction-report.json'), { taskId: TASK_ID, runId: claimed.runId, ...redaction }, 'wx');
    const completed = {
      taskId: TASK_ID,
      runId: claimed.runId,
      completedAt: new Date().toISOString(),
      credentialPreflightRefreshes: budget.credentialPreflightRefreshes,
      attempts: budget.attempts,
      responsesConditionSatisfied: budget.responsesConditionSatisfied,
      responsesRequestIssued: budget.responsesRequestIssued,
      routes: observations.map(item => ({
        route: item.route,
        status: item.status,
        observedAt: item.observedAt,
        bodySha256: item.bodySha256,
        bodyBytes: item.bodyBytes,
      })),
    };
    writePrivateJson(path.join(claimed.evidenceDir, 'completed.json'), completed, 'wx');
    console.log(JSON.stringify({
      taskId: TASK_ID,
      mode: 'live',
      runId: claimed.runId,
      completed: true,
      credentialPreflightRefreshes: budget.credentialPreflightRefreshes,
      routeCount: observations.length,
      responsesRequestIssued: budget.responsesRequestIssued,
      redactionOk: true,
    }, null, 2));
  } finally {
    vault?.close?.();
    await store.close();
  }
}

function runOfflineReanalysis() {
  const evidenceDir = assertE03Path(EVIDENCE_DIR);
  const readJson = name => JSON.parse(fs.readFileSync(path.join(evidenceDir, name), 'utf8'));
  if (!fs.existsSync(path.join(evidenceDir, 'completed.json'))) fail('completed marker missing');
  const run = readJson('run.json');
  const budget = readJson('request-budget.json');
  const completed = readJson('completed.json');
  if (run.taskId !== TASK_ID || budget.taskId !== TASK_ID || completed.taskId !== TASK_ID) fail('task identity mismatch');
  if (!run.runId || run.runId !== budget.runId || run.runId !== completed.runId) fail('single-lineage runId mismatch');
  if (!Number.isInteger(budget.credentialPreflightRefreshes) || budget.credentialPreflightRefreshes < 0 || budget.credentialPreflightRefreshes > 1) {
    fail('credential preflight refresh budget mismatch');
  }
  const rawDir = path.join(evidenceDir, 'raw');
  const rawNames = fs.readdirSync(rawDir).filter(name => name.endsWith('.json')).sort();
  const expectedNames = completed.routes.map(item => `${item.route}.json`).sort();
  if (JSON.stringify(rawNames) !== JSON.stringify(expectedNames)) fail('raw capture set does not match completed lineage');
  const observations = [];
  const correlations = [];
  for (const expected of completed.routes) {
    const planned = PLAN_BY_KEY.get(expected.route);
    if (!planned) fail(`unplanned route in completion marker: ${expected.route}`);
    const capture = JSON.parse(fs.readFileSync(path.join(rawDir, `${expected.route}.json`), 'utf8'));
    if (capture.taskId !== TASK_ID || capture.runId !== run.runId || capture.route !== expected.route) fail(`lineage mismatch for ${expected.route}`);
    const observation = sanitizeCapture(planned, capture);
    const correlation = {
      route: expected.route,
      runIdMatches: observation.runId === run.runId,
      statusMatches: observation.status === expected.status,
      hashMatches: observation.bodySha256 === expected.bodySha256,
      bytesMatches: observation.bodyBytes === expected.bodyBytes,
      observedAtMatches: observation.observedAt === expected.observedAt,
    };
    correlation.pass = correlation.runIdMatches
      && correlation.statusMatches
      && correlation.hashMatches
      && correlation.bytesMatches
      && correlation.observedAtMatches;
    correlations.push(correlation);
    observations.push(observation);
  }
  const requiredGets = PLAN.filter(item => !item.conditional).map(item => item.key);
  const routes = new Set(observations.map(item => item.route));
  const attemptsPass = observations.every(item => budget.attempts?.[item.route] === 1)
    && Object.values(budget.attempts ?? {}).every(value => value === 0 || value === 1);
  const conditionalPass = budget.responsesRequestIssued
    ? budget.responsesConditionSatisfied === true && routes.has('responses-minimal')
    : !routes.has('responses-minimal');
  const report = {
    taskId: TASK_ID,
    mode: 'offline-reanalysis',
    networkAccess: false,
    credentialAccess: false,
    runId: run.runId,
    correlations,
    budget: {
      requiredGetsPresent: requiredGets.every(key => routes.has(key)),
      attemptsPass,
      credentialPreflightRefreshes: budget.credentialPreflightRefreshes,
      conditionalPass,
    },
    observations,
  };
  const redaction = scanSanitized(report);
  report.redaction = redaction;
  report.pass = correlations.length === observations.length
    && correlations.every(item => item.pass)
    && report.budget.requiredGetsPresent
    && attemptsPass
    && conditionalPass
    && redaction.ok;
  const sanitizedDir = path.join(evidenceDir, 'sanitized-reanalysis');
  fs.mkdirSync(sanitizedDir, { recursive: true, mode: 0o700 });
  writePrivateJson(path.join(sanitizedDir, 'verification-report.json'), report);
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exitCode = 1;
}

const verifyClassification = process.argv.includes('--verify-classification');
const reanalyze = process.argv.includes('--reanalyze');
const live = process.argv.includes('--live');
const ackPresent = Object.hasOwn(process.env, 'M07_E03_LIVE_ACK');

if ([verifyClassification, reanalyze, live].filter(Boolean).length > 1) fail('choose exactly one execution mode');
if (verifyClassification || reanalyze) {
  if (ackPresent) fail('offline mode cannot be combined with a live acknowledgement');
  if (verifyClassification) runClassificationVerification();
  else runOfflineReanalysis();
} else if (!live) {
  if (ackPresent) fail('env acknowledgement present without --live; both gates are required');
  printPlan();
} else {
  if (process.env.M07_E03_LIVE_ACK !== LIVE_ACK_VALUE) {
    fail(`live mode refused: set M07_E03_LIVE_ACK=${LIVE_ACK_VALUE} together with --live`);
  }
  await runLive();
}
