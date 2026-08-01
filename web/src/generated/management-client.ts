/* Generated from contracts/management-v1.openapi.json. Do not edit. */
export type SourceQuality = { "source": string; "quality": "authoritative" | "derived" | "estimated" | "unknown"; "freshness"?: "fresh" | "stale" | "missing" | "delayed" | "contradictory"; "observedAt": string | null };

export type Compatibility = { "apiVersion": "v1"; "schemaVersion": "1.0.0"; "productVersion": string; "status": "supported" | "conditional" | "blocked" | "incompatible"; "namespace": "/api/management/v1"; "capabilities": { "transport": "executable"; "domainApis": "pending" | "executable" } };

export type ProtectionToken = { "token": string; "expiresAt": string; "origin": string };

export type EndpointRegistry = { "contractVersion": "1.0.0"; "namespace": "/api/management/v1"; "generatedFrom": "contracts/management-v1.openapi.json"; "endpoints": ReadonlyArray<{ "method": "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; "route": string; "operationId": string; "backendOwners": ReadonlyArray<string>; "m11Consumers": ReadonlyArray<string>; "implementationTask": string | null }> };

export type TransportHealth = { "status": "healthy" | "degraded"; "ready": boolean; "transport": "ready"; "activeRequests": number };

export type PageMetadata = { "snapshotId": string; "nextCursor": string | null; "limit": number; "sort": string; "total"?: number | null };

export type Health = { "status": "healthy" | "degraded" | "blocked" | "unavailable" | "incompatible"; "ready": boolean; "dependencies": ReadonlyArray<{  }> };

export type MetricCell = { "value": number | null; "unit": string | null; "source": string; "quality": "authoritative" | "derived" | "estimated" | "unknown"; "freshness": "fresh" | "stale" | "missing" | "delayed" | "contradictory"; "observedAt": string | null } | null;

export type TrendPoint = { "from": string; "to": string; "value": number | null };

export type ComparisonPair = { "current": number | null; "previous": number | null };

export type DashboardLatency = { "count": number; "missingCount": number; "averageMs": number | null; "p50Ms": number | null; "p95Ms": number | null } | null;

export type QuotaWindowView = { "periodKind": string | null; "periodStart": string | null; "resetAt": string | null; "observationCount": number; "limit": MetricCell; "used": MetricCell; "usedPercent": MetricCell; "remaining": MetricCell } | null;

export type DashboardQuotaAccount = { "account": string; "label": string | null; "plan": string | null; "planQuality": "authoritative" | "derived" | "estimated" | "unknown"; "state": string; "windows": ReadonlyArray<QuotaWindowView>; "currentWindow": QuotaWindowView; "reason": string | null };

export type DashboardProjectionRow = { "account": string; "label": string | null; "eligible": boolean; "reason": string | null; "quality": "authoritative" | "derived" | "estimated" | "unknown"; "sampleCount": number; "prerequisites": {  } | null; "burnRatePercentPerHour": number | null; "usedPercent": number | null; "remainingPercent": number | null; "periodStart": string | null; "resetAt": string | null; "projectedExhaustionAt": string | null; "exhaustsBeforeReset": boolean | null; "pace": {  } | null };

export type DashboardUnavailable = { "field": string; "reason": string; "requiredEvidence": string };

export type Dashboard = { "contractVersion": "grok-pool-dashboard-snapshot/v1"; "snapshotId": string; "observedAt": string; "timeframe": { "key": "1d" | "7d" | "30d"; "from": string | null; "to": string | null; "bucketSeconds": number | null; "bucketCount": number | null }; "pool": {  }; "runtime": {  } | null; "accounts": { "total": number; "serving": number; "active": number; "attention": number; "states": { [key: string]: number }; "quality": SourceQuality }; "requests": { "total": number | null; "lastHour": number | null; "success": number | null; "failed": number | null; "cancelled": number | null; "attempts": number | null; "errorRate": number | null; "topError": { "class": string; "count": number } | null; "latency": DashboardLatency; "quality": SourceQuality }; "tokens": { "input": number | null; "output": number | null; "reasoning": number | null; "cached": number | null; "total": number | null; "quality": SourceQuality }; "sessions": { "active": number | null; "total": number | null; "activityTtlSeconds": number | null; "definition": {  } | null; "quality": SourceQuality }; "trends": { "requests": ReadonlyArray<TrendPoint>; "tokens": ReadonlyArray<TrendPoint>; "errorRate": ReadonlyArray<TrendPoint>; "latency": ReadonlyArray<TrendPoint> }; "comparison": { "canCompare": boolean; "earliestRetainedAt": string | null; "requests": ComparisonPair; "tokens": ComparisonPair; "errors": ComparisonPair; "latency": ComparisonPair }; "quota": { "accounts": ReadonlyArray<DashboardQuotaAccount>; "aggregate": { "groups": ReadonlyArray<{ "periodKind": string | null; "unit": string | null; "accountsIncluded": number; "limit": number | null; "used": number | null; "remaining": number | null; "usedPercent": number | null; "excluded": ReadonlyArray<{ "account": string; "reason": string }> }>; "excludedAccounts": ReadonlyArray<{ "account": string; "reason": string }> }; "quality": SourceQuality }; "projections": { "prerequisites": { "satisfied": boolean; "missing": ReadonlyArray<{ "account": string; "reason": string }> }; "accounts": ReadonlyArray<DashboardProjectionRow>; "depletion": { "account": string; "label": string | null; "burnRatePercentPerHour": number | null; "projectedExhaustionAt": string | null; "exhaustsBeforeReset": boolean | null; "resetAt": string | null; "quality": "authoritative" | "derived" | "estimated" | "unknown" } | null; "pace": {  } | null; "quality": SourceQuality }; "unavailable": ReadonlyArray<DashboardUnavailable> };

export type ReportTokens = { "input": number | null; "output": number | null; "reasoning": number | null; "cached": number | null; "total": number | null };

export type ReportRequests = { "total": number; "success": number; "failed": number; "cancelled": number; "attempts": number; "errorRate": number | null; "lastHour": number | null };

export type ReportLatency = { "count": number; "missingCount": number; "averageMs": number | null; "p50Ms": number | null; "p95Ms": number | null } | null;

export type ReportTopError = { "class": string; "count": number } | null;

export type ReportBucketRow = { "from": string; "to": string; "partial"?: boolean; "requests": number; "attempts": number; "success": number; "failed": number; "cancelled": number; "errorRate": number | null; "averageLatencyMs": number | null; "tokens": ReportTokens };

export type ReportWindowAggregate = { "window": { "from": string; "to": string; "bucketSeconds": number; "bucketCount": number }; "requests": ReportRequests; "topError": ReportTopError; "latency": ReportLatency; "tokens": ReportTokens; "buckets": ReadonlyArray<ReportBucketRow> } | null;

export type ReportDistribution = { "metric": string; "denominator": number; "rows": ReadonlyArray<{  }>; "other": {  } | null; "unattributed": {  } | null; "truncated": boolean; "groups": number };

export type HistoricalReport = { "contractVersion": "grok-pool-historical-report/v1"; "preset": "1d" | "7d" | "30d" | null; "range": { "from": string; "to": string }; "timezone": "UTC"; "bucket": { "mode": "hour" | "six-hour" | "day"; "seconds": number; "count": number; "alignment": "UTC"; "halfOpen": boolean; "partial": string }; "summary": { "requests": ReportRequests; "topError": ReportTopError; "latency": ReportLatency; "tokens": ReportTokens; "accountsActive": { "count": number; "definition": { "rule": string } } }; "series": ReadonlyArray<ReportBucketRow>; "distributions": { "byAccount": ReportDistribution; "byModel": ReportDistribution; "bySession": ReportDistribution; "byRouteClass": ReportDistribution }; "comparison": { "canCompare": boolean; "earliestRetainedAt": string | null; "previous": ReportWindowAggregate }; "coverage": { "earliestRetainedAt": string | null; "truncated": boolean; "coveredFrom": string; "definition": string }; "sourceQuality": { "requests": string; "attempts": string; "tokens": string; "latency": string; "accountsActive": string; "cost": string }; "cost": null; "snapshotAt": string };

export type CliConnection = { "contractVersion": string; "modelGateway": { "available": boolean; "origin": string | null; "chatCompletionsBaseUrl": string | null }; "recommendedEnv": { "name": "GROK_CLI_CHAT_PROXY_BASE_URL"; "value": string | null; "line": string | null } };

export type Account = { "id": string; "label": string | null; "state": string; "health": string; "quota": SourceQuality; "revision": string };

export type AccountPage = { "items": ReadonlyArray<Account>; "nextCursor"?: string | null; "snapshotId": string };

export type OperatorAccountRow = { "id": string; "label": string | null; "administrativeState": "enabled" | "disabled" | "draining" | "removed"; "authorizationState": "unknown" | "authorized" | "refreshing" | "reauthorization-required" | "invalid" | "revoked"; "schedulerState": "healthy" | "cooldown" | "circuit-open" | "half-open" | "unknown"; "healthState": "unknown" | "healthy" | "degraded" | "cooldown" | "unavailable"; "capacityClass": "available" | "quota-exhausted" | "rate-limit-or-exhaustion" | "concurrency-limited" | "authorization-invalid" | "plan-restricted" | "upstream-overload" | "unknown"; "load": { "active": number; "limit": number | null }; "priority": number; "weight": number; "plan": { "class": string | null; "source": string; "quality": "authoritative" | "derived" | "estimated" | "unknown"; "freshness": "fresh" | "stale" | "unknown"; "observedAt": string | null }; "attentionReason": string | null; "revision": string; "updatedAt": string; "observedAt": string };

export type OperatorAccountPage = { "contractVersion": string; "snapshotId": string; "items": ReadonlyArray<OperatorAccountRow>; "nextCursor": string | null; "total": number; "observedAt": string };

export type OperatorQuotaWindow = { "metric": string; "scope": "account" | "model" | "conversation" | "request" | "unknown"; "model": string | null; "value": number | null; "unit": string; "source": string; "quality": "authoritative" | "derived" | "estimated" | "unknown"; "freshness": "fresh" | "stale" | "unknown"; "observedAt": string; "freshUntil": string | null; "resetAt": string | null; "capacityClass": "available" | "quota-exhausted" | "rate-limit-or-exhaustion" | "concurrency-limited" | "authorization-invalid" | "plan-restricted" | "upstream-overload" | "unknown" };

export type OperatorBinding = { "sessionId": string; "state": "active" | "draining" | "migration-pending" | "released"; "version": number; "boundAt": string; "updatedAt": string };

export type OperatorFailure = { "attemptId": string; "requestId": string; "state": "started" | "completed" | "failed" | "cancelled" | "disconnected"; "failureClass": string | null; "occurredAt": string | null };

export type OperatorRelatedLink = { "count": number; "link": { "path": string; "query": { [key: string]: string } } };

export type OperatorAccountDetail = { "contractVersion": string; "id": string; "label": string | null; "administrativeState": "enabled" | "disabled" | "draining" | "removed"; "authorizationState": "unknown" | "authorized" | "refreshing" | "reauthorization-required" | "invalid" | "revoked"; "schedulerState": "healthy" | "cooldown" | "circuit-open" | "half-open" | "unknown"; "healthState": "unknown" | "healthy" | "degraded" | "cooldown" | "unavailable"; "capacityClass": "available" | "quota-exhausted" | "rate-limit-or-exhaustion" | "concurrency-limited" | "authorization-invalid" | "plan-restricted" | "upstream-overload" | "unknown"; "load": { "active": number; "limit": number | null }; "priority": number; "weight": number; "plan": { "class": string | null; "source": string; "quality": "authoritative" | "derived" | "estimated" | "unknown"; "freshness": "fresh" | "stale" | "unknown"; "observedAt": string | null }; "attentionReason": string | null; "revision": string; "updatedAt": string; "observedAt": string; "consistency": { "version": "owner-read-snapshot/v1"; "mode": "sqlite-read-snapshot-plus-post-snapshot-credential-metadata"; "accountRevision": string; "observedAt": string }; "profile": { "planClass": string | null; "profileSource": string; "planSource": string; "capabilities": ReadonlyArray<string>; "capabilitiesSource": string; "quality": "authoritative" | "derived" | "estimated" | "unknown"; "freshness": "fresh" | "stale" | "unknown"; "observedAt": string; "freshUntil": string | null } | null; "capabilities": { "values": ReadonlyArray<string>; "source": string; "quality": "authoritative" | "derived" | "estimated" | "unknown"; "freshness": "fresh" | "stale" | "unknown"; "observedAt": string | null }; "authorization": { "state": "unknown" | "authorized" | "refreshing" | "reauthorization-required" | "invalid" | "revoked"; "credentialPresent": boolean; "authorizedAt": string | null; "refreshedAt": string | null; "freshUntil": string | null; "accessTokenExpiresAt": string | null; "tokenType": string | null; "expiryQuality": "authoritative" | "unknown" | "unavailable"; "lastErrorClass": string | null }; "capacity": { "capacityClass": "available" | "quota-exhausted" | "rate-limit-or-exhaustion" | "concurrency-limited" | "authorization-invalid" | "plan-restricted" | "upstream-overload" | "unknown"; "quality": "authoritative" | "derived" | "estimated" | "unknown"; "freshness": "fresh" | "stale" | "unknown"; "observedAt": string | null; "source": string; "resetAt": string | null }; "quota": ReadonlyArray<OperatorQuotaWindow>; "tokens": { "totals": { [key: string]: number | null }; "observationCount": number; "qualities": ReadonlyArray<string>; "freshness": ReadonlyArray<string> }; "requests": { "requests": number; "attempts": number; "failedAttempts": number }; "scheduling": { "contractVersion": "grok-pool-scheduler-query/v1"; "policyVersion": string; "activePolicyVersion": string; "activationSequence": number; "eligible": boolean; "reasons": ReadonlyArray<string>; "priority": number; "configuredWeight": number; "effectiveWeight": number; "capacityClass": string; "capacityQuality": string; "capacityFreshness": string; "capacityTreatment": string; "active": number; "limit": number | null; "schedulerHealth": { "state": "healthy" | "cooldown" | "circuit-open" | "half-open"; "cooldownUntil": string | null; "probeInFlight": boolean; "consecutiveFailures": number } | null; "whyNotServing": string | null }; "bindings": { "preview": ReadonlyArray<OperatorBinding>; "previewLimit": number; "total": number; "truncated": boolean; "counts": { "active": number; "draining": number; "migrationPending": number; "released": number; "total": number } }; "recentFailures": { "consecutive": number; "items": ReadonlyArray<OperatorFailure> }; "related": { "requests": OperatorRelatedLink; "sessions": OperatorRelatedLink; "usage": OperatorRelatedLink; "audit": OperatorRelatedLink } };

export type OperatorAuthorization = { "contractVersion": string; "workflowId": string; "method": "authorization-code-pkce"; "status": "pending" | "exchanging" | "consumed" | "denied" | "expired" | "failed" | "cancelled"; "revision": number; "createdAt": string; "expiresAt": string; "completedAt": string | null; "countdownSeconds": number | null; "capabilities": { "launchUrl": string | null; "manualCodeEntry": boolean; "callback": boolean }; "actions": ReadonlyArray<{ "action": string; "method": string; "path": string }>; "finalAccount": string | null; "errorClass": string | null };

export type GenericPage = { "items": ReadonlyArray<unknown>; "nextCursor"?: string | null; "snapshotId": string };

export type Operation = { "operationId": string; "status": "pending" | "running" | "succeeded" | "failed" | "recoverable"; "auditId": string };

export type Problem = { "type": string; "title": string; "status": number; "code": string; "correlationId": string; "retryable": boolean; "fields"?: ReadonlyArray<{ "path": string; "code": string; "expected"?: string }>; "details"?: { "limit"?: number; "implementationTask"?: string; "allowed"?: ReadonlyArray<string> } };

export type ManagementEvent = { "version": "v1"; "cursor": string; "sequence": number; "type": string; "occurredAt": string; "resource": {  } };

export interface ManagementOperationMap {
  "listAccounts": { response: AccountPage; body: never };
  "removeAccount": { response: Operation; body: never };
  "getAccount": { response: Account; body: never };
  "updateAccount": { response: Account; body: { "operation"?: "enable" | "disable" | "drain" | "set-label" | "set-priority" | "set-weight"; "state"?: "enabled" | "disabled" | "draining"; "label"?: string | null; "priority"?: number; "weight"?: number } };
  "reauthorizeAccount": { response: Operation; body: {  } };
  "refreshAccountAuthorization": { response: Operation; body: {  } };
  "listAuditEvents": { response: {  }; body: never };
  "exportAuditEvents": { response: string; body: never };
  "listBackups": { response: {  }; body: never };
  "createBackup": { response: {  }; body: {  } };
  "getBackupStatus": { response: {  }; body: never };
  "getCliConnection": { response: CliConnection; body: never };
  "getCompatibility": { response: Compatibility; body: never };
  "getDashboard": { response: Dashboard; body: never };
  "getDiagnostics": { response: {  }; body: never };
  "downloadDiagnostics": { response: string; body: never };
  "subscribeEvents": { response: ManagementEvent; body: never };
  "getHealth": { response: Health; body: never };
  "listMigrations": { response: GenericPage; body: never };
  "getMigration": { response: {  }; body: never };
  "recoverMigration": { response: {  }; body: {  } };
  "startAuthorization": { response: Operation; body: { "returnPath"?: string } };
  "cancelAuthorization": { response: Operation; body: never };
  "getAuthorizationStatus": { response: {  }; body: never };
  "launchAuthorization": { response: unknown; body: never };
  "completeAuthorization": { response: Operation; body: {  } };
  "getOpenApi": { response: {  }; body: never };
  "listOperatorAccounts": { response: OperatorAccountPage; body: never };
  "getOperatorAccount": { response: OperatorAccountDetail; body: never };
  "getOperatorAuthorization": { response: OperatorAuthorization; body: never };
  "getPool": { response: {  }; body: never };
  "getProtection": { response: ProtectionToken; body: never };
  "getQuotaHistory": { response: {  }; body: never };
  "getReadiness": { response: {  }; body: never };
  "getEndpointRegistry": { response: EndpointRegistry; body: never };
  "listRequests": { response: GenericPage; body: never };
  "getRequest": { response: {  }; body: never };
  "getRequestTimeline": { response: {  }; body: never };
  "exportRequests": { response: string; body: never };
  "confirmRestore": { response: {  }; body: {  } };
  "getRestoreStatus": { response: {  }; body: never };
  "preflightRestore": { response: {  }; body: {  } };
  "listSessions": { response: GenericPage; body: never };
  "getSession": { response: {  }; body: never };
  "getSettings": { response: {  }; body: never };
  "updateSettings": { response: {  }; body: {  } };
  "getTransportHealth": { response: TransportHealth; body: never };
  "getUsage": { response: GenericPage; body: never };
  "getUsageAnalytics": { response: {  }; body: never };
  "getHistoricalReport": { response: HistoricalReport; body: never };
}

export type ManagementOperationId = keyof ManagementOperationMap;
export type ManagementMutationControls = { origin?: never; requestToken: string; ifMatch: string; idempotencyKey: string; actor?: string };
export type ManagementRequestInput<K extends ManagementOperationId> = {
  path?: Readonly<Record<string, string>>;
  query?: Readonly<Record<string, string | number | boolean | null | undefined>>;
  body?: ManagementOperationMap[K]['body'];
  signal?: AbortSignal;
} & (K extends "removeAccount" | "updateAccount" | "reauthorizeAccount" | "refreshAccountAuthorization" | "createBackup" | "recoverMigration" | "startAuthorization" | "cancelAuthorization" | "completeAuthorization" | "confirmRestore" | "preflightRestore" | "updateSettings" ? ManagementMutationControls : {});

const operations = {
  "listAccounts": { method: "GET", route: "/accounts" },
  "removeAccount": { method: "DELETE", route: "/accounts/{accountId}" },
  "getAccount": { method: "GET", route: "/accounts/{accountId}" },
  "updateAccount": { method: "PATCH", route: "/accounts/{accountId}" },
  "reauthorizeAccount": { method: "POST", route: "/accounts/{accountId}/reauthorize" },
  "refreshAccountAuthorization": { method: "POST", route: "/accounts/{accountId}/refresh" },
  "listAuditEvents": { method: "GET", route: "/audit" },
  "exportAuditEvents": { method: "GET", route: "/audit/export" },
  "listBackups": { method: "GET", route: "/backups" },
  "createBackup": { method: "POST", route: "/backups" },
  "getBackupStatus": { method: "GET", route: "/backups/{backupId}" },
  "getCliConnection": { method: "GET", route: "/cli-connection" },
  "getCompatibility": { method: "GET", route: "/compatibility" },
  "getDashboard": { method: "GET", route: "/dashboard" },
  "getDiagnostics": { method: "GET", route: "/diagnostics" },
  "downloadDiagnostics": { method: "GET", route: "/diagnostics/download" },
  "subscribeEvents": { method: "GET", route: "/events" },
  "getHealth": { method: "GET", route: "/health" },
  "listMigrations": { method: "GET", route: "/migrations" },
  "getMigration": { method: "GET", route: "/migrations/{migrationId}" },
  "recoverMigration": { method: "POST", route: "/migrations/{migrationId}/recover" },
  "startAuthorization": { method: "POST", route: "/oauth/authorizations" },
  "cancelAuthorization": { method: "DELETE", route: "/oauth/authorizations/{authorizationId}" },
  "getAuthorizationStatus": { method: "GET", route: "/oauth/authorizations/{authorizationId}" },
  "launchAuthorization": { method: "GET", route: "/oauth/authorizations/{authorizationId}/launch" },
  "completeAuthorization": { method: "POST", route: "/oauth/callback" },
  "getOpenApi": { method: "GET", route: "/openapi.json" },
  "listOperatorAccounts": { method: "GET", route: "/operator/accounts" },
  "getOperatorAccount": { method: "GET", route: "/operator/accounts/{accountId}" },
  "getOperatorAuthorization": { method: "GET", route: "/operator/oauth/authorizations/{authorizationId}" },
  "getPool": { method: "GET", route: "/pool" },
  "getProtection": { method: "GET", route: "/protection" },
  "getQuotaHistory": { method: "GET", route: "/quota/history" },
  "getReadiness": { method: "GET", route: "/readiness" },
  "getEndpointRegistry": { method: "GET", route: "/registry" },
  "listRequests": { method: "GET", route: "/requests" },
  "getRequest": { method: "GET", route: "/requests/{requestId}" },
  "getRequestTimeline": { method: "GET", route: "/requests/{requestId}/timeline" },
  "exportRequests": { method: "GET", route: "/requests/export" },
  "confirmRestore": { method: "POST", route: "/restores" },
  "getRestoreStatus": { method: "GET", route: "/restores/{restoreId}" },
  "preflightRestore": { method: "POST", route: "/restores/preflight" },
  "listSessions": { method: "GET", route: "/sessions" },
  "getSession": { method: "GET", route: "/sessions/{sessionId}" },
  "getSettings": { method: "GET", route: "/settings" },
  "updateSettings": { method: "PATCH", route: "/settings" },
  "getTransportHealth": { method: "GET", route: "/transport/health" },
  "getUsage": { method: "GET", route: "/usage" },
  "getUsageAnalytics": { method: "GET", route: "/usage/analytics" },
  "getHistoricalReport": { method: "GET", route: "/usage/report" },
} as const;

export class ManagementApiError extends Error {
  public readonly problem: Problem;
  constructor(problem: Problem) { super(problem.title); this.name = 'ManagementApiError'; this.problem = problem; }
}

export class GeneratedManagementClient {
  private readonly base: string;
  private readonly fetchImpl: typeof fetch;
  constructor(base = '/api/management/v1', fetchImpl: typeof fetch = fetch) { this.base = base; this.fetchImpl = fetchImpl; }

  async request<K extends ManagementOperationId>(operationId: K, input: ManagementRequestInput<K> = {} as ManagementRequestInput<K>): Promise<ManagementOperationMap[K]['response']> {
    const operation = operations[operationId];
    let route: string = operation.route;
    for (const [name, value] of Object.entries(input.path ?? {})) route = route.replace(`{${name}}`, encodeURIComponent(value));
    if (/\{[^}]+\}/.test(route)) throw new TypeError('missing management path parameter');
    const url = new URL(`${this.base}${route}`, location.origin);
    for (const [name, value] of Object.entries(input.query ?? {})) if (value !== null && value !== undefined) url.searchParams.set(name, String(value));
    const headers = new Headers({ accept: 'application/json' });
    if ('requestToken' in input) {
      headers.set('content-type', 'application/json'); headers.set('x-management-request-token', input.requestToken);
      headers.set('if-match', input.ifMatch); headers.set('idempotency-key', input.idempotencyKey);
      if (input.actor) headers.set('x-management-actor', input.actor);
    }
    const response = await this.fetchImpl(url, { method: operation.method, headers, body: input.body === undefined ? undefined : JSON.stringify(input.body), signal: input.signal });
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    const isAttachment = response.headers.has('content-disposition');
    const isJson = contentType === 'application/json'
      || contentType.startsWith('application/json;')
      || contentType === 'application/problem+json'
      || contentType.startsWith('application/problem+json;');
    const body = isJson && !isAttachment ? await response.json() : await response.text();
    if (!response.ok) throw new ManagementApiError(body as Problem);
    return body as ManagementOperationMap[K]['response'];
  }
}
