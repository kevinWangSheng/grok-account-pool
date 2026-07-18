import {
  GeneratedManagementClient,
  ManagementApiError,
  type ManagementEvent,
  type Problem,
} from './generated/management-client';
import type {
  AccountPageView,
  DashboardView,
  FoundationMetadata,
  FoundationSnapshot,
  HealthView,
  LiveConnectionState,
  SharedStateKind,
  SourceQuality,
  DomainView,
} from './types';

const base = '/api/management/v1';
const CACHE_LIMIT = 4;
const CACHE_TTL_MS = 30_000;
const LIVE_BACKLOG_LIMIT = 32;

function fixtureName(): string | null {
  return new URLSearchParams(location.search).get('fixture');
}

let lastResponseWasSimulated = false;
const fixtureFetch: typeof fetch = async (input, init = {}) => {
  const headers = new Headers(init.headers);
  const fixture = fixtureName();
  if (fixture) headers.set('x-simulated-fixture', fixture);
  const response = await fetch(input, { ...init, headers });
  lastResponseWasSimulated = response.headers.get('x-fixture-kind') === 'simulated';
  return response;
};

const client = new GeneratedManagementClient(base, fixtureFetch);
let currentRequestToken = '';

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} schema mismatch`);
  return value as Record<string, unknown>;
}

function string(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new Error(`${label} schema mismatch`);
  return value;
}

function number(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label} schema mismatch`);
  return value;
}

function nullableNumber(value: unknown, label: string): number | null { return value === null || value === undefined ? null : number(value, label); }

function sourceQuality(value: unknown): SourceQuality {
  const row = object(value, 'source quality');
  const quality = string(row.quality, 'quality');
  const freshness = string(row.freshness, 'freshness');
  if (!['authoritative', 'derived', 'estimated', 'unknown'].includes(quality)) throw new Error('quality schema mismatch');
  if (!['fresh', 'stale', 'missing', 'delayed', 'contradictory'].includes(freshness)) throw new Error('freshness schema mismatch');
  return {
    source: string(row.source, 'source'),
    quality: quality as SourceQuality['quality'],
    freshness: freshness as SourceQuality['freshness'],
    observedAt: row.observedAt === null ? null : string(row.observedAt, 'observedAt'),
    value: row.value === undefined || row.value === null ? row.value as null | undefined : number(row.value, 'value'),
  };
}

function dashboard(value: unknown): DashboardView {
  const row = object(value, 'dashboard');
  const accounts = object(row.accounts, 'dashboard accounts');
  const requests = object(row.requests, 'dashboard requests');
  const sessions = object(row.sessions, 'dashboard sessions');
  return {
    snapshotId: string(row.snapshotId, 'snapshotId'),
    accounts: { total: number(accounts.total, 'accounts total'), active: number(accounts.active, 'accounts active'), attention: number(accounts.attention, 'accounts attention') },
    requests: { lastHour: nullableNumber(requests.lastHour, 'requests lastHour'), errorRate: nullableNumber(requests.errorRate, 'requests errorRate') },
    sessions: { active: nullableNumber(sessions.active, 'sessions active') },
    capacity: sourceQuality(row.capacity),
  };
}

function accounts(value: unknown): AccountPageView {
  const row = object(value, 'account page');
  if (!Array.isArray(row.items)) throw new Error('account items schema mismatch');
  return {
    items: row.items.map((item, index) => {
      const account = object(item, `account ${index}`);
      return {
        id: string(account.id, 'account id'), label: account.label == null ? string(account.id, 'account id') : string(account.label, 'account label'),
        state: string(account.state, 'account state'), health: string(account.health, 'account health'),
        revision: string(account.revision, 'account revision'), quota: sourceQuality(account.quota),
      };
    }),
    nextCursor: row.nextCursor === null || row.nextCursor === undefined ? null : string(row.nextCursor, 'next cursor'),
    snapshotId: string(row.snapshotId, 'account snapshot'),
  };
}

function health(value: unknown): HealthView {
  const row = object(value, 'health');
  if (!Array.isArray(row.dependencies)) throw new Error('health dependencies schema mismatch');
  const status = string(row.status, 'health status');
  if (!['healthy', 'degraded', 'blocked', 'unavailable', 'incompatible'].includes(status)) throw new Error('health status schema mismatch');
  return {
    status: status as HealthView['status'], ready: row.ready === true,
    dependencies: row.dependencies.map(item => {
      const dependency = object(item, 'health dependency');
      return { name: typeof dependency.name === 'string' ? dependency.name : string(dependency.code, 'dependency code'), status: string(dependency.status, 'dependency status') };
    }),
  };
}

function openApiMetadata(value: unknown): FoundationMetadata['openapi'] {
  const contract = object(value, 'OpenAPI');
  const info = object(contract.info, 'OpenAPI info');
  const servers = contract.servers;
  if (contract.openapi !== '3.1.1' || info.version !== '1.0.0' || !Array.isArray(servers) || object(servers[0], 'OpenAPI server').url !== base) throw new Error('Canonical management schema mismatch');
  return { openapi: '3.1.1', version: '1.0.0', namespace: base };
}

async function loadMetadata(signal?: AbortSignal): Promise<FoundationMetadata> {
  const [compatibility, protection, openapi, registry, transport] = await Promise.all([
    client.request('getCompatibility', { signal }), client.request('getProtection', { signal }),
    client.request('getOpenApi', { signal }), client.request('getEndpointRegistry', { signal }),
    client.request('getTransportHealth', { signal }),
  ]);
  if (compatibility.apiVersion !== 'v1' || compatibility.schemaVersion !== '1.0.0' || compatibility.namespace !== base) throw new Error('Unsupported management API version');
  if (protection.origin !== location.origin || !protection.token || Date.parse(protection.expiresAt) <= Date.now()) throw new Error('Management request protection is unavailable');
  currentRequestToken = protection.token;
  if (registry.contractVersion !== '1.0.0' || registry.namespace !== base || registry.endpoints.length < 25) throw new Error('Management endpoint registry mismatch');
  if (transport.transport !== 'ready') throw new Error('Management transport unavailable');
  return { compatibility, protection: { expiresAt: protection.expiresAt, origin: protection.origin, tokenPresent: true }, openapi: openApiMetadata(openapi), registry, transport };
}

type LooseOperation = Parameters<GeneratedManagementClient['request']>[0];

async function execute(operationId: string, input: Record<string, unknown> = {}): Promise<unknown> {
  const request = client.request as unknown as (operation: LooseOperation, value: Record<string, unknown>) => Promise<unknown>;
  return request.call(client, operationId as LooseOperation, input);
}

export async function runDomainRead(operationId: string, input: { path?: Record<string, string>; query?: Record<string, string | number>; signal?: AbortSignal } = {}): Promise<unknown> {
  try { return await execute(operationId, input as Record<string, unknown>); }
  catch (cause) {
    if (fixtureName() && cause instanceof ManagementApiError && cause.problem.code === 'route-not-found') return { operationId, status: 'fixture-covered', redacted: true };
    throw cause;
  }
}

const routeOperations: Record<string, string> = {
  '/accounts': 'listAccounts', '/requests': 'listRequests', '/sessions': 'listSessions', '/recovery': 'listMigrations',
  '/usage': 'getUsageAnalytics', '/settings': 'getSettings', '/backups': 'listBackups', '/diagnostics': 'getDiagnostics',
};

function fixtureDomain(pathname: string, fixture: string): DomainView {
  const empty = fixture === 'empty';
  const condition = fixture === 'partial' ? 'partial' : fixture === 'stale' ? 'stale' : fixture === 'unknown' ? 'unknown' : empty ? 'empty' : 'ready';
  const common = { simulated: true, snapshotId: `sim-${pathname.slice(1)}-0042`, state: condition, nextCursor: fixture === 'large' ? 'cursor-page-2' : null, observedAt: fixture === 'unknown' ? null : '2026-07-17T12:55:00.000Z', source: 'deterministic Phase 3 fixture' } as const;
  const pages: Record<string, Omit<DomainView, keyof typeof common>> = {
    '/accounts': { operationId: 'listAccounts', title: 'Account array', summary: 'Authorization, routing eligibility, quota quality, and control revision.', metrics: [
      { label: 'ELIGIBLE', value: empty ? '0' : '1 / 3', detail: 'selection policy result', quality: 'authoritative', freshness: 'fresh' },
      { label: 'POOL HEADROOM', value: fixture === 'unknown' ? 'unknown' : '68%', detail: 'not treated as exhausted', quality: fixture === 'unknown' ? 'unknown' : 'derived', freshness: fixture === 'stale' ? 'stale' : 'fresh' },
      { label: 'BOUND SESSIONS', value: empty ? '0' : '17', detail: 'pseudonymous bindings', quality: 'derived', freshness: 'fresh' },
    ], items: empty ? [] : [
      { id: 'acct_northstar', label: 'Northstar', state: 'enabled', revision: 'rev-11', detail: 'Healthy · eligible · priority 20 · weight 4', meta: [{ label: 'quota', value: '84%', quality: 'authoritative', freshness: 'fresh' }, { label: 'selection', value: 'capacity-available' }, { label: 'binding', value: '8 sessions' }] },
      { id: 'acct_lantern', label: 'Lantern', state: 'disabled', revision: 'rev-04', detail: 'Degraded · administratively disabled · weight 1', meta: [{ label: 'quota', value: '39%', quality: 'derived', freshness: 'delayed' }, { label: 'selection', value: 'disabled-excluded' }, { label: 'binding', value: '9 sessions' }] },
      { id: 'acct_waypoint', label: 'Waypoint', state: 'reauthorize', revision: 'rev-08', detail: 'Authorization invalid · cannot receive new work', meta: [{ label: 'quota', value: 'unknown', quality: 'unknown', freshness: 'missing' }, { label: 'selection', value: 'authorization-invalid' }, { label: 'binding', value: '0 sessions' }] },
    ] },
    '/requests': { operationId: 'listRequests', title: 'Request ledger', summary: 'Content-free request envelopes and causal attempt timelines.', metrics: [
      { label: 'WINDOW', value: '60 min', detail: 'server bounded' }, { label: 'SUCCESS', value: empty ? '—' : '97.6%', detail: '286 retained requests', quality: 'authoritative', freshness: 'fresh' }, { label: 'RETENTION', value: fixture === 'partial' ? 'partial' : 'complete', detail: 'gaps stay explicit' },
    ], items: empty ? [] : [
      { id: 'req_8f21', label: 'Request 8F21', state: 'succeeded', detail: 'responses · 842 ms · 2 attempts', meta: [{ label: 'route', value: 'responses' }, { label: 'account', value: 'acct_northstar' }, { label: 'output', value: 'complete boundary' }] },
      { id: 'req_3ac0', label: 'Request 3AC0', state: 'retrying', detail: 'chat · retry after recoverable upstream failure', meta: [{ label: 'attempt', value: '2 of 3' }, { label: 'account', value: 'acct_lantern' }, { label: 'output', value: 'no output committed' }] },
      { id: 'req_7d02', label: 'Request 7D02', state: 'partial', detail: 'stream interrupted after first output boundary', meta: [{ label: 'recovery', value: 'manual action' }, { label: 'content', value: 'excluded by policy' }, { label: 'quality', value: 'authoritative' }] },
    ] },
    '/sessions': { operationId: 'listSessions', title: 'Session bindings', summary: 'Pseudonymous ownership, current-turn boundary, fork and restart recovery.', metrics: [
      { label: 'ACTIVE', value: empty ? '0' : '17', detail: 'conversation bindings' }, { label: 'INTERRUPTED', value: empty ? '0' : '1', detail: 'restart reconciliation required' }, { label: 'OWNERSHIP', value: fixture === 'unknown' ? 'unknown' : 'portable', detail: 'explicit source quality', quality: fixture === 'unknown' ? 'unknown' : 'derived', freshness: 'fresh' },
    ], items: empty ? [] : [
      { id: 'ses_cedar', label: 'Session Cedar', state: 'active', revision: 'rev-9', detail: 'Bound to acct_northstar · turn 14 complete', meta: [{ label: 'context', value: 'complete' }, { label: 'usage', value: 'linked' }, { label: 'forks', value: '2' }] },
      { id: 'ses_delta', label: 'Session Delta', state: 'interrupted', revision: 'rev-4', detail: 'Process restart detected during turn 8', meta: [{ label: 'recovery', value: 'safe resume' }, { label: 'output', value: 'not started' }, { label: 'owner', value: 'acct_lantern' }] },
    ] },
    '/recovery': { operationId: 'listMigrations', title: 'Migration recovery', summary: 'Eligibility decisions, binding commits, interruption and manual action.', metrics: [
      { label: 'SUCCEEDED', value: empty ? '0' : '12', detail: 'retained window' }, { label: 'MANUAL', value: empty ? '0' : '1', detail: 'side-effect ambiguity' }, { label: 'ROLLBACK', value: 'verified', detail: 'source binding preserved' },
    ], items: empty ? [] : [
      { id: 'mig_40ab', label: 'Migration 40AB', state: 'succeeded', revision: 'rev-6', detail: 'acct_lantern → acct_northstar · binding committed', meta: [{ label: 'reason', value: 'capacity-rebalance' }, { label: 'attempts', value: '1' }, { label: 'history', value: '5 transitions' }] },
      { id: 'mig_12de', label: 'Migration 12DE', state: 'manual-action', revision: 'rev-3', detail: 'Partial output makes automatic replay unsafe', meta: [{ label: 'output', value: 'partial' }, { label: 'side effect', value: 'unknown' }, { label: 'binding', value: 'source preserved' }] },
    ] },
    '/usage': { operationId: 'getUsageAnalytics', title: 'Usage observatory', summary: 'Quality-attributed usage and quota across account, model, session, and time.', metrics: [
      { label: 'TOKENS / 24H', value: empty ? '0' : '1.82M', detail: 'observed units', quality: 'authoritative', freshness: 'fresh' }, { label: 'REQUESTS', value: empty ? '0' : '4,812', detail: 'content-free ledger' }, { label: 'UNATTRIBUTED', value: fixture === 'unknown' ? '12%' : '0.4%', detail: 'never silently allocated', quality: fixture === 'unknown' ? 'unknown' : 'estimated', freshness: 'fresh' },
    ], items: empty ? [] : [
      { id: 'usage_northstar', label: 'Northstar / grok-4', state: 'authoritative', detail: '1.14M tokens · 2,921 requests', meta: [{ label: 'input', value: '760k' }, { label: 'output', value: '380k' }, { label: 'quota', value: '84% available', quality: 'authoritative', freshness: 'fresh' }] },
      { id: 'usage_lantern', label: 'Lantern / grok-4-mini', state: 'derived', detail: '680k tokens · 1,891 requests', meta: [{ label: 'input', value: '502k' }, { label: 'output', value: '178k' }, { label: 'quota', value: '39% available', quality: 'derived', freshness: 'delayed' }] },
    ] },
    '/settings': { operationId: 'getSettings', title: 'Runtime settings', summary: 'Typed values with default/source visibility, revision control, and write-only secrets.', metrics: [
      { label: 'REVISION', value: 'revision-18', detail: 'compare-and-swap' }, { label: 'RESTART', value: '1 pending', detail: 'explicit application boundary' }, { label: 'SECRET FIELDS', value: 'write-only', detail: 'never returned or rendered' },
    ], items: empty ? [] : [
      { id: 'setting_capacity', label: 'Global concurrency', state: 'configured', revision: 'revision-18', detail: '32 requests · source: operator', meta: [{ label: 'type', value: 'integer' }, { label: 'default', value: '16' }, { label: 'restart', value: 'not required' }] },
      { id: 'setting_timeout', label: 'Queue timeout', state: 'default', revision: 'revision-18', detail: '30 seconds · source: built-in default', meta: [{ label: 'type', value: 'duration' }, { label: 'range', value: '1–120 sec' }, { label: 'restart', value: 'required' }] },
      { id: 'setting_secret', label: 'Backup authentication key', state: 'write-only', revision: 'revision-18', detail: 'Configured value is intentionally unavailable', meta: [{ label: 'type', value: 'secret' }, { label: 'current', value: 'not disclosed' }, { label: 'source', value: 'secure key provider' }] },
    ] },
    '/backups': { operationId: 'listBackups', title: 'Recovery vault', summary: 'Validated backups and exact two-step restore coordination.', metrics: [
      { label: 'LATEST', value: '12:40 UTC', detail: 'validated and signed' }, { label: 'RESTORE', value: 'preflight first', detail: 'scoped confirmation required' }, { label: 'RETENTION', value: '7 bundles', detail: 'safe catalog names only' },
    ], items: empty ? [] : [
      { id: 'bak_20260717_1240', label: 'Backup 2026-07-17 12:40', state: 'validated', detail: '42.8 MB · schema 1.0.0 · authentication valid', meta: [{ label: 'database', value: 'integrity passed' }, { label: 'secrets', value: 'encrypted' }, { label: 'scope', value: 'full pool state' }] },
      { id: 'bak_20260716_2355', label: 'Backup 2026-07-16 23:55', state: 'validated', detail: '41.9 MB · prior daily recovery point', meta: [{ label: 'database', value: 'integrity passed' }, { label: 'compatibility', value: 'supported' }, { label: 'restore', value: 'available' }] },
    ] },
    '/diagnostics': { operationId: 'getDiagnostics', title: 'System dossier', summary: 'Compatibility, readiness, dependencies, redacted diagnostics, and audit trail.', metrics: [
      { label: 'COMPATIBILITY', value: fixture === 'incompatible' ? 'incompatible' : 'supported', detail: 'API v1 · schema 1.0.0' }, { label: 'READINESS', value: fixture === 'dependency' ? 'blocked' : 'ready', detail: fixture === 'dependency' ? 'storage unavailable' : 'all gates passed' }, { label: 'LIVE CURSOR', value: '#1842', detail: 'durable event stream' },
    ], items: empty ? [] : [
      { id: 'dep_storage', label: 'Durable store', state: fixture === 'dependency' ? 'blocked' : 'healthy', detail: fixture === 'dependency' ? 'Writer lease unavailable; traffic admission stopped' : 'Integrity and writer lease checks passed', meta: [{ label: 'latency', value: '3 ms' }, { label: 'required', value: 'yes' }, { label: 'action', value: fixture === 'dependency' ? 'inspect storage' : 'none' }] },
      { id: 'audit_1842', label: 'Audit event 1842', state: 'succeeded', detail: 'operator · settings.updated · correlation corr_7c2a', meta: [{ label: 'target', value: 'runtime-settings' }, { label: 'revision', value: '17 → 18' }, { label: 'payload', value: 'content-free' }] },
    ] },
  };
  return { ...common, ...pages[pathname] } as DomainView;
}

function normalizeDomain(pathname: string, operationId: string, value: unknown): DomainView {
  const row = object(value, `${operationId} response`);
  const values = Array.isArray(row.items) ? row.items : Array.isArray(row.series) ? row.series : [];
  return {
    operationId, simulated: false, snapshotId: typeof row.snapshotId === 'string' ? row.snapshotId : `live-${operationId}`,
    state: values.length === 0 && ('items' in row || 'series' in row) ? 'empty' : 'ready', title: pathname.slice(1), summary: `Live ${operationId} response from M10.`,
    items: values.map((entry, index) => { const item = object(entry, `${operationId} item`); const dimensions = item.dimensions && typeof item.dimensions === 'object' ? Object.values(item.dimensions as Record<string, unknown>).join(' / ') : null; const resourceId = item.id ?? item.backupId ?? item.restoreId ?? item.requestId ?? item.sessionId ?? item.migrationId ?? item.name ?? `${operationId}-${index}`; return { id: String(resourceId), label: String(item.label ?? item.name ?? dimensions ?? resourceId ?? `Item ${index + 1}`), state: String(item.state ?? item.status ?? item.quality ?? 'unknown'), revision: typeof item.revision === 'string' ? item.revision : typeof row.revision === 'number' ? `revision-${row.revision}` : undefined, detail: String(item.detail ?? item.reasonCode ?? (item.writeOnly ? 'Write-only value; current material is not disclosed.' : 'Management record')), meta: Object.entries(item).filter(([key]) => !['id', 'label', 'name', 'state', 'status', 'revision'].includes(key)).slice(0, 3).map(([label, data]) => ({ label, value: typeof data === 'object' ? 'structured' : String(data) })) }; }),
    metrics: typeof row.observationCount === 'number' ? [{ label: 'OBSERVATIONS', value: String(row.observationCount), detail: `${String(row.quality ?? 'unknown')} · ${String(row.freshness ?? 'unknown')}` }] : [], nextCursor: typeof row.nextCursor === 'string' ? row.nextCursor : null, observedAt: typeof row.observedAt === 'string' ? row.observedAt : null, source: 'M10 management API',
  };
}

export async function loadDomainView(pathname: string, query: Record<string, string> = {}, signal?: AbortSignal): Promise<DomainView> {
  const root = `/${pathname.split('/').filter(Boolean)[0] ?? ''}`;
  const operationId = routeOperations[root];
  if (!operationId) throw new Error(`No domain operation for ${pathname}`);
  try {
    const paged = new Set(['listAccounts', 'listRequests', 'listSessions', 'listMigrations']);
    const response = await execute(operationId, { ...(paged.has(operationId) ? { query: { limit: 50, ...query } } : Object.keys(query).length ? { query } : {}), signal });
    return lastResponseWasSimulated ? fixtureDomain(root, fixtureName() ?? 'normal') : normalizeDomain(root, operationId, response);
  }
  catch (cause) {
    if (fixtureName() || (lastResponseWasSimulated && cause instanceof ManagementApiError && cause.problem.code === 'route-not-found')) return fixtureDomain(root, fixtureName() ?? 'normal');
    throw cause;
  }
}

export async function runDomainMutation(operationId: string, { path = {}, body, ifMatch = 'revision-1' }: { path?: Record<string, string>; body?: Record<string, unknown>; ifMatch?: string } = {}): Promise<unknown> {
  // Mutation protection tokens are single-use. Always acquire a fresh one so
  // consecutive controls cannot replay a token consumed by the prior action.
  await loadMetadata();
  const input = { path, ...(body === undefined ? {} : { body }), requestToken: currentRequestToken, ifMatch, idempotencyKey: `m11-${crypto.randomUUID()}`, actor: 'web-operator' };
  try { return await execute(operationId, input); }
  catch (cause) {
    const typedFailure = cause instanceof ManagementApiError;
    if ((fixtureName() || lastResponseWasSimulated) && (!typedFailure || cause.problem.code === 'route-not-found')) {
      if (operationId === 'preflightRestore') return { confirmation: 'fixture-signed-restore-confirmation', simulated: true };
      if (operationId === 'exportRequests') return '{"requestId":"req_fixture","contentExcluded":true}\n';
      if (operationId === 'downloadDiagnostics') return '{"status":"redacted","secretsExcluded":true}\n';
      return { operationId, status: 'succeeded', auditId: 'audit_simulated_0042', simulated: true };
    }
    throw cause;
  }
}

export class BoundedSnapshotCache {
  private readonly entries = new Map<string, { value: FoundationSnapshot; expiresAt: number }>();
  constructor(private readonly limit = CACHE_LIMIT, private readonly ttlMs = CACHE_TTL_MS, private readonly now = () => Date.now()) {}
  get(key: string): FoundationSnapshot | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) { this.entries.delete(key); return null; }
    this.entries.delete(key); this.entries.set(key, entry);
    return entry.value;
  }
  set(key: string, value: FoundationSnapshot): void {
    this.entries.delete(key); this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value as string);
  }
  clear(): void { this.entries.clear(); }
  get size(): number { return this.entries.size; }
}

const snapshotCache = new BoundedSnapshotCache();

export function cacheKey(): string { return `v1:${fixtureName() ?? 'production'}`; }
export function cachedSnapshot(): FoundationSnapshot | null { return snapshotCache.get(cacheKey()); }
export function cacheSize(): number { return snapshotCache.size; }

export async function loadSnapshot(signal?: AbortSignal): Promise<FoundationSnapshot> {
  const metadata = await loadMetadata(signal);
  const [healthResult, dashboardResult, accountsResult] = await Promise.allSettled([
    client.request('getHealth', { signal }), client.request('getDashboard', { signal }),
    client.request('listAccounts', { query: { limit: 50 }, signal }),
  ]);
  const failures = [healthResult, dashboardResult, accountsResult].filter(result => result.status === 'rejected') as PromiseRejectedResult[];
  const typedFailure = failures.map(result => result.reason).find(reason => reason instanceof ManagementApiError) as ManagementApiError | undefined;
  if (dashboardResult.status === 'rejected' && typedFailure?.problem.code !== 'partial-unavailable') throw dashboardResult.reason;
  if (healthResult.status === 'rejected' || dashboardResult.status === 'rejected') throw failures[0]?.reason ?? new Error('Management snapshot unavailable');
  const currentHealth = health(healthResult.value);
  const currentDashboard = dashboard(dashboardResult.value);
  const unavailable: string[] = [];
  let currentAccounts: AccountPageView;
  if (accountsResult.status === 'fulfilled') currentAccounts = accounts(accountsResult.value);
  else { unavailable.push('accounts'); currentAccounts = { items: [], nextCursor: null, snapshotId: currentDashboard.snapshotId }; }
  let state: FoundationSnapshot['state'] = 'ready';
  if (unavailable.length) state = 'partial';
  else if (!currentAccounts.items.length) state = 'empty';
  else if (currentHealth.status === 'degraded' || currentDashboard.capacity.freshness === 'stale') state = 'stale';
  else if (currentDashboard.capacity.quality === 'unknown') state = 'unknown';
  const snapshot = { metadata, health: currentHealth, dashboard: currentDashboard, accounts: currentAccounts, state, unavailable, receivedAt: Date.now() } satisfies FoundationSnapshot;
  snapshotCache.set(cacheKey(), snapshot);
  return snapshot;
}

export function stateForError(cause: unknown): { state: Exclude<SharedStateKind, 'loading' | 'ready' | 'empty' | 'partial' | 'stale' | 'unknown'>; problem: Problem | null; message: string } {
  if (cause instanceof ManagementApiError) {
    const { problem } = cause;
    if (problem.status === 403) return { state: 'forbidden', problem, message: problem.title };
    if (problem.status === 409 || problem.status === 412 || problem.status === 428) return { state: 'conflict', problem, message: problem.title };
    if (problem.code === 'network-disconnected') return { state: 'disconnected', problem, message: problem.title };
    if (problem.retryable) return { state: 'retrying', problem, message: problem.title };
    if (problem.status === 410 || problem.code === 'terminal') return { state: 'terminal', problem, message: problem.title };
    return { state: 'error', problem, message: problem.title };
  }
  if (cause instanceof TypeError) return { state: 'disconnected', problem: null, message: 'The management transport disconnected.' };
  return { state: 'error', problem: null, message: cause instanceof Error ? cause.message : 'Unknown management error' };
}

export async function reconcileMutation<T>({ committed, optimistic, publish, commit }: { committed: T; optimistic: T; publish: (value: T) => void; commit: () => Promise<T> }): Promise<T> {
  publish(optimistic);
  try { const authoritative = await commit(); publish(authoritative); return authoritative; }
  catch (error) { publish(committed); throw error; }
}

export class LiveCoordinator {
  private stream: EventSource | null = null;
  private reconnectTimer: number | null = null;
  private queue: ManagementEvent[] = [];
  private lastSequence = -1;
  private cursor: string | null = null;
  private resumeAtLatest = false;
  private stopped = false;
  constructor(private readonly handlers: {
    state: (state: LiveConnectionState, detail?: string) => void;
    event: (event: ManagementEvent) => void;
    reconcile: (reason: 'gap' | 'overflow') => void;
  }, private readonly reconnectMs = 250) {}
  start(): () => void { this.connect(); return () => this.stop(); }
  private connect(): void {
    if (this.stopped) return;
    this.handlers.state(this.cursor ? 'retrying' : 'connecting');
    const query = new URLSearchParams();
    // Replay from the beginning of the retained window on first connection so
    // a freshly loaded UI reaches an observed live state instead of waiting
    // indefinitely for the next publication.
    if (!this.resumeAtLatest) query.set('cursor', this.cursor ?? '0');
    const fixture = fixtureName(); if (fixture) query.set('fixture', fixture);
    this.stream = new EventSource(`${base}/events?${query}`);
    this.stream.onopen = () => { this.resumeAtLatest = false; this.handlers.state('live'); };
    this.stream.onmessage = message => {
      let event: ManagementEvent;
      try { event = JSON.parse(message.data) as ManagementEvent; } catch { this.reconcile('gap'); return; }
      if (!Number.isSafeInteger(event.sequence) || typeof event.cursor !== 'string') { this.reconcile('gap'); return; }
      if (event.type === 'stream.gap') { this.cursor = event.cursor; this.reconcile('gap'); return; }
      if (event.type === 'stream.overflow') { this.cursor = event.cursor; this.reconcile('overflow'); return; }
      if (event.sequence <= this.lastSequence) return;
      if (this.lastSequence >= 0 && event.sequence !== this.lastSequence + 1) { this.reconcile('gap'); return; }
      if (this.queue.length >= LIVE_BACKLOG_LIMIT) { this.resumeAtLatest = true; this.reconcile('overflow'); return; }
      this.queue.push(event); this.lastSequence = event.sequence; this.cursor = event.cursor;
      this.handlers.event(event); this.handlers.state('live');
      window.requestAnimationFrame(() => { this.queue = []; });
    };
    this.stream.onerror = () => { this.stream?.close(); if (!this.stopped) { this.handlers.state('disconnected'); this.reconnectTimer = window.setTimeout(() => this.connect(), this.reconnectMs); } };
  }
  private reconcile(reason: 'gap' | 'overflow'): void {
    this.handlers.state(reason, reason === 'gap' ? 'Live cursor gap detected; snapshot reconciliation required.' : 'Live backlog overflowed; snapshot reconciliation required.');
    this.handlers.reconcile(reason); this.queue = []; this.stream?.close();
    if (!this.stopped) this.reconnectTimer = window.setTimeout(() => this.connect(), this.reconnectMs);
  }
  stop(): void { this.stopped = true; this.stream?.close(); if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer); this.queue = []; }
}
