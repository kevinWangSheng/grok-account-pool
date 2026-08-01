import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import { assertNoSecrets, findSecretClasses } from './redaction.mjs';
import { seededAccounts } from './phase2-harness.mjs';

const REQUIRED_OPERATIONS = Object.freeze([
  'getCompatibility', 'getProtection', 'getOpenApi', 'getEndpointRegistry', 'getTransportHealth',
  'getHealth', 'getDashboard', 'getCliConnection', 'listAccounts', 'getAccount', 'updateAccount',
  'getPool', 'removeAccount', 'startAuthorization', 'getAuthorizationStatus', 'launchAuthorization',
  'completeAuthorization', 'cancelAuthorization', 'reauthorizeAccount', 'refreshAccountAuthorization',
  'listRequests', 'getRequest', 'getRequestTimeline', 'exportRequests', 'listSessions', 'getSession',
  'listMigrations', 'getMigration', 'recoverMigration', 'getUsage', 'getUsageAnalytics', 'getQuotaHistory', 'getHistoricalReport',
  'listAuditEvents', 'getSettings', 'updateSettings', 'listBackups', 'createBackup', 'preflightRestore',
  'confirmRestore', 'getBackupStatus', 'getRestoreStatus', 'getReadiness', 'getDiagnostics',
  'downloadDiagnostics', 'exportAuditEvents', 'subscribeEvents',
  'listOperatorAccounts', 'getOperatorAccount', 'getOperatorAuthorization',
]);

const REQUIRED_UI_STATES = Object.freeze([
  'loading', 'empty', 'partial', 'stale', 'unknown', 'conditional', 'disconnected', 'retrying',
  'forbidden', 'conflict', 'validation', 'dependency-failure', 'terminal', 'destructive-confirmation',
]);

const REQUIRED_SECURITY_CHANNELS = Object.freeze([
  'api', 'browser-storage', 'dom', 'url-history', 'console', 'network-metadata', 'screenshot', 'export',
  'diagnostic', 'log', 'error', 'evidence',
]);

const REQUIRED_SURFACES = Object.freeze([
  'global-shell', 'dashboard', 'accounts', 'oauth', 'requests', 'sessions', 'migrations', 'usage',
  'settings', 'backup-restore', 'compatibility-diagnostics', 'health-readiness', 'audit', 'live-state',
]);

const CLEANUP_RESOURCE_KINDS = Object.freeze([
  'processes', 'sockets', 'browserContexts', 'browserProfiles', 'stores', 'keys', 'accounts', 'sessions',
  'downloads', 'backups', 'screenshots', 'temporaryPaths',
]);

const PRIVACY_CANARIES = Object.freeze([
  ['credential', /fixture[_-]credential[_-]canary/i],
  ['oauth-state', /oauth[_-]state\s*[=:]\s*["']?[a-z0-9._~-]{8,}/i],
  ['access-token', /access[_-]token\s*[=:]\s*["']?[a-z0-9._~+\/-]{8,}/i],
  ['prompt-content', /fixture[_-]prompt[_-]canary/i],
  ['response-content', /fixture[_-]response[_-]canary/i],
  ['tool-arguments', /fixture[_-]tool[_-]arguments[_-]canary/i],
  ['tool-results', /fixture[_-]tool[_-]results[_-]canary/i],
  ['raw-account-identifier', /raw[_-]account[_-]id\s*[=:]/i],
  ['secret-setting', /secret[_-]setting\s*[=:]/i],
  ['filesystem-path', /(?:\/Users\/[^\s"']+|[A-Z]:\\Users\\[^\s"']+)/i],
]);

const COVERAGE_DESCRIPTORS = Object.freeze({
  getCompatibility: { requirements: ['M10-R01', 'M10-R02', 'M11-R01', 'M11-R03', 'M11-R12', 'M11-R14'], surface: 'global-shell', page: 'Compatibility', workflow: 'inspect API and product compatibility', states: ['loading', 'conditional', 'dependency-failure', 'terminal'] },
  getProtection: { requirements: ['M10-R03', 'M11-R01', 'M11-R03'], surface: 'global-shell', page: 'Application shell', workflow: 'bootstrap request protection without exposing protection material', states: ['loading', 'forbidden', 'retrying', 'terminal'] },
  getOpenApi: { requirements: ['M10-R01', 'M10-R02', 'M11-R01'], surface: 'global-shell', page: 'Application shell', workflow: 'load and validate the canonical management schema', states: ['loading', 'conditional', 'dependency-failure', 'terminal'] },
  getEndpointRegistry: { requirements: ['M10-R01', 'M10-R02', 'M11-R01', 'M11-R14'], surface: 'global-shell', page: 'Application shell', workflow: 'validate endpoint, backend-owner, and M11-consumer compatibility', states: ['loading', 'partial', 'conditional', 'terminal'] },
  getTransportHealth: { requirements: ['M10-R01', 'M10-R03', 'M10-R12', 'M11-R01', 'M11-R02'], surface: 'global-shell', page: 'Application shell', workflow: 'inspect management transport health independently from model routing', states: ['loading', 'stale', 'dependency-failure', 'terminal'] },
  getHealth: { requirements: ['M10-R12', 'M11-R02', 'M11-R12'], surface: 'health-readiness', page: 'Health/readiness', workflow: 'inspect readiness and dependency health', states: ['loading', 'partial', 'stale', 'dependency-failure', 'terminal'] },
  getDashboard: { requirements: ['M10-R05', 'M11-R04'], surface: 'dashboard', page: 'Dashboard', workflow: 'inspect reconciled pool summary', states: ['loading', 'empty', 'partial', 'stale', 'unknown'] },
  getCliConnection: { requirements: ['M10-R01', 'M11-R01'], surface: 'global-shell', page: 'Connect the CLI', workflow: 'read the model gateway origin and recommended grok CLI proxy env line', states: ['loading', 'stale', 'unknown', 'terminal'] },
  getPool: { requirements: ['M10-R05', 'M10-R06', 'M11-R04', 'M11-R05'], surface: 'dashboard', page: 'Pool', workflow: 'inspect owner-derived eligibility and capacity reasons', states: ['loading', 'empty', 'partial', 'stale', 'unknown'] },
  listAccounts: { requirements: ['M10-R04', 'M10-R06', 'M11-R05'], surface: 'accounts', page: 'Accounts', workflow: 'filter and page arbitrary account collections', states: ['loading', 'empty', 'partial', 'stale', 'unknown'] },
  getAccount: { requirements: ['M10-R06', 'M11-R05'], surface: 'accounts', page: 'Account detail', workflow: 'inspect account capability, quota, binding, and selection reasons', states: ['loading', 'partial', 'stale', 'unknown', 'terminal'] },
  listOperatorAccounts: { requirements: ['M10-R04', 'M10-R06', 'M11-R05'], surface: 'accounts', page: 'Accounts', workflow: 'inspect typed administrative authorization scheduler capacity load plan and attention state at arbitrary counts', states: ['loading', 'empty', 'partial', 'stale', 'unknown'] },
  getOperatorAccount: { requirements: ['M10-R06', 'M10-R09', 'M11-R05'], surface: 'accounts', page: 'Account detail', workflow: 'explain identity authorization capacity scheduling bindings recent failures and related resources without joining endpoints', states: ['loading', 'partial', 'stale', 'unknown', 'terminal'] },
  getOperatorAuthorization: { requirements: ['M10-R06', 'M11-R06'], surface: 'oauth', page: 'OAuth authorization', workflow: 'inspect authorization method lifecycle countdown capabilities actions and final account without secret material', states: ['loading', 'stale', 'conditional', 'terminal'] },
  updateAccount: { requirements: ['M10-R06', 'M11-R05'], surface: 'accounts', page: 'Account detail', workflow: 'change account controls with committed-state reconciliation', states: ['validation', 'forbidden', 'conflict', 'retrying', 'terminal'] },
  removeAccount: { requirements: ['M10-R06', 'M11-R05'], surface: 'accounts', page: 'Account detail', workflow: 'remove account with scoped confirmation', states: ['destructive-confirmation', 'forbidden', 'conflict', 'terminal'] },
  startAuthorization: { requirements: ['M10-R06', 'M11-R06'], surface: 'oauth', page: 'OAuth authorization', workflow: 'start and recover authorization', states: ['loading', 'retrying', 'validation', 'conflict', 'terminal'] },
  getAuthorizationStatus: { requirements: ['M10-R06', 'M11-R06'], surface: 'oauth', page: 'OAuth authorization', workflow: 'inspect pending denied expired cancelled or completed authorization', states: ['loading', 'stale', 'conditional', 'terminal'] },
  launchAuthorization: { requirements: ['M10-R03', 'M10-R06', 'M11-R06'], surface: 'oauth', page: 'OAuth authorization', workflow: 'consume a transient external authorization redirect', states: ['loading', 'forbidden', 'conflict', 'terminal'] },
  completeAuthorization: { requirements: ['M10-R03', 'M10-R06', 'M11-R06'], surface: 'oauth', page: 'OAuth callback', workflow: 'complete callback without retaining state or code', states: ['loading', 'validation', 'conflict', 'terminal'] },
  cancelAuthorization: { requirements: ['M10-R06', 'M11-R06'], surface: 'oauth', page: 'OAuth authorization', workflow: 'cancel a pending authorization', states: ['forbidden', 'conflict', 'retrying', 'terminal'] },
  reauthorizeAccount: { requirements: ['M10-R06', 'M11-R05', 'M11-R06'], surface: 'oauth', page: 'Account detail', workflow: 'start account reauthorization', states: ['loading', 'conflict', 'retrying', 'terminal'] },
  refreshAccountAuthorization: { requirements: ['M10-R06', 'M11-R05', 'M11-R06'], surface: 'oauth', page: 'Account detail', workflow: 'refresh authorization and reconcile committed account state', states: ['loading', 'conflict', 'dependency-failure', 'terminal'] },
  listRequests: { requirements: ['M10-R04', 'M10-R07', 'M11-R07'], surface: 'requests', page: 'Requests', workflow: 'search, page, export, and inspect causal request timelines', states: ['loading', 'empty', 'partial', 'stale', 'unknown'] },
  getRequest: { requirements: ['M10-R07', 'M11-R07'], surface: 'requests', page: 'Request detail', workflow: 'inspect a content-free correlated request record', states: ['loading', 'partial', 'unknown', 'terminal'] },
  getRequestTimeline: { requirements: ['M10-R07', 'M11-R07'], surface: 'requests', page: 'Request timeline', workflow: 'inspect causal attempts events migration and usage', states: ['loading', 'partial', 'unknown', 'terminal'] },
  exportRequests: { requirements: ['M10-R07', 'M11-R07', 'M11-R14'], surface: 'requests', page: 'Requests', workflow: 'download a bounded redacted request export', states: ['loading', 'forbidden', 'dependency-failure', 'terminal'] },
  listSessions: { requirements: ['M10-R04', 'M10-R08', 'M11-R08'], surface: 'sessions', page: 'Sessions', workflow: 'inspect bindings, lineage, turns, and restart recovery', states: ['loading', 'empty', 'partial', 'stale', 'unknown'] },
  getSession: { requirements: ['M10-R08', 'M11-R08'], surface: 'sessions', page: 'Session detail', workflow: 'inspect lineage binding turn recovery usage and migrations', states: ['loading', 'partial', 'unknown', 'terminal'] },
  listMigrations: { requirements: ['M10-R04', 'M10-R08', 'M11-R08'], surface: 'migrations', page: 'Migrations/recovery', workflow: 'inspect migration and manual recovery history', states: ['loading', 'empty', 'partial', 'conflict', 'terminal'] },
  getMigration: { requirements: ['M10-R08', 'M11-R08'], surface: 'migrations', page: 'Migration detail', workflow: 'inspect migration source target quality and history', states: ['loading', 'partial', 'unknown', 'terminal'] },
  recoverMigration: { requirements: ['M10-R03', 'M10-R08', 'M11-R08'], surface: 'migrations', page: 'Migration detail', workflow: 'request owner-governed recovery with concurrency protection', states: ['forbidden', 'conflict', 'dependency-failure', 'terminal'] },
  getUsage: { requirements: ['M10-R09', 'M11-R09'], surface: 'usage', page: 'Usage/quota', workflow: 'inspect quality-attributed usage analytics and table alternatives', states: ['loading', 'empty', 'partial', 'stale', 'unknown', 'conditional'] },
  getUsageAnalytics: { requirements: ['M10-R09', 'M11-R09'], surface: 'usage', page: 'Usage analytics', workflow: 'aggregate usage by account model session and time', states: ['loading', 'empty', 'partial', 'stale', 'unknown', 'conditional'] },
  getQuotaHistory: { requirements: ['M10-R09', 'M11-R09'], surface: 'usage', page: 'Quota history', workflow: 'inspect quota provenance quality freshness unit and projection', states: ['loading', 'empty', 'partial', 'stale', 'unknown', 'conditional'] },
  getHistoricalReport: { requirements: ['M10-R09', 'M11-R09'], surface: 'usage', page: 'Usage report', workflow: 'report requests tokens latency and distributions over a preset or custom UTC range with a previous-period comparison', states: ['loading', 'empty', 'partial', 'stale', 'unknown', 'validation'] },
  listAuditEvents: { requirements: ['M10-R04', 'M10-R07', 'M11-R12'], surface: 'audit', page: 'Audit', workflow: 'filter and inspect redacted audit events', states: ['loading', 'empty', 'partial', 'stale', 'unknown'] },
  exportAuditEvents: { requirements: ['M10-R07', 'M11-R12', 'M11-R14'], surface: 'audit', page: 'Audit', workflow: 'download a bounded redacted audit export', states: ['loading', 'forbidden', 'dependency-failure', 'terminal'] },
  getSettings: { requirements: ['M10-R10', 'M11-R10'], surface: 'settings', page: 'Settings', workflow: 'inspect typed settings, sources, defaults, and write-only fields', states: ['loading', 'partial', 'stale', 'unknown', 'conditional'] },
  updateSettings: { requirements: ['M10-R10', 'M11-R10'], surface: 'settings', page: 'Settings', workflow: 'validate and reconcile concurrent settings edits', states: ['validation', 'forbidden', 'conflict', 'retrying', 'terminal'] },
  listBackups: { requirements: ['M10-R11', 'M11-R11'], surface: 'backup-restore', page: 'Backups', workflow: 'inspect bounded backup history and status', states: ['loading', 'empty', 'partial', 'stale', 'unknown'] },
  createBackup: { requirements: ['M10-R11', 'M11-R11'], surface: 'backup-restore', page: 'Backups', workflow: 'create backup and reconcile progress', states: ['loading', 'conflict', 'retrying', 'dependency-failure', 'terminal'] },
  getBackupStatus: { requirements: ['M10-R11', 'M11-R11'], surface: 'backup-restore', page: 'Backups', workflow: 'inspect backup status metadata and download availability', states: ['loading', 'stale', 'unknown', 'terminal'] },
  preflightRestore: { requirements: ['M10-R11', 'M11-R11'], surface: 'backup-restore', page: 'Restore', workflow: 'validate restore and display exact scoped effect', states: ['loading', 'validation', 'conflict', 'dependency-failure', 'destructive-confirmation'] },
  confirmRestore: { requirements: ['M10-R11', 'M11-R11'], surface: 'backup-restore', page: 'Restore', workflow: 'confirm one-time restore and recover interruption', states: ['destructive-confirmation', 'forbidden', 'conflict', 'retrying', 'terminal'] },
  getRestoreStatus: { requirements: ['M10-R11', 'M11-R11'], surface: 'backup-restore', page: 'Restore', workflow: 'reconcile durable restore handoff and restart status', states: ['loading', 'stale', 'dependency-failure', 'terminal'] },
  getReadiness: { requirements: ['M10-R12', 'M11-R12'], surface: 'health-readiness', page: 'Health/readiness', workflow: 'inspect readiness blockers independently from liveness', states: ['loading', 'partial', 'stale', 'dependency-failure', 'terminal'] },
  getDiagnostics: { requirements: ['M10-R12', 'M11-R12'], surface: 'compatibility-diagnostics', page: 'Diagnostics', workflow: 'inspect and download redacted diagnostics', states: ['loading', 'partial', 'stale', 'dependency-failure', 'terminal'] },
  downloadDiagnostics: { requirements: ['M10-R12', 'M11-R12', 'M11-R14'], surface: 'compatibility-diagnostics', page: 'Diagnostics', workflow: 'download a redacted path-free diagnostic artifact', states: ['loading', 'forbidden', 'dependency-failure', 'terminal'] },
  subscribeEvents: { requirements: ['M10-R13', 'M11-R13'], surface: 'live-state', page: 'Global and domain live state', workflow: 'resume ordered events and reconcile duplicate, gap, and overflow', states: ['loading', 'disconnected', 'retrying', 'stale', 'terminal'], eventTypes: ['snapshot.ready', 'resource.changed', 'stream.gap', 'stream.overflow'] },
});

export function loadManagementContract(filePath = path.resolve('contracts/management-v1.openapi.json')) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function validateManagementContract(contract) {
  const errors = [];
  if (contract?.openapi !== '3.1.1') errors.push('OpenAPI version must be 3.1.1');
  if (contract?.servers?.[0]?.url !== '/api/management/v1') errors.push('management namespace mismatch');
  const operations = [];
  for (const [route, pathItem] of Object.entries(contract?.paths ?? {})) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!['get', 'post', 'patch', 'put', 'delete'].includes(method)) continue;
      if (!operation.operationId) errors.push(`${method.toUpperCase()} ${route} missing operationId`);
      else operations.push(operation.operationId);
      if (!Array.isArray(operation['x-backend-owner']) || operation['x-backend-owner'].length === 0) errors.push(`${operation.operationId} missing backend owner`);
      if (!Array.isArray(operation['x-m11-consumer']) || operation['x-m11-consumer'].length === 0) errors.push(`${operation.operationId} missing M11 consumer`);
      if (!operation.responses?.default) errors.push(`${operation.operationId} missing typed default error`);
    }
  }
  for (const required of REQUIRED_OPERATIONS) if (!operations.includes(required)) errors.push(`missing operation ${required}`);
  if (new Set(operations).size !== operations.length) errors.push('duplicate operationId');
  const security = contract?.['x-security-contract'];
  for (const mutationControl of ['origin-check', 'request-token', 'precondition', 'idempotency', 'audit']) {
    if (!security?.mutations?.includes(mutationControl)) errors.push(`missing mutation control ${mutationControl}`);
  }
  return { ok: errors.length === 0, errors, operations: operations.length };
}

function contractOperations(contract) {
  const operations = new Map();
  for (const [route, pathItem] of Object.entries(contract?.paths ?? {})) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!['get', 'post', 'patch', 'put', 'delete'].includes(method) || !operation?.operationId) continue;
      operations.set(operation.operationId, {
        operationId: operation.operationId,
        method: method.toUpperCase(),
        route,
        backendOwners: operation['x-backend-owner'] ?? [],
        m11Consumers: operation['x-m11-consumer'] ?? [],
      });
    }
  }
  return operations;
}

export function createContractCoverageFixture(contract = loadManagementContract(), {
  verifier = 'test/m13-phase3-harness.test.mjs',
  evidence = '.local/evidence/contract-coverage-report.json',
} = {}) {
  return [...contractOperations(contract).values()].map(operation => {
    const descriptor = COVERAGE_DESCRIPTORS[operation.operationId];
    if (!descriptor) throw new Error(`missing coverage descriptor ${operation.operationId}`);
    return {
      coverageId: `fixture-${operation.operationId}`,
      fixtureKind: 'simulated',
      requirements: descriptor.requirements,
      endpoint: { method: operation.method, route: operation.route, operationId: operation.operationId },
      eventTypes: descriptor.eventTypes ?? [],
      backendOwners: operation.backendOwners,
      m11Consumers: operation.m11Consumers,
      surface: descriptor.surface,
      page: descriptor.page,
      workflow: descriptor.workflow,
      states: descriptor.states,
      verifier,
      evidence,
    };
  });
}

export function auditManagementCoverage({
  contract = loadManagementContract(), rows, requiredRequirements = [], requireAllStates = false,
  requireAllSurfaces = true,
} = {}) {
  const operations = contractOperations(contract);
  const errors = [];
  const seenIds = new Set();
  const requirements = new Set();
  const states = new Set();
  const surfaces = new Set();
  const coveredOperations = new Set();

  if (!Array.isArray(rows)) return { ok: false, errors: ['coverage rows must be an array'], rows: 0, operations: 0, requirements: 0 };
  for (const [index, row] of rows.entries()) {
    const label = row?.coverageId || `row-${index + 1}`;
    if (!row?.coverageId) errors.push(`${label} missing coverageId`);
    else if (seenIds.has(row.coverageId)) errors.push(`${label} duplicate coverageId`);
    else seenIds.add(row.coverageId);
    if (!['simulated', 'assembled', 'real'].includes(row?.fixtureKind)) errors.push(`${label} missing explicit fixtureKind`);
    for (const key of ['requirements', 'backendOwners', 'm11Consumers', 'states']) {
      if (!Array.isArray(row?.[key]) || row[key].length === 0) errors.push(`${label} missing ${key}`);
    }
    for (const key of ['surface', 'page', 'workflow', 'verifier', 'evidence']) {
      if (typeof row?.[key] !== 'string' || row[key].trim() === '') errors.push(`${label} missing ${key}`);
    }
    const operationId = row?.endpoint?.operationId;
    const operation = operations.get(operationId);
    if (!operation) {
      errors.push(`${label} references unknown operation ${operationId ?? '<missing>'}`);
      continue;
    }
    coveredOperations.add(operationId);
    if (row.endpoint.method !== operation.method || row.endpoint.route !== operation.route) errors.push(`${label} endpoint drift for ${operationId}`);
    for (const owner of operation.backendOwners) if (!row.backendOwners?.includes(owner)) errors.push(`${label} missing backend owner ${owner}`);
    for (const consumer of operation.m11Consumers) if (!row.m11Consumers?.includes(consumer)) errors.push(`${label} missing M11 consumer ${consumer}`);
    if (operationId === 'subscribeEvents' && (!Array.isArray(row.eventTypes) || row.eventTypes.length === 0)) errors.push(`${label} missing event types`);
    for (const requirement of row.requirements ?? []) requirements.add(requirement);
    for (const state of row.states ?? []) states.add(state);
    if (row.surface) surfaces.add(row.surface);
  }
  for (const operationId of operations.keys()) if (!coveredOperations.has(operationId)) errors.push(`missing coverage operation ${operationId}`);
  for (const requirement of requiredRequirements) if (!requirements.has(requirement)) errors.push(`missing requirement ${requirement}`);
  if (requireAllStates) for (const state of REQUIRED_UI_STATES) if (!states.has(state)) errors.push(`missing state ${state}`);
  if (requireAllSurfaces) for (const surface of REQUIRED_SURFACES) if (!surfaces.has(surface)) errors.push(`missing surface ${surface}`);
  return { ok: errors.length === 0, errors, rows: rows.length, operations: coveredOperations.size, requirements: requirements.size };
}

function stableId(prefix, index) {
  return `${prefix}_${String(index).padStart(6, '0')}`;
}

export function createManagementDataset({ accounts = 100, requests = 10_000, sessions = 1_000, events = 10_000, seed = 37 } = {}) {
  for (const [name, count] of Object.entries({ accounts, requests, sessions, events })) {
    if (!Number.isSafeInteger(count) || count < 0) throw new TypeError(`${name} must be a non-negative integer`);
  }
  return {
    seed,
    accounts: seededAccounts(accounts, { seed }).map((account, index) => ({ ...account, id: stableId('acct', index), label: `Synthetic ${index + 1}` })),
    requests: Array.from({ length: requests }, (_, index) => ({ id: stableId('req', index), sequence: index, status: index % 17 === 0 ? 'failed' : 'succeeded' })),
    sessions: Array.from({ length: sessions }, (_, index) => ({ id: stableId('session', index), accountIndex: accounts === 0 ? null : index % accounts, state: index % 13 === 0 ? 'recoverable' : 'active' })),
    events: Array.from({ length: events }, (_, index) => ({ version: 'v1', cursor: stableId('cursor', index), sequence: index, type: `fixture.${index % 5}`, resource: { kind: 'synthetic' } })),
  };
}

function encode(value) { return Buffer.from(JSON.stringify(value)).toString('base64url'); }

export function createOpaqueCursor(payload, secret = Buffer.alloc(32, 0x31)) {
  const encoded = encode(payload);
  const signature = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export function parseOpaqueCursor(cursor, secret = Buffer.alloc(32, 0x31)) {
  const [encoded, signature, extra] = String(cursor).split('.');
  if (!encoded || !signature || extra) throw new Error('invalid-cursor');
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) throw new Error('invalid-cursor-signature');
  return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
}

export function validateManagementRequest({
  method = 'GET', origin = 'http://127.0.0.1', expectedOrigin = 'http://127.0.0.1', requestToken,
  expectedToken = 'fixture-request-token', bodyBytes = 0, maxBodyBytes = 1024 * 1024, ifMatch,
  idempotencyKey,
} = {}) {
  const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
  if (origin !== expectedOrigin) return { accepted: false, status: 403, code: 'forbidden-origin' };
  if (bodyBytes > maxBodyBytes) return { accepted: false, status: 413, code: 'request-too-large' };
  if (!mutation) return { accepted: true, status: 200, code: 'accepted' };
  if (requestToken !== expectedToken) return { accepted: false, status: 403, code: 'invalid-request-token' };
  if (!ifMatch) return { accepted: false, status: 428, code: 'precondition-required' };
  if (!idempotencyKey || idempotencyKey.length < 16) return { accepted: false, status: 400, code: 'invalid-idempotency-key' };
  return { accepted: true, status: 200, code: 'accepted' };
}

export class SnapshotCollection {
  #snapshots = new Map();
  #nextSnapshot = 1;

  create(items) {
    const snapshotId = `snapshot-${this.#nextSnapshot++}`;
    this.#snapshots.set(snapshotId, structuredClone(items));
    return snapshotId;
  }

  page({ snapshotId, after = -1, limit = 50 }) {
    const items = this.#snapshots.get(snapshotId);
    if (!items) throw new Error('snapshot-not-found');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new Error('invalid-page-limit');
    const start = after + 1;
    const pageItems = items.slice(start, start + limit);
    const nextAfter = start + pageItems.length < items.length ? start + pageItems.length - 1 : null;
    return { snapshotId, items: structuredClone(pageItems), nextAfter };
  }
}

export class RestoreConfirmation {
  #secret;
  #clock;
  #used = new Set();

  constructor({ secret = Buffer.alloc(32, 0x52), clock = () => Date.now() } = {}) {
    this.#secret = secret;
    this.#clock = clock;
  }

  preflight({ backupId, effect, ttlMs = 30_000 }) {
    const payload = { backupId, effect, expiresAt: this.#clock() + ttlMs, nonce: crypto.randomUUID() };
    return { payload, confirmation: createOpaqueCursor(payload, this.#secret) };
  }

  confirm(token) {
    const payload = parseOpaqueCursor(token, this.#secret);
    if (payload.expiresAt < this.#clock()) throw new Error('restore-confirmation-expired');
    if (this.#used.has(payload.nonce)) throw new Error('restore-confirmation-replayed');
    this.#used.add(payload.nonce);
    return { accepted: true, backupId: payload.backupId, effect: payload.effect };
  }
}

export function scanDownload({ filename, bytes }) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(filename) || filename.includes('..')) throw new Error('unsafe-download-filename');
  const contents = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes);
  assertNoSecrets(contents, filename);
  return { filename, bytes: Buffer.byteLength(contents), safe: true };
}

function printable(value) {
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

export function scanSecurityChannels(channels, { requireAllChannels = true } = {}) {
  const findings = [];
  const scanned = [];
  for (const [channel, value] of Object.entries(channels ?? {})) {
    scanned.push(channel);
    const text = printable(value);
    for (const secretClass of findSecretClasses(text)) findings.push({ channel, canary: secretClass });
    for (const [canary, pattern] of PRIVACY_CANARIES) if (pattern.test(text)) findings.push({ channel, canary });
  }
  if (requireAllChannels) {
    for (const channel of REQUIRED_SECURITY_CHANNELS) if (!scanned.includes(channel)) findings.push({ channel, canary: 'channel-not-scanned' });
  }
  findings.sort((left, right) => `${left.channel}:${left.canary}`.localeCompare(`${right.channel}:${right.canary}`));
  return { ok: findings.length === 0, scanned: scanned.sort(), findings };
}

export function artifactFingerprint(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

export function compareArtifactBaseline(actual, baseline) {
  const actualFingerprint = artifactFingerprint(actual);
  const baselineFingerprint = artifactFingerprint(baseline);
  return { matches: actualFingerprint === baselineFingerprint, actualFingerprint, baselineFingerprint };
}

export function createVisualBaselineResult({
  baseline, actual, browser, viewport, diffPixels = 0, totalPixels, maxDiffPixels = 0, maxDiffRatio = 0,
  fixtureKind = 'simulated', semanticResult = 'not-evaluated', humanReview = 'required',
} = {}) {
  if (!Buffer.isBuffer(baseline) || !Buffer.isBuffer(actual)) throw new TypeError('visual baseline and actual must be buffers');
  if (typeof browser !== 'string' || !browser) throw new TypeError('visual browser is required');
  if (!viewport || !Number.isSafeInteger(viewport.width) || !Number.isSafeInteger(viewport.height)) throw new TypeError('visual viewport is required');
  if (!Number.isSafeInteger(diffPixels) || diffPixels < 0 || !Number.isSafeInteger(totalPixels) || totalPixels < 1 || diffPixels > totalPixels) throw new TypeError('invalid visual diff counts');
  const diffRatio = diffPixels / totalPixels;
  const fingerprints = compareArtifactBaseline(actual, baseline);
  const automatedVisual = diffPixels <= maxDiffPixels && diffRatio <= maxDiffRatio ? 'pass' : 'fail';
  return {
    fixtureKind,
    browser,
    viewport,
    automatedVisual,
    diffPixels,
    totalPixels,
    diffRatio,
    thresholds: { maxDiffPixels, maxDiffRatio },
    baselineFingerprint: fingerprints.baselineFingerprint,
    actualFingerprint: fingerprints.actualFingerprint,
    byteIdentical: fingerprints.matches,
    semanticAccessibility: semanticResult,
    humanReview,
  };
}

export function assertCleanupInventory(inventory) {
  const errors = [];
  for (const kind of CLEANUP_RESOURCE_KINDS) {
    if (!(kind in (inventory ?? {}))) {
      errors.push(`missing cleanup inventory ${kind}`);
      continue;
    }
    const value = inventory[kind];
    const remaining = Array.isArray(value) ? value.length : value;
    if (!Number.isSafeInteger(remaining) || remaining < 0) errors.push(`invalid cleanup inventory ${kind}`);
    else if (remaining !== 0) errors.push(`cleanup leak ${kind}:${remaining}`);
  }
  return { ok: errors.length === 0, errors, checked: CLEANUP_RESOURCE_KINDS.length };
}

export function checkThresholds(measured, thresholds) {
  const failures = [];
  for (const [name, limit] of Object.entries(thresholds)) {
    if (!Number.isFinite(measured?.[name])) failures.push(`${name}:missing`);
    else if (measured[name] > limit) failures.push(`${name}:${measured[name]}>${limit}`);
  }
  return { ok: failures.length === 0, failures };
}

export class EventReconciler {
  #lastSequence;
  #maxBacklog;
  #pending = [];

  constructor({ lastSequence = -1, maxBacklog = 1_000 } = {}) {
    this.#lastSequence = lastSequence;
    this.#maxBacklog = maxBacklog;
  }

  push(event) {
    if (!Number.isSafeInteger(event?.sequence)) throw new Error('invalid-event-sequence');
    if (event.sequence <= this.#lastSequence) return { disposition: 'duplicate', sequence: event.sequence };
    if (event.sequence !== this.#lastSequence + 1) return { disposition: 'gap', expected: this.#lastSequence + 1, actual: event.sequence };
    if (this.#pending.length >= this.#maxBacklog) return { disposition: 'overflow', maxBacklog: this.#maxBacklog };
    this.#pending.push(event);
    this.#lastSequence = event.sequence;
    return { disposition: 'accepted', sequence: event.sequence };
  }

  reconcile(snapshotSequence) {
    if (!Number.isSafeInteger(snapshotSequence)) throw new Error('invalid-snapshot-sequence');
    this.#pending = [];
    this.#lastSequence = snapshotSequence;
    return { disposition: 'reconciled', sequence: snapshotSequence };
  }

  drain() { return this.#pending.splice(0); }
}

export function assertPhase3Coverage(manifest) {
  assertNoSecrets(JSON.stringify(manifest), 'phase3 coverage manifest');
  const errors = [];
  const requireAll = (key, required) => {
    const actual = new Set(manifest?.[key] ?? []);
    for (const item of required) if (!actual.has(item)) errors.push(`missing ${key} ${item}`);
  };
  requireAll('surfaces', REQUIRED_SURFACES);
  requireAll('states', REQUIRED_UI_STATES);
  requireAll('securityChannels', REQUIRED_SECURITY_CHANNELS);
  requireAll('accountCounts', [0, 1, 2, 10, 100]);
  const engines = new Set(manifest?.browserEngines ?? []);
  if (!engines.has('chromium')) errors.push('missing browser engine chromium');
  if (!engines.has('webkit')) errors.push('missing independent browser engine webkit');
  for (const threshold of ['apiP95', 'assetBytes', 'routeP95', 'liveP95', 'reconnectMs']) {
    if (!Number.isFinite(manifest?.thresholds?.[threshold])) errors.push(`missing threshold ${threshold}`);
  }
  return { ok: errors.length === 0, errors };
}

export function measureCompressedAssets(directory) {
  const files = [];
  function visit(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (/\.(?:js|css)$/.test(entry.name)) {
        const bytes = fs.readFileSync(full);
        files.push({ file: path.relative(directory, full), rawBytes: bytes.length, compressedBytes: zlib.gzipSync(bytes).length });
      }
    }
  }
  visit(directory);
  return { files, compressedBytes: files.reduce((total, file) => total + file.compressedBytes, 0) };
}

export const completePhase3Manifest = Object.freeze({
  surfaces: REQUIRED_SURFACES,
  states: REQUIRED_UI_STATES,
  securityChannels: REQUIRED_SECURITY_CHANNELS,
  accountCounts: [0, 1, 2, 10, 100, 1_000],
  browserEngines: ['chromium', 'webkit'],
  thresholds: { apiP95: 100, assetBytes: 500 * 1024, routeP95: 150, liveP95: 500, reconnectMs: 2_000 },
});

export const phase3FixtureCatalog = Object.freeze({
  fixtureKind: 'simulated',
  accountCounts: [0, 1, 2, 10, 100, 1_000],
  accountStates: ['pending-authorization', 'active', 'disabled', 'draining', 'cooldown', 'circuit-open', 'exhausted', 'authorization-invalid', 'removed', 'recovery-probe'],
  dataQuality: ['authoritative', 'derived', 'estimated', 'unknown', 'fresh', 'stale', 'missing', 'delayed', 'contradictory', 'conditional'],
  resourceCounts: { accounts: 1_000, requests: 10_000, sessions: 1_000, events: 10_000 },
  requestSessionCases: ['empty', 'single', 'multi-page', 'concurrent-write', 'retry', 'cancel', 'partial-output', 'tool-side-effect', 'migration-success', 'migration-failure', 'migration-interrupted', 'orphan-reference', 'corrupt-reference', 'retention-delete', 'restart-recovery'],
  apiFailures: ['validation', 'unprotected', 'forbidden-origin', 'not-found', 'conflict', 'stale-precondition', 'rate-limit', 'queue-limit', 'dependency-unavailable', 'degraded', 'timeout', 'typed-internal', 'schema-mismatch', 'version-mismatch'],
  mutationControls: ['origin', 'request-token', 'body-limit', 'precondition', 'idempotency', 'audit-correlation'],
  cursorCases: ['valid', 'tampered', 'stable-snapshot', 'concurrent-insert', 'retention-change'],
  restoreCases: ['preflight', 'expiry', 'tamper', 'replay', 'scoped-effect', 'conflict', 'interruption', 'recovery'],
  liveCases: ['ordered', 'duplicate', 'resume', 'gap', 'slow-consumer', 'bounded-backlog', 'overflow', 'snapshot-reconcile', 'shutdown', 'version-mismatch'],
  browsers: ['chromium', 'webkit'],
  viewports: ['desktop', 'narrow', '200-percent-zoom'],
  inputs: ['keyboard', 'pointer', 'reduced-motion'],
  securityChannels: REQUIRED_SECURITY_CHANNELS,
  securityCanaries: [...PRIVACY_CANARIES.map(([name]) => name), 'bearer-token', 'oauth-code', 'refresh-token', 'cookie', 'private-key'],
  cleanupResources: CLEANUP_RESOURCE_KINDS,
  thresholds: completePhase3Manifest.thresholds,
});

export const phase3HarnessCatalog = Object.freeze({
  requiredOperations: REQUIRED_OPERATIONS,
  surfaces: REQUIRED_SURFACES,
  states: REQUIRED_UI_STATES,
  securityChannels: REQUIRED_SECURITY_CHANNELS,
  cleanupResources: CLEANUP_RESOURCE_KINDS,
  largeDataset: { accounts: 1_000, requests: 10_000, sessions: 1_000, events: 10_000 },
});
