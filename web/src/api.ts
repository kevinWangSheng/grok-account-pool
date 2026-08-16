import {
  GeneratedManagementClient,
  ManagementApiError,
  type ManagementEvent,
  type Problem,
} from './generated/management-client';
import type {
  AccountView,
  AuditItem,
  BackupItem,
  ComparisonPairView,
  DashboardTimeframe,
  DashboardView,
  MetricCellView,
  QuotaWindowView,
  TrendPointView,
  DiagnosticsView,
  FetchOutcome,
  HealthView,
  LiveConnectionState,
  LiveEvent,
  MigrationDetail,
  MigrationItem,
  Page,
  QuotaHistoryPage,
  ReadinessView,
  HistoricalReport,
  ReportDistribution,
  ReportDistributionRow,
  ReportLatency,
  ReportRequests,
  ReportTokens,
  RequestDetail,
  RequestItem,
  RequestTokenCell,
  SessionDetail,
  SessionItem,
  SettingsView,
  SourceQuality,
  SurfaceState,
  UsageAnalytics,
  UsageObservation,
} from './types';

const base = '/api/management/v1';
const CACHE_LIMIT = 4;
const CACHE_TTL_MS = 30_000;
const LIVE_BURST_LIMIT = 256;
const LIVE_BURST_WINDOW_MS = 1_000;
const LIVE_RECONNECT_MAX_MS = 5_000;

export function fixtureName(): string | null {
  return new URLSearchParams(location.search).get('fixture');
}

let domainResponseWasSimulated = false;
export function wasLastResponseSimulated(): boolean { return domainResponseWasSimulated; }

// Two client instances keep the simulated-marker flag race-free: metadata
// calls (never simulated) and domain calls (maybe simulated) never share a
// module-level flag.
function makeFixtureFetch(onFlag: (simulated: boolean) => void): typeof fetch {
  return async (input, init = {}) => {
    const headers = new Headers(init.headers);
    const fixture = fixtureName();
    if (fixture) headers.set('x-simulated-fixture', fixture);
    const response = await fetch(input, { ...init, headers });
    onFlag(response.headers.get('x-fixture-kind') === 'simulated');
    return response;
  };
}

const domainClient = new GeneratedManagementClient(base, makeFixtureFetch(flag => { domainResponseWasSimulated = flag; }));
const metadataClient = new GeneratedManagementClient(base, makeFixtureFetch(() => {}));
let currentRequestToken = '';

type LooseOperation = Parameters<GeneratedManagementClient['request']>[0];

async function execute(operationId: string, input: Record<string, unknown> = {}): Promise<unknown> {
  const request = domainClient.request as unknown as (operation: LooseOperation, value: Record<string, unknown>) => Promise<unknown>;
  return request.call(domainClient, operationId as LooseOperation, input);
}

async function read<T>(operationId: string, input: Record<string, unknown> = {}): Promise<FetchOutcome<T>> {
  const body = await execute(operationId, input);
  return { data: body as T, simulated: domainResponseWasSimulated };
}

/* ------------------------------------------------------------------ *
 * Foundation metadata (contract/protection/registry/transport gates) *
 * ------------------------------------------------------------------ */

export interface FoundationMetadata {
  compatibility: import('./types').Compatibility;
  protection: Omit<import('./types').ProtectionToken, 'token'> & { tokenPresent: true };
  openapi: { openapi: '3.1.1'; version: '1.0.0'; namespace: '/api/management/v1' };
  registry: import('./types').EndpointRegistry;
  transport: import('./types').TransportHealth;
}

function openApiMetadata(value: unknown): FoundationMetadata['openapi'] {
  const contract = value as { openapi?: string; info?: { version?: string }; servers?: Array<{ url?: string }> };
  if (contract?.openapi !== '3.1.1' || contract.info?.version !== '1.0.0' || !Array.isArray(contract.servers) || contract.servers[0]?.url !== base) {
    throw new Error('Canonical management schema mismatch');
  }
  return { openapi: '3.1.1', version: '1.0.0', namespace: base };
}

export async function loadMetadata(signal?: AbortSignal): Promise<FoundationMetadata> {
  const [compatibility, protection, openapi, registry, transport] = await Promise.all([
    metadataClient.request('getCompatibility', { signal }), metadataClient.request('getProtection', { signal }),
    metadataClient.request('getOpenApi', { signal }), metadataClient.request('getEndpointRegistry', { signal }),
    metadataClient.request('getTransportHealth', { signal }),
  ]);
  if (compatibility.apiVersion !== 'v1' || compatibility.schemaVersion !== '1.0.0' || compatibility.namespace !== base) throw new Error('Unsupported management API version');
  if (protection.origin !== location.origin || !protection.token || Date.parse(protection.expiresAt) <= Date.now()) throw new Error('Management request protection is unavailable');
  currentRequestToken = protection.token;
  if (registry.contractVersion !== '1.0.0' || registry.namespace !== base || registry.endpoints.length < 25) throw new Error('Management endpoint registry mismatch');
  if (transport.transport !== 'ready') throw new Error('Management transport unavailable');
  return { compatibility, protection: { expiresAt: protection.expiresAt, origin: protection.origin, tokenPresent: true }, openapi: openApiMetadata(openapi), registry, transport };
}

/* ---------------------------------------------------------- *
 * Tolerant normalizers (display-only; never fabricate data)  *
 * ---------------------------------------------------------- */

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const bool = (value: unknown): boolean => value === true;
const obj = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function sourceQuality(value: unknown): SourceQuality {
  const row = obj(value);
  const quality = ['authoritative', 'derived', 'estimated', 'unknown'].includes(String(row.quality)) ? row.quality as SourceQuality['quality'] : 'unknown';
  const freshness = ['fresh', 'stale', 'missing', 'delayed', 'contradictory'].includes(String(row.freshness)) ? row.freshness as SourceQuality['freshness'] : 'missing';
  return { source: str(row.source) ?? 'unobserved', quality, freshness, observedAt: str(row.observedAt) };
}

function metricCell(value: unknown): MetricCellView | null {
  if (!value || typeof value !== 'object') return null;
  const row = obj(value);
  const quality = sourceQuality(row);
  return { value: num(row.value), unit: str(row.unit), source: quality.source, quality: quality.quality, freshness: quality.freshness, observedAt: quality.observedAt };
}

function quotaWindow(value: unknown): QuotaWindowView | null {
  if (!value || typeof value !== 'object') return null;
  const row = obj(value);
  return {
    periodKind: str(row.periodKind), periodStart: str(row.periodStart), resetAt: str(row.resetAt),
    observationCount: num(row.observationCount) ?? 0,
    limit: metricCell(row.limit), used: metricCell(row.used), usedPercent: metricCell(row.usedPercent), remaining: metricCell(row.remaining),
  };
}

function trendPoints(value: unknown): TrendPointView[] {
  return arr(value).map(entry => { const row = obj(entry); return { from: str(row.from) ?? '', to: str(row.to) ?? '', value: num(row.value) }; });
}

function comparisonPair(value: unknown): ComparisonPairView {
  const row = obj(value);
  return { current: num(row.current), previous: num(row.previous) };
}

function accountReason(value: unknown): { account: string; reason: string } {
  const row = obj(value);
  return { account: str(row.account) ?? 'acct-unknown', reason: str(row.reason) ?? 'unknown' };
}

export function normalizeDashboard(value: unknown): DashboardView {
  const row = obj(value);
  const timeframe = obj(row.timeframe);
  const accounts = obj(row.accounts);
  const requests = obj(row.requests);
  const topError = requests.topError ? obj(requests.topError) : null;
  const latency = requests.latency ? obj(requests.latency) : null;
  const tokens = obj(row.tokens);
  const sessions = obj(row.sessions);
  const trends = obj(row.trends);
  const comparison = obj(row.comparison);
  const quota = obj(row.quota);
  const aggregate = obj(quota.aggregate);
  const projections = obj(row.projections);
  const prerequisites = obj(projections.prerequisites);
  const depletion = projections.depletion ? obj(projections.depletion) : null;
  const pool = obj(row.pool);
  const key = ['1d', '7d', '30d'].includes(String(timeframe.key)) ? timeframe.key as DashboardTimeframe : '7d';
  return {
    snapshotId: str(row.snapshotId) ?? 'dashboard-unknown',
    observedAt: str(row.observedAt),
    timeframe: { key, from: str(timeframe.from), to: str(timeframe.to), bucketSeconds: num(timeframe.bucketSeconds), bucketCount: num(timeframe.bucketCount) },
    pool: row.pool ? { total: num(pool.total) ?? 0, eligible: num(pool.eligible) ?? 0, excluded: num(pool.excluded) ?? 0, active: num(pool.active) ?? 0 } : null,
    accounts: {
      total: num(accounts.total) ?? 0,
      serving: num(accounts.serving) ?? 0,
      active: num(accounts.active) ?? 0,
      attention: num(accounts.attention) ?? 0,
      states: Object.fromEntries(Object.entries(obj(accounts.states)).map(([state, entry]) => [state, num(entry) ?? 0])),
      quality: sourceQuality(accounts.quality),
    },
    requests: {
      total: num(requests.total), lastHour: num(requests.lastHour), success: num(requests.success), failed: num(requests.failed),
      cancelled: num(requests.cancelled), attempts: num(requests.attempts), errorRate: num(requests.errorRate),
      topError: topError ? { class: str(topError.class) ?? 'unknown', count: num(topError.count) ?? 0 } : null,
      latency: latency ? { count: num(latency.count) ?? 0, missingCount: num(latency.missingCount) ?? 0, averageMs: num(latency.averageMs), p50Ms: num(latency.p50Ms), p95Ms: num(latency.p95Ms) } : null,
      quality: sourceQuality(requests.quality),
    },
    tokens: { input: num(tokens.input), output: num(tokens.output), reasoning: num(tokens.reasoning), cached: num(tokens.cached), total: num(tokens.total), quality: sourceQuality(tokens.quality) },
    sessions: { active: num(sessions.active), total: num(sessions.total), activityTtlSeconds: num(sessions.activityTtlSeconds), quality: sourceQuality(sessions.quality) },
    trends: { requests: trendPoints(trends.requests), tokens: trendPoints(trends.tokens), errorRate: trendPoints(trends.errorRate), latency: trendPoints(trends.latency) },
    comparison: {
      canCompare: bool(comparison.canCompare), earliestRetainedAt: str(comparison.earliestRetainedAt),
      requests: comparisonPair(comparison.requests), tokens: comparisonPair(comparison.tokens),
      errors: comparisonPair(comparison.errors), latency: comparisonPair(comparison.latency),
    },
    quota: {
      accounts: arr(quota.accounts).map(entry => {
        const account = obj(entry);
        return {
          account: str(account.account) ?? 'acct-unknown', label: str(account.label),
          plan: str(account.plan), planQuality: str(account.planQuality) ?? 'unknown', state: str(account.state) ?? 'unknown',
          windows: arr(account.windows).map(quotaWindow).filter((window): window is QuotaWindowView => window !== null),
          currentWindow: quotaWindow(account.currentWindow), reason: str(account.reason),
        };
      }),
      aggregate: {
        groups: arr(aggregate.groups).map(entry => {
          const group = obj(entry);
          return {
            periodKind: str(group.periodKind), unit: str(group.unit), accountsIncluded: num(group.accountsIncluded) ?? 0,
            limit: num(group.limit), used: num(group.used), remaining: num(group.remaining), usedPercent: num(group.usedPercent),
            excluded: arr(group.excluded).map(accountReason),
          };
        }),
        excludedAccounts: arr(aggregate.excludedAccounts).map(accountReason),
      },
      quality: sourceQuality(quota.quality),
    },
    projections: {
      prerequisites: { satisfied: bool(prerequisites.satisfied), missing: arr(prerequisites.missing).map(accountReason) },
      accounts: arr(projections.accounts).map(entry => {
        const projection = obj(entry);
        return {
          account: str(projection.account) ?? 'acct-unknown', label: str(projection.label),
          eligible: bool(projection.eligible), reason: str(projection.reason), quality: str(projection.quality) ?? 'unknown',
          sampleCount: num(projection.sampleCount) ?? 0,
          burnRatePercentPerHour: num(projection.burnRatePercentPerHour), usedPercent: num(projection.usedPercent),
          remainingPercent: num(projection.remainingPercent), periodStart: str(projection.periodStart), resetAt: str(projection.resetAt),
          projectedExhaustionAt: str(projection.projectedExhaustionAt), exhaustsBeforeReset: projection.exhaustsBeforeReset === null ? null : bool(projection.exhaustsBeforeReset),
          pace: projection.pace && typeof projection.pace === 'object' ? obj(projection.pace) : null,
        };
      }),
      depletion: depletion ? {
        account: str(depletion.account) ?? 'acct-unknown', label: str(depletion.label),
        burnRatePercentPerHour: num(depletion.burnRatePercentPerHour), projectedExhaustionAt: str(depletion.projectedExhaustionAt),
        exhaustsBeforeReset: depletion.exhaustsBeforeReset === null ? null : bool(depletion.exhaustsBeforeReset),
        resetAt: str(depletion.resetAt), quality: str(depletion.quality) ?? 'unknown',
      } : null,
      pace: projections.pace && typeof projections.pace === 'object' ? obj(projections.pace) : null,
      quality: sourceQuality(projections.quality),
    },
    unavailable: arr(row.unavailable).map(entry => {
      const item = obj(entry);
      return { field: str(item.field) ?? 'unknown', reason: str(item.reason) ?? 'unknown', requiredEvidence: str(item.requiredEvidence) ?? '' };
    }),
  };
}

export function normalizeAccount(value: unknown): AccountView {
  const row = obj(value);
  const profile = row.profile ? obj(row.profile) : null;
  const scheduling = row.scheduling ? obj(row.scheduling) : null;
  const schedulerHealth = scheduling?.schedulerHealth ? obj(scheduling.schedulerHealth) : null;
  const usage = row.usage ? obj(row.usage) : null;
  const capacity = row.capacity ? obj(row.capacity) : null;
  return {
    id: str(row.id) ?? 'acct-unknown',
    label: str(row.label),
    state: str(row.state) ?? 'unknown',
    authorization: str(row.authorization) ?? 'unknown',
    health: str(row.health) ?? 'unknown',
    plan: str(row.plan),
    planQuality: str(row.planQuality) ?? 'unknown',
    priority: num(row.priority) ?? 0,
    weight: num(row.weight) ?? 0,
    revision: str(row.revision) ?? 'revision-0',
    credentialPresent: bool(row.credentialPresent),
    quota: sourceQuality(row.quota),
    usage: usage ? {
      totals: Object.fromEntries(Object.entries(obj(usage.totals)).map(([key, entry]) => [key, num(entry)])),
      observationCount: num(usage.observationCount) ?? 0,
      qualities: arr(usage.qualities).map(String),
      freshness: arr(usage.freshness).map(String),
    } : null,
    capacity: capacity ? {
      capacityClass: str(capacity.capacityClass) ?? 'unknown', quality: str(capacity.quality) ?? 'unknown',
      freshness: str(capacity.freshness) ?? 'unknown', observedAt: str(capacity.observedAt), source: str(capacity.source) ?? 'unobserved',
      resetAt: str(capacity.resetAt),
    } : null,
    profile: profile ? {
      planClass: str(profile.planClass), profileSource: str(profile.profileSource), planSource: str(profile.planSource),
      capabilities: arr(profile.capabilities).map(String), capabilitiesSource: str(profile.capabilitiesSource),
      quality: str(profile.quality) ?? 'unknown', freshness: str(profile.freshness) ?? 'missing',
      observedAt: str(profile.observedAt), freshUntil: str(profile.freshUntil),
      authorizedAt: str(profile.authorizedAt), refreshedAt: str(profile.refreshedAt), lastErrorClass: str(profile.lastErrorClass),
    } : null,
    scheduling: scheduling ? {
      eligible: bool(scheduling.eligible), reasons: arr(scheduling.reasons).map(String),
      priority: num(scheduling.priority) ?? 0, configuredWeight: num(scheduling.configuredWeight) ?? 0,
      effectiveWeight: num(scheduling.effectiveWeight) ?? 0, capacityClass: str(scheduling.capacityClass) ?? 'unknown',
      capacityQuality: str(scheduling.capacityQuality) ?? 'unknown', capacityFreshness: str(scheduling.capacityFreshness) ?? 'unknown',
      capacityTreatment: str(scheduling.capacityTreatment) ?? 'unknown',
      active: num(scheduling.active) ?? 0, limit: num(scheduling.limit),
      schedulerHealth: schedulerHealth ? { state: str(schedulerHealth.state) ?? 'unknown', cooldownUntil: str(schedulerHealth.cooldownUntil), probeInFlight: bool(schedulerHealth.probeInFlight) } : null,
    } : null,
    updatedAt: str(row.updatedAt),
  };
}

function page<T>(value: unknown, item: (entry: unknown) => T): Page<T> {
  const row = obj(value);
  return { items: arr(row.items).map(item), nextCursor: str(row.nextCursor), snapshotId: str(row.snapshotId) ?? 'snapshot-unknown', total: num(row.total) };
}

export const normalizeAccountPage = (value: unknown): Page<AccountView> => page(value, normalizeAccount);

export function normalizeHealth(value: unknown): HealthView {
  const row = obj(value);
  return {
    status: (str(row.status) ?? 'unavailable') as HealthView['status'],
    live: row.live === undefined ? undefined : bool(row.live),
    ready: bool(row.ready),
    degraded: row.degraded === undefined ? undefined : bool(row.degraded),
    activeRequests: num(row.activeRequests) ?? undefined,
    dependencies: arr(row.dependencies).map(entry => { const dependency = obj(entry); return { code: str(dependency.code) ?? str(dependency.name) ?? 'unknown', status: str(dependency.status) ?? 'degraded' }; }),
  };
}

export function normalizeReadiness(value: unknown): ReadinessView {
  const row = obj(value);
  return { ready: bool(row.ready), status: str(row.status) ?? 'unknown', blockers: arr(row.blockers).map(entry => { const blocker = obj(entry); return { code: str(blocker.code) ?? 'unknown', status: str(blocker.status) ?? 'degraded' }; }) };
}

const requestTokenCell = (value: unknown): RequestTokenCell => {
  const cell = obj(value);
  return { value: num(cell.value), complete: bool(cell.complete) };
};

const normalizeRequestItem = (entry: unknown): RequestItem => {
  const row = obj(entry);
  const account = obj(row.account);
  const tokens = obj(row.tokens);
  return {
    id: str(row.id) ?? 'request-unknown', turnId: str(row.turnId), routeClass: str(row.routeClass) ?? 'unknown',
    state: str(row.state) ?? 'unknown', receivedAt: str(row.receivedAt) ?? '',
    account: row.account ? { pseudonym: str(account.pseudonym) ?? 'unknown', label: str(account.label), plan: str(account.plan), planQuality: str(account.planQuality) ?? 'unknown' } : null,
    accountCount: num(row.accountCount) ?? 0,
    model: str(row.model), modelCount: num(row.modelCount) ?? 0,
    attemptCount: num(row.attemptCount) ?? 0, durationMs: num(row.durationMs),
    failureClass: str(row.failureClass),
    tokens: {
      input: requestTokenCell(tokens.input), output: requestTokenCell(tokens.output),
      reasoning: requestTokenCell(tokens.reasoning), cached: requestTokenCell(tokens.cached),
      total: requestTokenCell(tokens.total),
    },
  };
};

export const normalizeRequestPage = (value: unknown): Page<RequestItem> => page(value, normalizeRequestItem);

export function normalizeRequestDetail(value: unknown): RequestDetail {
  const row = obj(value);
  return {
    ...normalizeRequestItem(value),
    attempts: arr(row.attempts).map(entry => { const attempt = obj(entry); return { id: str(attempt.id) ?? '', ordinal: num(attempt.ordinal) ?? 0, state: str(attempt.state) ?? 'unknown', account: str(attempt.account), failureClass: str(attempt.failureClass), outputBoundary: str(attempt.outputBoundary) ?? 'unknown', sideEffectState: str(attempt.sideEffectState) ?? 'unknown', startedAt: str(attempt.startedAt), completedAt: str(attempt.completedAt) }; }),
    timeline: arr(row.timeline).map(entry => { const event = obj(entry); return { id: str(event.id) ?? '', type: str(event.type) ?? 'unknown', sequence: num(event.sequence) ?? 0, occurredAt: str(event.occurredAt) ?? '', causalEventId: str(event.causalEventId) }; }),
    timelineCompleteness: str(row.timelineCompleteness) === 'retention-gap' ? 'retention-gap' : 'complete',
  };
}

export const normalizeSessionPage = (value: unknown): Page<SessionItem> => page(value, entry => {
  const row = obj(entry);
  return { id: str(row.id) ?? 'session-unknown', parentId: str(row.parentId), state: str(row.state) ?? 'unknown', contextQuality: str(row.contextQuality) ?? 'unknown', ownershipQuality: str(row.ownershipQuality) ?? 'unknown', version: num(row.version) ?? 0, updatedAt: str(row.updatedAt) ?? '' };
});

export function normalizeSessionDetail(value: unknown): SessionDetail {
  const baseItem = normalizeSessionPage({ items: [value], snapshotId: 'detail' }).items[0];
  const row = obj(value);
  const binding = row.binding ? obj(row.binding) : null;
  return {
    ...baseItem,
    binding: binding ? { account: str(binding.account) ?? 'unknown', state: str(binding.state) ?? 'unknown', version: num(binding.version) ?? 0 } : null,
    turns: arr(row.turns).map(entry => { const turn = obj(entry); return { id: str(turn.id) ?? '', operation: str(turn.operation) ?? 'unknown', state: str(turn.state) ?? 'unknown', contextQuality: str(turn.contextQuality) ?? 'unknown', createdAt: str(turn.createdAt) ?? '', updatedAt: str(turn.updatedAt) ?? '' }; }),
    recoveries: arr(row.recoveries).map(entry => { const recovery = obj(entry); return { turnId: str(recovery.turnId) ?? '', previousState: str(recovery.previousState) ?? 'unknown', recoveredState: str(recovery.recoveredState) ?? 'unknown', reason: str(recovery.reason) ?? '', recoveredAt: str(recovery.recoveredAt) ?? '' }; }),
    usage: arr(row.usage).map(entry => { const link = obj(entry); return { observationId: str(link.observationId) ?? '', linkedAt: str(link.linkedAt) ?? '' }; }),
    migrations: arr(row.migrations).map(entry => { const link = obj(entry); return { migrationId: str(link.migrationId) ?? '', linkedAt: str(link.linkedAt) ?? '' }; }),
  };
}

const migrationItem = (entry: unknown): MigrationItem => {
  const row = obj(entry);
  return { id: str(row.id) ?? 'migration-unknown', conversationId: str(row.conversationId), turnId: str(row.turnId), sourceAccount: str(row.sourceAccount) ?? 'unknown', targetAccount: str(row.targetAccount), state: str(row.state) ?? 'unknown', reason: str(row.reason) ?? '', contextQuality: str(row.contextQuality) ?? 'unknown', ownershipQuality: str(row.ownershipQuality) ?? 'unknown', attemptCount: num(row.attemptCount) ?? 0, version: num(row.version) ?? 0, createdAt: str(row.createdAt) ?? '', updatedAt: str(row.updatedAt) ?? '' };
};

export const normalizeMigrationPage = (value: unknown): Page<MigrationItem> => page(value, migrationItem);

export function normalizeMigrationDetail(value: unknown): MigrationDetail {
  const row = obj(value);
  return { ...migrationItem(row), history: arr(row.history).map(entry => { const step = obj(entry); return { from: str(step.from) ?? '', to: str(step.to) ?? '', reason: str(step.reason) ?? '', attemptCount: num(step.attemptCount) ?? 0, sequence: num(step.sequence) ?? 0, occurredAt: str(step.occurredAt) ?? '' }; }) };
}

export function normalizeUsageAnalytics(value: unknown): UsageAnalytics {
  const row = obj(value);
  return {
    groupBy: arr(row.groupBy).map(String),
    series: arr(row.series).map(entry => {
      const series = obj(entry);
      const values: UsageAnalytics['series'][number]['values'] = {};
      for (const [category, raw] of Object.entries(obj(series.values))) {
        const cell = obj(raw);
        values[category] = { value: num(cell.value), unit: str(cell.unit) ?? 'tokens', knownCount: num(cell.knownCount) ?? 0, unknownCount: num(cell.unknownCount) ?? 0, quality: str(cell.quality) ?? 'unknown', freshness: str(cell.freshness) ?? 'unknown' };
      }
      return { dimensions: Object.fromEntries(Object.entries(obj(series.dimensions)).map(([key, entry]) => [key, str(entry)])), values };
    }),
    observationCount: num(row.observationCount) ?? 0,
    quality: str(row.quality) ?? 'unknown',
    freshness: str(row.freshness) ?? 'unknown',
  };
}

/* M11-T07 — historical report. Every distribution row is folded to one shape keyed by its own
 * dimension so the page renders account/model/session/route uniformly; nothing is recomputed
 * client-side, shares and totals are the server's own. */
const reportTokens = (value: unknown): ReportTokens => {
  const row = obj(value);
  return { input: num(row.input), output: num(row.output), reasoning: num(row.reasoning), cached: num(row.cached), total: num(row.total) };
};

const reportRequests = (value: unknown): ReportRequests => {
  const row = obj(value);
  return { total: num(row.total) ?? 0, success: num(row.success) ?? 0, failed: num(row.failed) ?? 0, cancelled: num(row.cancelled) ?? 0, attempts: num(row.attempts) ?? 0, errorRate: num(row.errorRate), lastHour: num(row.lastHour) };
};

const reportLatency = (value: unknown): ReportLatency | null => {
  if (!value || typeof value !== 'object') return null;
  const row = obj(value);
  return { count: num(row.count) ?? 0, missingCount: num(row.missingCount) ?? 0, averageMs: num(row.averageMs), p50Ms: num(row.p50Ms), p95Ms: num(row.p95Ms) };
};

// `keys` are the candidate dimension fields, tried in order; the first present one names the row.
function reportDistributionRow(value: unknown, keys: string[]): ReportDistributionRow & { reason: string | null } {
  const row = obj(value);
  const key = keys.map(name => str(row[name])).find(candidate => candidate !== null) ?? str(row.key) ?? 'unattributed';
  return {
    key, requests: num(row.requests) ?? 0, share: num(row.share),
    tokens: row.tokens === undefined ? null : reportTokens(row.tokens),
    success: num(row.success), failed: num(row.failed), reason: str(row.reason),
  };
}

function reportDistribution(value: unknown, keys: string[]): ReportDistribution {
  const row = obj(value);
  return {
    metric: str(row.metric) ?? '', denominator: num(row.denominator) ?? 0,
    rows: arr(row.rows).map(entry => reportDistributionRow(entry, keys)),
    other: row.other ? reportDistributionRow(row.other, keys) : null,
    unattributed: row.unattributed ? reportDistributionRow(row.unattributed, keys) : null,
    truncated: bool(row.truncated), groups: num(row.groups) ?? 0,
  };
}

export function normalizeHistoricalReport(value: unknown): HistoricalReport {
  const row = obj(value);
  const bucket = obj(row.bucket);
  const summary = obj(row.summary);
  const accountsActive = obj(summary.accountsActive);
  const distributions = obj(row.distributions);
  const comparison = obj(row.comparison);
  const coverage = obj(row.coverage);
  const quality = obj(row.sourceQuality);
  const topError = obj(summary.topError);
  const previous = comparison.previous ? obj(comparison.previous) : null;
  const preset = str(row.preset);
  return {
    contractVersion: str(row.contractVersion) ?? 'unknown',
    preset: preset === '1d' || preset === '7d' || preset === '30d' ? preset : null,
    range: { from: str(obj(row.range).from) ?? '', to: str(obj(row.range).to) ?? '' },
    timezone: str(row.timezone) ?? 'UTC',
    bucket: { mode: str(bucket.mode) ?? 'day', seconds: num(bucket.seconds) ?? 0, count: num(bucket.count) ?? 0, partial: str(bucket.partial) ?? '' },
    summary: {
      requests: reportRequests(summary.requests),
      topError: str(topError.class) ? { class: str(topError.class) as string, count: num(topError.count) ?? 0 } : null,
      latency: reportLatency(summary.latency),
      tokens: reportTokens(summary.tokens),
      accountsActive: { count: num(accountsActive.count) ?? 0, definition: { rule: str(obj(accountsActive.definition).rule) ?? '' } },
    },
    series: arr(row.series).map(entry => {
      const item = obj(entry);
      return {
        from: str(item.from) ?? '', to: str(item.to) ?? '', partial: bool(item.partial),
        requests: num(item.requests) ?? 0, attempts: num(item.attempts) ?? 0, success: num(item.success) ?? 0,
        failed: num(item.failed) ?? 0, cancelled: num(item.cancelled) ?? 0,
        errorRate: num(item.errorRate), averageLatencyMs: num(item.averageLatencyMs), tokens: reportTokens(item.tokens),
      };
    }),
    distributions: {
      byAccount: reportDistribution(distributions.byAccount, ['account']),
      byModel: reportDistribution(distributions.byModel, ['model']),
      bySession: reportDistribution(distributions.bySession, ['sessionId']),
      byRouteClass: reportDistribution(distributions.byRouteClass, ['routeClass']),
    },
    comparison: {
      canCompare: bool(comparison.canCompare),
      earliestRetainedAt: str(comparison.earliestRetainedAt),
      previous: previous ? { requests: reportRequests(previous.requests), latency: reportLatency(previous.latency), tokens: reportTokens(previous.tokens) } : null,
    },
    coverage: {
      earliestRetainedAt: str(coverage.earliestRetainedAt), truncated: bool(coverage.truncated),
      coveredFrom: str(coverage.coveredFrom) ?? '', definition: str(coverage.definition) ?? '',
    },
    sourceQuality: {
      requests: str(quality.requests) ?? 'unknown', attempts: str(quality.attempts) ?? 'unknown',
      tokens: str(quality.tokens) ?? 'unknown', latency: str(quality.latency) ?? 'unknown',
      accountsActive: str(quality.accountsActive) ?? 'unknown', cost: str(quality.cost) ?? 'unknown',
    },
    cost: null,
    snapshotAt: str(row.snapshotAt) ?? '',
  };
}

export const normalizeUsagePage = (value: unknown): Page<UsageObservation> => page(value, entry => {
  const row = obj(entry);
  return { id: str(row.id) ?? '', account: str(row.account) ?? 'unknown', sessionId: str(row.sessionId), requestId: str(row.requestId), attemptId: str(row.attemptId), model: str(row.model), category: str(row.category) ?? 'unknown', value: num(row.value), unit: str(row.unit) ?? 'tokens', source: str(row.source) ?? 'unobserved', quality: str(row.quality) ?? 'unknown', freshness: str(row.freshness) ?? 'unknown', observedAt: str(row.observedAt) ?? '' };
});

export function normalizeQuotaHistoryPage(value: unknown): QuotaHistoryPage {
  const row = obj(value);
  return {
    ...page(row, entry => {
      const item = obj(entry);
      return { id: str(item.id) ?? '', account: str(item.account) ?? 'unknown', sessionId: str(item.sessionId), model: str(item.model), scope: str(item.scope) ?? 'unknown', metric: str(item.metric) ?? 'unknown', value: num(item.value), unit: str(item.unit) ?? '', source: str(item.source) ?? 'unobserved', quality: str(item.quality) ?? 'unknown', freshness: str(item.freshness) ?? 'unknown', capacityClass: str(item.capacityClass) ?? 'unknown', observedAt: str(item.observedAt) ?? '', freshUntil: str(item.freshUntil), resetAt: str(item.resetAt) };
    }),
    quality: str(row.quality) ?? undefined, freshness: str(row.freshness) ?? undefined,
  };
}

export const normalizeAuditPage = (value: unknown): Page<AuditItem> => page(value, entry => {
  const row = obj(entry);
  return { auditId: str(row.auditId) ?? '', actorType: str(row.actorType) ?? 'unknown', action: str(row.action) ?? 'unknown', targetType: str(row.targetType) ?? 'unknown', targetPseudonym: str(row.targetPseudonym) ?? '', observedAt: str(row.observedAt) ?? '', detail: obj(row.detail) };
});

export function normalizeSettings(value: unknown): SettingsView {
  const row = obj(value);
  return {
    revision: num(row.revision) ?? 0,
    items: arr(row.items).map(entry => {
      const item = obj(entry);
      return { name: str(item.name) ?? 'unknown', type: str(item.type) ?? 'integer', source: str(item.source) === 'stored' ? 'stored' : 'default', restartRequired: bool(item.restartRequired), writeOnly: bool(item.writeOnly), value: item.writeOnly ? undefined : (num(item.value) ?? str(item.value)), configured: item.configured === undefined ? undefined : bool(item.configured) };
    }),
  };
}

export const normalizeBackupPage = (value: unknown): BackupItem[] => arr(obj(value).items).map(entry => {
  const row = obj(entry); const download = obj(row.download);
  return { kind: 'backup', backupId: str(row.backupId) ?? '', status: str(row.status) ?? 'unknown', createdAt: str(row.createdAt) ?? '', schemaVersion: str(row.schemaVersion) ?? 'unknown', bytes: num(row.bytes) ?? 0, protectedRecordCount: num(row.protectedRecordCount) ?? 0, download: { available: bool(download.available), mediaType: str(download.mediaType) ?? '', filename: str(download.filename) ?? '' } };
});

export function normalizeDiagnostics(value: unknown): DiagnosticsView {
  const row = obj(value); const compatibility = obj(row.compatibility);
  return {
    contractVersion: str(row.contractVersion) ?? 'unknown', generatedAt: str(row.generatedAt) ?? '',
    compatibility: { apiVersion: str(compatibility.apiVersion) ?? 'unknown', schemaVersion: str(compatibility.schemaVersion) ?? 'unknown', productVersion: str(compatibility.productVersion) ?? 'unknown', protocolVersion: str(compatibility.protocolVersion) ?? undefined, status: str(compatibility.status) ?? 'unknown', conditional: arr(compatibility.conditional).map(String) },
    health: normalizeHealth(row.health), readiness: normalizeReadiness(row.readiness),
    observability: obj(row.observability), settingsRevision: num(row.settingsRevision) ?? 0,
  };
}

/* ------------------------------ *
 * Typed read operations (M10)    *
 * ------------------------------ */

export const getDashboard = (options: { timeframe?: DashboardTimeframe; signal?: AbortSignal } = {}) =>
  read<unknown>('getDashboard', { query: options.timeframe ? { timeframe: options.timeframe } : {}, signal: options.signal }).then(outcome => ({ ...outcome, data: normalizeDashboard(outcome.data) }));
export const getPool = () => read<Record<string, unknown>>('getPool');
export const getHealth = (signal?: AbortSignal) => read<unknown>('getHealth', { signal }).then(outcome => ({ ...outcome, data: normalizeHealth(outcome.data) }));
export const getReadiness = () => read<unknown>('getReadiness').then(outcome => ({ ...outcome, data: normalizeReadiness(outcome.data) }));

export const listAccounts = (query: Record<string, string | number> = {}) => read<unknown>('listAccounts', { query: { limit: 50, ...query } }).then(outcome => ({ ...outcome, data: normalizeAccountPage(outcome.data) }));
export const getAccount = (accountId: string) => read<unknown>('getAccount', { path: { accountId } }).then(outcome => ({ ...outcome, data: normalizeAccount(outcome.data) }));

/* ------------------------------------------------------------------ *
 * M10-T06 operator projections (list/detail/OAuth) — M11-T06 consumes *
 * only these typed owner-read snapshots; nothing is recomputed here.  *
 * ------------------------------------------------------------------ */

const QUALITIES = ['authoritative', 'derived', 'estimated', 'unknown'] as const;
const qualityOf = (value: unknown): import('./types').Quality => (QUALITIES.includes(value as never) ? value as import('./types').Quality : 'unknown');
const planFreshness = (value: unknown): 'fresh' | 'stale' | 'unknown' => (value === 'fresh' || value === 'stale' ? value : 'unknown');

function normalizeOperatorRow(entry: unknown): import('./types').OperatorAccountRow {
  const row = obj(entry);
  const load = obj(row.load);
  const plan = obj(row.plan);
  return {
    id: str(row.id) ?? 'acct-unknown',
    label: str(row.label),
    administrativeState: str(row.administrativeState) ?? 'unknown',
    authorizationState: str(row.authorizationState) ?? 'unknown',
    schedulerState: str(row.schedulerState) ?? 'unknown',
    healthState: str(row.healthState) ?? 'unknown',
    capacityClass: (str(row.capacityClass) ?? 'unknown') as import('./types').OperatorCapacityClass,
    load: { active: num(load.active) ?? 0, limit: num(load.limit) },
    priority: num(row.priority) ?? 0,
    weight: num(row.weight) ?? 0,
    plan: { class: str(plan.class), source: str(plan.source) ?? 'unobserved', quality: qualityOf(plan.quality), freshness: planFreshness(plan.freshness), observedAt: str(plan.observedAt) },
    attentionReason: str(row.attentionReason),
    revision: str(row.revision) ?? 'revision-0',
    updatedAt: str(row.updatedAt) ?? '',
    observedAt: str(row.observedAt) ?? '',
  } as import('./types').OperatorAccountRow;
}

export const normalizeOperatorAccountPage = (value: unknown): Page<import('./types').OperatorAccountRow> => page(value, normalizeOperatorRow);

export function normalizeOperatorAccountDetail(value: unknown): import('./types').OperatorAccountDetail {
  const row = obj(value);
  const base = normalizeOperatorRow(row);
  const consistency = obj(row.consistency);
  const authorization = obj(row.authorization);
  const capacity = obj(row.capacity);
  const tokens = obj(row.tokens);
  const requests = obj(row.requests);
  const scheduling = obj(row.scheduling);
  const schedulerHealth = scheduling.schedulerHealth ? obj(scheduling.schedulerHealth) : null;
  const bindings = obj(row.bindings);
  const counts = obj(bindings.counts);
  const recentFailures = obj(row.recentFailures);
  const related = obj(row.related);
  const relatedLink = (entry: unknown): import('./types').OperatorRelatedLink => {
    const link = obj(entry);
    const target = obj(link.link);
    return { count: num(link.count) ?? 0, link: { path: str(target.path) ?? '', query: Object.fromEntries(Object.entries(obj(target.query)).map(([key, item]) => [key, String(item)])) } };
  };
  const capabilities = obj(row.capabilities);
  return {
    ...base,
    consistency: { version: str(consistency.version) ?? 'unknown', mode: str(consistency.mode) ?? 'unknown', accountRevision: str(consistency.accountRevision) ?? base.revision, observedAt: str(consistency.observedAt) ?? '' },
    profile: row.profile ? normalizeAccount({ profile: row.profile }).profile : null,
    capabilities: { values: arr(capabilities.values).map(String), source: str(capabilities.source) ?? 'unobserved', quality: str(capabilities.quality) ?? 'unknown', freshness: str(capabilities.freshness) ?? 'unknown', observedAt: str(capabilities.observedAt) },
    authorization: {
      state: (str(authorization.state) ?? 'unknown') as import('./types').AuthorizationState,
      credentialPresent: bool(authorization.credentialPresent),
      authorizedAt: str(authorization.authorizedAt), refreshedAt: str(authorization.refreshedAt), freshUntil: str(authorization.freshUntil),
      accessTokenExpiresAt: str(authorization.accessTokenExpiresAt), tokenType: str(authorization.tokenType),
      expiryQuality: str(authorization.expiryQuality) ?? 'unknown', lastErrorClass: str(authorization.lastErrorClass),
    },
    capacity: {
      capacityClass: (str(capacity.capacityClass) ?? 'unknown') as import('./types').OperatorCapacityClass,
      quality: str(capacity.quality) ?? 'unknown', freshness: str(capacity.freshness) ?? 'unknown',
      observedAt: str(capacity.observedAt), source: str(capacity.source) ?? 'unobserved', resetAt: str(capacity.resetAt),
    },
    quota: arr(row.quota).map(entry => {
      const window_ = obj(entry);
      return {
        metric: str(window_.metric) ?? 'unknown', scope: str(window_.scope) ?? 'unknown', model: str(window_.model),
        value: num(window_.value), unit: str(window_.unit) ?? '', source: str(window_.source) ?? 'unobserved',
        quality: str(window_.quality) ?? 'unknown', freshness: str(window_.freshness) ?? 'unknown',
        observedAt: str(window_.observedAt) ?? '', freshUntil: str(window_.freshUntil), resetAt: str(window_.resetAt),
        capacityClass: str(window_.capacityClass) ?? 'unknown',
      };
    }),
    tokens: {
      totals: Object.fromEntries(Object.entries(obj(tokens.totals)).map(([key, entry]) => [key, num(entry)])),
      observationCount: num(tokens.observationCount) ?? 0,
      qualities: arr(tokens.qualities).map(String), freshness: arr(tokens.freshness).map(String),
    },
    requests: { requests: num(requests.requests) ?? 0, attempts: num(requests.attempts) ?? 0, failedAttempts: num(requests.failedAttempts) ?? 0 },
    scheduling: {
      contractVersion: str(scheduling.contractVersion) ?? 'unknown',
      policyVersion: str(scheduling.policyVersion) ?? 'unknown', activePolicyVersion: str(scheduling.activePolicyVersion) ?? 'unknown',
      activationSequence: num(scheduling.activationSequence) ?? 0,
      eligible: bool(scheduling.eligible), reasons: arr(scheduling.reasons).map(String),
      priority: num(scheduling.priority) ?? 0, configuredWeight: num(scheduling.configuredWeight) ?? 0, effectiveWeight: num(scheduling.effectiveWeight) ?? 0,
      capacityClass: str(scheduling.capacityClass) ?? 'unknown', capacityQuality: str(scheduling.capacityQuality) ?? 'unknown',
      capacityFreshness: str(scheduling.capacityFreshness) ?? 'unknown', capacityTreatment: str(scheduling.capacityTreatment) ?? 'unknown',
      active: num(scheduling.active) ?? 0, limit: num(scheduling.limit),
      schedulerHealth: schedulerHealth ? { state: str(schedulerHealth.state) ?? 'unknown', cooldownUntil: str(schedulerHealth.cooldownUntil), probeInFlight: bool(schedulerHealth.probeInFlight), consecutiveFailures: num(schedulerHealth.consecutiveFailures) ?? 0 } : null,
      whyNotServing: str(scheduling.whyNotServing),
    },
    bindings: {
      preview: arr(bindings.preview).map(entry => {
        const binding = obj(entry);
        return { sessionId: str(binding.sessionId) ?? '', state: str(binding.state) ?? 'unknown', version: num(binding.version) ?? 0, boundAt: str(binding.boundAt) ?? '', updatedAt: str(binding.updatedAt) ?? '' };
      }),
      previewLimit: num(bindings.previewLimit) ?? 20, total: num(bindings.total) ?? 0, truncated: bool(bindings.truncated),
      counts: { active: num(counts.active) ?? 0, draining: num(counts.draining) ?? 0, migrationPending: num(counts.migrationPending) ?? 0, released: num(counts.released) ?? 0, total: num(counts.total) ?? 0 },
    },
    recentFailures: {
      consecutive: num(recentFailures.consecutive) ?? 0,
      items: arr(recentFailures.items).map(entry => {
        const failure = obj(entry);
        return { attemptId: str(failure.attemptId) ?? '', requestId: str(failure.requestId) ?? '', state: str(failure.state) ?? 'unknown', failureClass: str(failure.failureClass), occurredAt: str(failure.occurredAt) };
      }),
    },
    related: { requests: relatedLink(related.requests), sessions: relatedLink(related.sessions), usage: relatedLink(related.usage), audit: relatedLink(related.audit) },
  };
}

export function normalizeOperatorAuthorization(value: unknown): import('./types').OperatorAuthorization {
  const row = obj(value);
  const capabilities = obj(row.capabilities);
  return {
    workflowId: str(row.workflowId) ?? 'oauth-unknown',
    method: str(row.method) ?? 'unknown',
    status: str(row.status) ?? 'unknown',
    revision: num(row.revision) ?? 0,
    createdAt: str(row.createdAt) ?? '',
    expiresAt: str(row.expiresAt) ?? '',
    completedAt: str(row.completedAt),
    countdownSeconds: num(row.countdownSeconds),
    capabilities: { launchUrl: str(capabilities.launchUrl), manualCodeEntry: bool(capabilities.manualCodeEntry), callback: bool(capabilities.callback) },
    actions: arr(row.actions).map(entry => { const action = obj(entry); return { action: str(action.action) ?? '', method: str(action.method) ?? 'GET', path: str(action.path) ?? '' }; }),
    finalAccount: str(row.finalAccount),
    errorClass: str(row.errorClass),
  };
}

export const listOperatorAccounts = (query: Record<string, string | number> = {}) => read<unknown>('listOperatorAccounts', { query: { limit: 50, ...query } }).then(outcome => ({ ...outcome, data: normalizeOperatorAccountPage(outcome.data) }));
export const getOperatorAccount = (accountId: string) => read<unknown>('getOperatorAccount', { path: { accountId } }).then(outcome => ({ ...outcome, data: normalizeOperatorAccountDetail(outcome.data) }));
export const getOperatorAuthorization = (authorizationId: string) => read<unknown>('getOperatorAuthorization', { path: { authorizationId } }).then(outcome => ({ ...outcome, data: normalizeOperatorAuthorization(outcome.data) }));

export const listRequests = (query: Record<string, string | number> = {}) => read<unknown>('listRequests', { query: { limit: 50, ...query } }).then(outcome => ({ ...outcome, data: normalizeRequestPage(outcome.data) }));
export const getRequest = (requestId: string) => read<unknown>('getRequest', { path: { requestId } }).then(outcome => ({ ...outcome, data: normalizeRequestDetail(outcome.data) }));
export const getRequestTimeline = (requestId: string) => read<unknown>('getRequestTimeline', { path: { requestId } }).then(outcome => ({ ...outcome, data: arr(obj(outcome.data).items).map(entry => { const event = obj(entry); return { id: str(event.id) ?? '', type: str(event.type) ?? 'unknown', sequence: num(event.sequence) ?? 0, occurredAt: str(event.occurredAt) ?? '', causalEventId: str(event.causalEventId) }; }) }));

export const listSessions = (query: Record<string, string | number> = {}) => read<unknown>('listSessions', { query: { limit: 50, ...query } }).then(outcome => ({ ...outcome, data: normalizeSessionPage(outcome.data) }));
export const getSession = (sessionId: string) => read<unknown>('getSession', { path: { sessionId } }).then(outcome => ({ ...outcome, data: normalizeSessionDetail(outcome.data) }));

export const listMigrations = (query: Record<string, string | number> = {}) => read<unknown>('listMigrations', { query: { limit: 50, ...query } }).then(outcome => ({ ...outcome, data: normalizeMigrationPage(outcome.data) }));
export const getMigration = (migrationId: string) => read<unknown>('getMigration', { path: { migrationId } }).then(outcome => ({ ...outcome, data: normalizeMigrationDetail(outcome.data) }));

export const getUsage = (query: Record<string, string | number> = {}) => read<unknown>('getUsage', { query: { limit: 50, ...query } }).then(outcome => ({ ...outcome, data: normalizeUsagePage(outcome.data) }));
export const getUsageAnalytics = (query: Record<string, string | number> = {}) => read<unknown>('getUsageAnalytics', { query: { groupBy: 'model', ...query } }).then(outcome => ({ ...outcome, data: normalizeUsageAnalytics(outcome.data) }));
export const getQuotaHistory = (query: Record<string, string | number> = {}) => read<unknown>('getQuotaHistory', { query: { ...query } }).then(outcome => ({ ...outcome, data: normalizeQuotaHistoryPage(outcome.data) }));
export const getHistoricalReport = (query: Record<string, string | number> = {}) => read<unknown>('getHistoricalReport', { query: { ...query } }).then(outcome => ({ ...outcome, data: normalizeHistoricalReport(outcome.data) }));

export const listAuditEvents = (query: Record<string, string | number> = {}) => read<unknown>('listAuditEvents', { query: { limit: 50, ...query } }).then(outcome => ({ ...outcome, data: normalizeAuditPage(outcome.data) }));

export const getSettings = () => read<unknown>('getSettings').then(outcome => ({ ...outcome, data: normalizeSettings(outcome.data) }));
export const listBackups = () => read<unknown>('listBackups').then(outcome => ({ ...outcome, data: normalizeBackupPage(outcome.data) }));
export const getBackupStatus = (backupId: string) => read<Record<string, unknown>>('getBackupStatus', { path: { backupId } });
export const getRestoreStatus = (restoreId: string) => read<Record<string, unknown>>('getRestoreStatus', { path: { restoreId } });
export const getDiagnostics = () => read<unknown>('getDiagnostics').then(outcome => ({ ...outcome, data: normalizeDiagnostics(outcome.data) }));
export const getAuthorizationStatus = (authorizationId: string) => read<Record<string, unknown>>('getAuthorizationStatus', { path: { authorizationId } });

/* ------------------------------------------------ *
 * Protected mutations (token + If-Match + idempot.) *
 * ------------------------------------------------ */

export async function runDomainMutation(operationId: string, { path = {}, query, body, ifMatch = 'revision-1' }: { path?: Record<string, string>; query?: Record<string, string | number>; body?: Record<string, unknown>; ifMatch?: string } = {}): Promise<FetchOutcome<unknown>> {
  // Mutation protection tokens are single-use. Always acquire a fresh one so
  // consecutive controls cannot replay a token consumed by the prior action.
  await loadMetadata();
  const input = { path, ...(query ? { query } : {}), ...(body === undefined ? {} : { body }), requestToken: currentRequestToken, ifMatch, idempotencyKey: `m11-${crypto.randomUUID()}`, actor: 'web-operator' };
  const data = await execute(operationId, input);
  return { data, simulated: domainResponseWasSimulated };
}

/* ------------------------------------------- *
 * Attachment downloads (Content-Disposition)  *
 * ------------------------------------------- */

const downloadRoutes = { requests: '/requests/export', audit: '/audit/export', diagnostics: '/diagnostics/download' } as const;

export async function downloadAttachment(kind: keyof typeof downloadRoutes, query: Record<string, string> = {}): Promise<{ filename: string; blob: Blob }> {
  const url = new URL(`${base}${downloadRoutes[kind]}`, location.origin);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  const response = await makeFixtureFetch(flag => { domainResponseWasSimulated = flag; })(url, { headers: { accept: 'application/octet-stream' } });
  if (!response.ok) {
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('problem+json')) throw new ManagementApiError(await response.json() as Problem);
    throw new Error(`Download failed with status ${response.status}`);
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const filename = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? `grok-pool-${kind}.jsonl`;
  return { filename, blob: await response.blob() };
}

/* --------------------- *
 * Snapshot cache (LRU)  *
 * --------------------- */

export class BoundedSnapshotCache<T = unknown> {
  private readonly entries = new Map<string, { value: T; expiresAt: number }>();
  constructor(private readonly limit = CACHE_LIMIT, private readonly ttlMs = CACHE_TTL_MS, private readonly now = () => Date.now()) {}
  get(key: string): T | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) { this.entries.delete(key); return null; }
    this.entries.delete(key); this.entries.set(key, entry);
    return entry.value;
  }
  set(key: string, value: T): void {
    this.entries.delete(key); this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value as string);
  }
  clear(): void { this.entries.clear(); }
  get size(): number { return this.entries.size; }
}

/* -------------------- *
 * Error → state mapping *
 * -------------------- */

export function stateForError(cause: unknown): { state: Exclude<SurfaceState, 'loading' | 'ready' | 'empty' | 'partial' | 'stale' | 'unknown' | 'recovery' | 'destructive-confirmation'>; problem: Problem | null; message: string } {
  if (cause instanceof ManagementApiError) {
    const { problem } = cause;
    if (problem.status === 403) return { state: 'permission-denied', problem, message: problem.title };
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

/* ---------------- *
 * LiveCoordinator  *
 * ---------------- */

function liveEvent(event: ManagementEvent): LiveEvent {
  const resource = (event.resource ?? {}) as { kind?: string; eventId?: string; correlation?: LiveEvent['correlation']; accountPseudonym?: string | null; data?: Record<string, unknown> };
  return {
    cursor: event.cursor, sequence: event.sequence, type: event.type, occurredAt: event.occurredAt,
    eventId: resource.eventId ?? null, accountPseudonym: resource.accountPseudonym ?? null,
    correlation: resource.correlation ?? null, data: resource.data ?? {},
  };
}

export class LiveCoordinator {
  private stream: EventSource | null = null;
  private reconnectTimer: number | null = null;
  private burstStartedAt = 0;
  private burstCount = 0;
  private attempt = 0;
  private lastSequence = -1;
  private cursor: string | null = null;
  private everOpened = false;
  private stopped = false;
  constructor(private readonly handlers: {
    state: (state: LiveConnectionState, detail?: string) => void;
    event: (event: LiveEvent) => void;
    reconcile: (reason: 'gap' | 'overflow') => void;
  }, private readonly reconnectMs = 250) {}
  start(): () => void { this.connect(); return () => this.stop(); }
  private connect(): void {
    if (this.stopped) return;
    this.handlers.state(this.cursor ? 'retrying' : 'connecting');
    const query = new URLSearchParams();
    // No cursor means "start at the newest event", which is what a freshly
    // loaded UI wants: tail live traffic instead of replaying — and re-rendering
    // — the whole retained window before the first new publication.
    if (this.cursor) query.set('cursor', this.cursor);
    const fixture = fixtureName(); if (fixture) query.set('fixture', fixture);
    this.stream = new EventSource(`${base}/events?${query}`);
    this.stream.onopen = () => {
      this.handlers.state('live');
      // A cursorless subscription tails the newest event, so re-establishing one
      // after a drop skips whatever the pool published during the outage — the
      // server replays a gap only when asked with a cursor. Refresh the
      // snapshots; the first-ever subscription just fetched them and needs no
      // second pass.
      if (this.everOpened && this.cursor === null) this.handlers.reconcile('gap');
      this.everOpened = true;
    };
    this.stream.onmessage = message => {
      let event: ManagementEvent;
      try { event = JSON.parse(message.data) as ManagementEvent; } catch { this.reconcile('gap'); return; }
      if (!Number.isSafeInteger(event.sequence) || typeof event.cursor !== 'string') { this.reconcile('gap'); return; }
      if (event.type === 'stream.gap') { this.cursor = event.cursor; this.reconcile('gap'); return; }
      if (event.type === 'stream.overflow') { this.cursor = event.cursor; this.reconcile('overflow'); return; }
      // Sequences identify event rows, so they are ordered but not dense —
      // retention leaves permanent holes. A forward jump is normal; only the
      // service knows when events were actually lost, and it says so with
      // stream.gap/stream.overflow. Row ids are global, not per-connection, so
      // the high-water mark survives reconnects and silently drops the overlap
      // a resumed stream may legally resend.
      if (event.sequence <= this.lastSequence) return;
      // Dropping the cursor makes "resume at the latest event" survive however
      // many reconnect attempts it takes to get there; a flag cleared on open
      // would forget that intent if the tail connection died before delivering.
      if (this.bursting()) { this.cursor = null; this.reconcile('overflow'); return; }
      this.lastSequence = event.sequence; this.cursor = event.cursor; this.attempt = 0;
      this.handlers.event(liveEvent(event)); this.handlers.state('live');
    };
    this.stream.onerror = () => { this.stream?.close(); if (!this.stopped) { this.handlers.state('disconnected'); this.reconnect(); } };
  }
  // More than LIVE_BURST_LIMIT events inside one window means the UI cannot keep
  // up and is better off reconciling from a snapshot. Measured on the clock, not
  // per animation frame: frames stop being served in a hidden tab, where the
  // frame-based count could only ever grow.
  private bursting(): boolean {
    const now = Date.now();
    if (now - this.burstStartedAt >= LIVE_BURST_WINDOW_MS) { this.burstStartedAt = now; this.burstCount = 0; }
    this.burstCount += 1;
    return this.burstCount > LIVE_BURST_LIMIT;
  }
  // Backoff until a connection actually delivers something. A stream that opens
  // and immediately fails is otherwise retried four times a second, which is
  // enough on its own to exhaust the management rate limit.
  private reconnect(): void {
    const delay = Math.min(this.reconnectMs * 2 ** this.attempt, LIVE_RECONNECT_MAX_MS);
    this.attempt = Math.min(this.attempt + 1, 8);
    this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
  }
  private reconcile(reason: 'gap' | 'overflow'): void {
    this.handlers.state(reason, reason === 'gap' ? 'Live cursor gap detected; snapshot reconciliation required.' : 'Live backlog overflowed; snapshot reconciliation required.');
    this.handlers.reconcile(reason); this.burstCount = 0; this.stream?.close();
    if (!this.stopped) this.reconnect();
  }
  stop(): void { this.stopped = true; this.stream?.close(); if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer); }
}
