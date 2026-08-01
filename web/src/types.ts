import type {
  Compatibility,
  EndpointRegistry,
  Problem,
  ProtectionToken,
  TransportHealth,
} from './generated/management-client';

export type { Compatibility, EndpointRegistry, Problem, ProtectionToken, TransportHealth };

export type Quality = 'authoritative' | 'derived' | 'estimated' | 'unknown';
export type Freshness = 'fresh' | 'stale' | 'missing' | 'delayed' | 'contradictory';

export interface SourceQuality {
  source: string;
  quality: Quality;
  freshness: Freshness;
  observedAt: string | null;
}

/** The 13 shared data states from content-and-states.md (ready = nominal). */
export type SurfaceState =
  | 'loading' | 'ready' | 'empty' | 'partial' | 'stale' | 'unknown'
  | 'error' | 'disconnected' | 'retrying' | 'permission-denied' | 'conflict'
  | 'recovery' | 'destructive-confirmation' | 'terminal';

export type LiveConnectionState = 'connecting' | 'live' | 'disconnected' | 'retrying' | 'gap' | 'overflow';

export interface HealthView {
  status: 'healthy' | 'degraded' | 'blocked' | 'unavailable' | 'incompatible';
  live?: boolean;
  ready: boolean;
  degraded?: boolean;
  activeRequests?: number;
  dependencies: Array<{ code: string; status: string }>;
}

export interface ReadinessView {
  ready: boolean;
  status: string;
  blockers: Array<{ code: string; status: string }>;
}

/* ---------------- M10-T05 dashboard snapshot (M11-T05) ---------------- */

export type DashboardTimeframe = '1d' | '7d' | '30d';

export interface MetricCellView {
  value: number | null;
  unit: string | null;
  source: string;
  quality: Quality;
  freshness: Freshness;
  observedAt: string | null;
}

export interface TrendPointView { from: string; to: string; value: number | null }
export interface ComparisonPairView { current: number | null; previous: number | null }

export interface QuotaWindowView {
  periodKind: string | null;
  periodStart: string | null;
  resetAt: string | null;
  observationCount: number;
  limit: MetricCellView | null;
  used: MetricCellView | null;
  usedPercent: MetricCellView | null;
  remaining: MetricCellView | null;
}

export interface DashboardQuotaAccount {
  account: string;
  label: string | null;
  plan: string | null;
  planQuality: string;
  state: string;
  windows: QuotaWindowView[];
  currentWindow: QuotaWindowView | null;
  reason: string | null;
}

export interface DashboardQuotaGroup {
  periodKind: string | null;
  unit: string | null;
  accountsIncluded: number;
  limit: number | null;
  used: number | null;
  remaining: number | null;
  usedPercent: number | null;
  excluded: Array<{ account: string; reason: string }>;
}

export interface DashboardProjectionRow {
  account: string;
  label: string | null;
  eligible: boolean;
  reason: string | null;
  quality: string;
  sampleCount: number;
  burnRatePercentPerHour: number | null;
  usedPercent: number | null;
  remainingPercent: number | null;
  periodStart: string | null;
  resetAt: string | null;
  projectedExhaustionAt: string | null;
  exhaustsBeforeReset: boolean | null;
  pace: Record<string, unknown> | null;
}

export interface DashboardView {
  snapshotId: string;
  observedAt: string | null;
  timeframe: { key: DashboardTimeframe; from: string | null; to: string | null; bucketSeconds: number | null; bucketCount: number | null };
  pool: { total: number; eligible: number; excluded: number; active: number } | null;
  accounts: { total: number; serving: number; active: number; attention: number; states: Record<string, number>; quality: SourceQuality };
  requests: {
    total: number | null; lastHour: number | null; success: number | null; failed: number | null;
    cancelled: number | null; attempts: number | null; errorRate: number | null;
    topError: { class: string; count: number } | null;
    latency: { count: number; missingCount: number; averageMs: number | null; p50Ms: number | null; p95Ms: number | null } | null;
    quality: SourceQuality;
  };
  tokens: { input: number | null; output: number | null; reasoning: number | null; cached: number | null; total: number | null; quality: SourceQuality };
  sessions: { active: number | null; total: number | null; activityTtlSeconds: number | null; quality: SourceQuality };
  trends: { requests: TrendPointView[]; tokens: TrendPointView[]; errorRate: TrendPointView[]; latency: TrendPointView[] };
  comparison: {
    canCompare: boolean; earliestRetainedAt: string | null;
    requests: ComparisonPairView; tokens: ComparisonPairView; errors: ComparisonPairView; latency: ComparisonPairView;
  };
  quota: {
    accounts: DashboardQuotaAccount[];
    aggregate: { groups: DashboardQuotaGroup[]; excludedAccounts: Array<{ account: string; reason: string }> };
    quality: SourceQuality;
  };
  projections: {
    prerequisites: { satisfied: boolean; missing: Array<{ account: string; reason: string }> };
    accounts: DashboardProjectionRow[];
    depletion: { account: string; label: string | null; burnRatePercentPerHour: number | null; projectedExhaustionAt: string | null; exhaustsBeforeReset: boolean | null; resetAt: string | null; quality: string } | null;
    pace: Record<string, unknown> | null;
    quality: SourceQuality;
  };
  unavailable: Array<{ field: string; reason: string; requiredEvidence: string }>;
}

export interface AccountProfile {
  planClass: string | null;
  profileSource?: string | null;
  planSource?: string | null;
  capabilities: string[];
  capabilitiesSource?: string | null;
  quality: string;
  freshness: string;
  observedAt: string | null;
  freshUntil?: string | null;
  authorizedAt: string | null;
  refreshedAt: string | null;
  lastErrorClass: string | null;
}

export interface AccountScheduling {
  eligible: boolean;
  reasons: string[];
  priority: number;
  configuredWeight: number;
  effectiveWeight: number;
  capacityClass: string;
  capacityQuality: string;
  capacityFreshness: string;
  capacityTreatment: string;
  active: number;
  limit: number | null;
  schedulerHealth: { state: string; cooldownUntil: string | null; probeInFlight: boolean } | null;
}

export interface AccountView {
  id: string;
  label: string | null;
  state: string;
  authorization: string;
  health: string;
  /** R2 plan fallback: OAuth id-token plan claim, else latest observed subscription tier. */
  plan: string | null;
  planQuality: string;
  priority: number;
  weight: number;
  revision: string;
  credentialPresent: boolean;
  quota: SourceQuality;
  usage: { totals: Record<string, number | null>; observationCount: number; qualities: string[]; freshness: string[] } | null;
  capacity: { capacityClass: string; quality: string; freshness: string; observedAt: string | null; source: string; resetAt: string | null } | null;
  profile: AccountProfile | null;
  scheduling: AccountScheduling | null;
  updatedAt: string | null;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
  snapshotId: string;
  total?: number | null;
}

/** One token category on a request row. `value: null` means never observed (not zero);
 * `complete: false` means at least one observation is missing its count. */
export interface RequestTokenCell {
  value: number | null;
  complete: boolean;
}

export interface RequestAccountRef {
  pseudonym: string;
  label: string | null;
  /** Provider-scoped plan label; null means the upstream carried no plan claim (renders unknown). */
  plan: string | null;
  planQuality: string;
}

export interface RequestItem {
  id: string;
  turnId: string | null;
  routeClass: string;
  state: string;
  receivedAt: string;
  account: RequestAccountRef | null;
  accountCount: number;
  model: string | null;
  modelCount: number;
  attemptCount: number;
  durationMs: number | null;
  failureClass: string | null;
  tokens: {
    input: RequestTokenCell;
    output: RequestTokenCell;
    reasoning: RequestTokenCell;
    cached: RequestTokenCell;
    total: RequestTokenCell;
  };
}

export interface AttemptView {
  id: string;
  ordinal: number;
  state: string;
  account: string | null;
  failureClass: string | null;
  outputBoundary: string;
  sideEffectState: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface TimelineEventView {
  id: string;
  type: string;
  sequence: number;
  occurredAt: string;
  causalEventId: string | null;
}

export interface RequestDetail extends RequestItem {
  attempts: AttemptView[];
  timeline: TimelineEventView[];
  timelineCompleteness: 'complete' | 'retention-gap';
}

export interface SessionItem {
  id: string;
  parentId: string | null;
  state: string;
  contextQuality: string;
  ownershipQuality: string;
  version: number;
  updatedAt: string;
}

export interface SessionDetail extends SessionItem {
  binding: { account: string; state: string; version: number } | null;
  turns: Array<{ id: string; operation: string; state: string; contextQuality: string; createdAt: string; updatedAt: string }>;
  recoveries: Array<{ turnId: string; previousState: string; recoveredState: string; reason: string; recoveredAt: string }>;
  usage: Array<{ observationId: string; linkedAt: string }>;
  migrations: Array<{ migrationId: string; linkedAt: string }>;
}

export interface MigrationItem {
  id: string;
  conversationId: string | null;
  turnId: string | null;
  sourceAccount: string;
  targetAccount: string | null;
  state: string;
  reason: string;
  contextQuality: string;
  ownershipQuality: string;
  attemptCount: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MigrationDetail extends MigrationItem {
  history: Array<{ from: string; to: string; reason: string; attemptCount: number; sequence: number; occurredAt: string }>;
}

export interface UsageSeriesValue {
  value: number | null;
  unit: string;
  knownCount: number;
  unknownCount: number;
  quality: string;
  freshness: string;
}

export interface UsageAnalytics {
  groupBy: string[];
  series: Array<{ dimensions: Record<string, string | null>; values: Record<string, UsageSeriesValue> }>;
  observationCount: number;
  quality: string;
  freshness: string;
}

export interface UsageObservation {
  id: string;
  account: string;
  sessionId: string | null;
  requestId: string | null;
  attemptId: string | null;
  model: string | null;
  category: string;
  value: number | null;
  unit: string;
  source: string;
  quality: string;
  freshness: string;
  observedAt: string;
}

export interface QuotaObservation {
  id: string;
  account: string;
  sessionId: string | null;
  model: string | null;
  scope: string;
  metric: string;
  value: number | null;
  unit: string;
  source: string;
  quality: string;
  freshness: string;
  capacityClass: string;
  observedAt: string;
  freshUntil: string | null;
  resetAt: string | null;
}

export interface QuotaHistoryPage extends Page<QuotaObservation> {
  quality?: string;
  freshness?: string;
}

/* M11-T07 — historical Usage Report (grok-pool-historical-report/v1). Token categories stay
 * nullable: an observed-only-unknown category is null, an unobserved one is a known zero.
 * `cost` is permanently null — Grok exposes no accepted cost source and it is never inferred. */
export interface ReportTokens { input: number | null; output: number | null; reasoning: number | null; cached: number | null; total: number | null }
export interface ReportRequests { total: number; success: number; failed: number; cancelled: number; attempts: number; errorRate: number | null; lastHour: number | null }
export interface ReportLatency { count: number; missingCount: number; averageMs: number | null; p50Ms: number | null; p95Ms: number | null }
export interface ReportBucketRow { from: string; to: string; partial: boolean; requests: number; attempts: number; success: number; failed: number; cancelled: number; errorRate: number | null; averageLatencyMs: number | null; tokens: ReportTokens }
export interface ReportDistributionRow { key: string; requests: number; share: number | null; tokens: ReportTokens | null; success: number | null; failed: number | null }
export interface ReportDistribution {
  metric: string;
  denominator: number;
  rows: ReportDistributionRow[];
  other: ReportDistributionRow | null;
  unattributed: (ReportDistributionRow & { reason: string | null }) | null;
  truncated: boolean;
  groups: number;
}

export interface HistoricalReport {
  contractVersion: string;
  preset: '1d' | '7d' | '30d' | null;
  range: { from: string; to: string };
  timezone: string;
  bucket: { mode: string; seconds: number; count: number; partial: string };
  summary: {
    requests: ReportRequests;
    topError: { class: string; count: number } | null;
    latency: ReportLatency | null;
    tokens: ReportTokens;
    accountsActive: { count: number; definition: { rule: string } };
  };
  series: ReportBucketRow[];
  distributions: { byAccount: ReportDistribution; byModel: ReportDistribution; bySession: ReportDistribution; byRouteClass: ReportDistribution };
  comparison: {
    canCompare: boolean;
    earliestRetainedAt: string | null;
    previous: { requests: ReportRequests; latency: ReportLatency | null; tokens: ReportTokens } | null;
  };
  coverage: { earliestRetainedAt: string | null; truncated: boolean; coveredFrom: string; definition: string };
  sourceQuality: { requests: string; attempts: string; tokens: string; latency: string; accountsActive: string; cost: string };
  cost: null;
  snapshotAt: string;
}

export interface AuditItem {
  auditId: string;
  actorType: string;
  action: string;
  targetType: string;
  targetPseudonym: string;
  observedAt: string;
  detail: Record<string, unknown>;
}

export interface SettingItem {
  name: string;
  type: string;
  source: 'stored' | 'default';
  restartRequired: boolean;
  writeOnly: boolean;
  value?: number | string | null;
  configured?: boolean;
}

export interface SettingsView {
  revision: number;
  items: SettingItem[];
}

export interface BackupItem {
  kind: 'backup';
  backupId: string;
  status: string;
  createdAt: string;
  schemaVersion: string;
  bytes: number;
  protectedRecordCount: number;
  download: { available: boolean; mediaType: string; filename: string };
}

export interface RestoreView {
  kind?: string;
  restoreId: string;
  backupId?: string;
  status: string;
  effect?: string;
  schemaVersion?: string;
  createdAt?: string;
  expiresAt?: string;
  updatedAt?: string;
  phase?: string;
  handoffId?: string;
  reasonCode?: string;
  recovered?: boolean;
  confirmation?: string;
  auditId?: string;
}

export interface DiagnosticsView {
  contractVersion: string;
  generatedAt: string;
  compatibility: { apiVersion: string; schemaVersion: string; productVersion: string; protocolVersion?: string; status: string; conditional?: string[] };
  health: HealthView;
  readiness: ReadinessView;
  observability: Record<string, unknown>;
  settingsRevision: number;
}

export interface LiveEvent {
  cursor: string;
  sequence: number;
  type: string;
  occurredAt: string;
  eventId: string | null;
  accountPseudonym: string | null;
  correlation: { requestId?: string | null; turnId?: string | null; attemptId?: string | null; conversationId?: string | null } | null;
  data: Record<string, unknown>;
}

export interface OAuthWorkflow {
  workflowId: string;
  status: string;
  launchUrl: string | null;
  expiresAt: string | null;
  accountId?: string | null;
  /** Set once the operator projection reports completion — links to the joined account. */
  finalAccount?: string | null;
  /** Typed failure class from the operator projection (denied/expired/failed). */
  errorClass?: string | null;
  /** True when completeAuthorization matched an already-pooled identity. */
  deduplicated?: boolean;
}

export interface OperationResult {
  operationId?: string;
  status?: string;
  domainStatus?: string;
  auditId?: string;
  replayed?: boolean;
  [key: string]: unknown;
}

export interface FetchOutcome<T> {
  data: T;
  simulated: boolean;
}

/* ---------------- M10-T06 operator projections (M11-T06) ---------------- */

export type AdministrativeState = 'enabled' | 'disabled' | 'draining' | 'removed';
export type AuthorizationState = 'unknown' | 'authorized' | 'refreshing' | 'reauthorization-required' | 'invalid' | 'revoked';
export type SchedulerState = 'healthy' | 'cooldown' | 'circuit-open' | 'half-open' | 'unknown';
export type HealthState = 'unknown' | 'healthy' | 'degraded' | 'cooldown' | 'unavailable';
export type OperatorCapacityClass =
  | 'available' | 'quota-exhausted' | 'rate-limit-or-exhaustion' | 'concurrency-limited'
  | 'authorization-invalid' | 'plan-restricted' | 'upstream-overload' | 'unknown';

export interface OperatorPlan {
  class: string | null;
  source: string;
  quality: Quality;
  freshness: 'fresh' | 'stale' | 'unknown';
  observedAt: string | null;
}

/** Typed operator list row (GET /operator/accounts) — M10-T06 contract. */
export interface OperatorAccountRow {
  id: string;
  label: string | null;
  administrativeState: AdministrativeState;
  authorizationState: AuthorizationState;
  schedulerState: SchedulerState;
  healthState: HealthState;
  capacityClass: OperatorCapacityClass;
  load: { active: number; limit: number | null };
  priority: number;
  weight: number;
  plan: OperatorPlan;
  attentionReason: string | null;
  revision: string;
  updatedAt: string;
  observedAt: string;
}

export interface OperatorQuotaWindow {
  metric: string;
  scope: string;
  model: string | null;
  value: number | null;
  unit: string;
  source: string;
  quality: string;
  freshness: string;
  observedAt: string;
  freshUntil: string | null;
  resetAt: string | null;
  capacityClass: string;
}

export interface OperatorBinding {
  sessionId: string;
  state: 'active' | 'draining' | 'migration-pending' | 'released' | string;
  version: number;
  boundAt: string;
  updatedAt: string;
}

export interface OperatorFailure {
  attemptId: string;
  requestId: string;
  state: string;
  failureClass: string | null;
  occurredAt: string | null;
}

export interface OperatorRelatedLink {
  count: number;
  link: { path: string; query: Record<string, string> };
}

/** Typed operator account detail (GET /operator/accounts/{id}) — M10-T06 contract. */
export interface OperatorAccountDetail extends OperatorAccountRow {
  consistency: { version: string; mode: string; accountRevision: string; observedAt: string };
  profile: AccountProfile | null;
  capabilities: { values: string[]; source: string; quality: string; freshness: string; observedAt: string | null };
  authorization: {
    state: AuthorizationState;
    credentialPresent: boolean;
    authorizedAt: string | null;
    refreshedAt: string | null;
    freshUntil: string | null;
    accessTokenExpiresAt: string | null;
    tokenType: string | null;
    expiryQuality: string;
    lastErrorClass: string | null;
  };
  capacity: { capacityClass: OperatorCapacityClass; quality: string; freshness: string; observedAt: string | null; source: string; resetAt: string | null };
  quota: OperatorQuotaWindow[];
  tokens: { totals: Record<string, number | null>; observationCount: number; qualities: string[]; freshness: string[] };
  requests: { requests: number; attempts: number; failedAttempts: number };
  scheduling: {
    contractVersion: string;
    policyVersion: string;
    activePolicyVersion: string;
    activationSequence: number;
    eligible: boolean;
    reasons: string[];
    priority: number;
    configuredWeight: number;
    effectiveWeight: number;
    capacityClass: string;
    capacityQuality: string;
    capacityFreshness: string;
    capacityTreatment: string;
    active: number;
    limit: number | null;
    schedulerHealth: { state: string; cooldownUntil: string | null; probeInFlight: boolean; consecutiveFailures: number } | null;
    whyNotServing: string | null;
  };
  bindings: {
    preview: OperatorBinding[];
    previewLimit: number;
    total: number;
    truncated: boolean;
    counts: { active: number; draining: number; migrationPending: number; released: number; total: number };
  };
  recentFailures: { consecutive: number; items: OperatorFailure[] };
  related: { requests: OperatorRelatedLink; sessions: OperatorRelatedLink; usage: OperatorRelatedLink; audit: OperatorRelatedLink };
}

/** Typed operator OAuth workflow detail (GET /operator/oauth/authorizations/{id}); never carries tokens/codes/state. */
export interface OperatorAuthorization {
  workflowId: string;
  method: string;
  status: 'pending' | 'exchanging' | 'consumed' | 'denied' | 'expired' | 'failed' | 'cancelled' | string;
  revision: number;
  createdAt: string;
  expiresAt: string;
  completedAt: string | null;
  countdownSeconds: number | null;
  capabilities: { launchUrl: string | null; manualCodeEntry: boolean; callback: boolean };
  actions: Array<{ action: string; method: string; path: string }>;
  finalAccount: string | null;
  errorClass: string | null;
}
