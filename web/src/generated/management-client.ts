/* Generated from contracts/management-v1.openapi.json. Do not edit. */
export type SourceQuality = { "source": string; "quality": "authoritative" | "derived" | "estimated" | "unknown"; "freshness"?: "fresh" | "stale" | "missing" | "delayed" | "contradictory"; "observedAt": string | null };

export type Compatibility = { "apiVersion": "v1"; "schemaVersion": "1.0.0"; "productVersion": string; "status": "supported" | "conditional" | "blocked" | "incompatible"; "namespace": "/api/management/v1"; "capabilities": { "transport": "executable"; "domainApis": "pending" | "executable" } };

export type ProtectionToken = { "token": string; "expiresAt": string; "origin": string };

export type EndpointRegistry = { "contractVersion": "1.0.0"; "namespace": "/api/management/v1"; "generatedFrom": "contracts/management-v1.openapi.json"; "endpoints": ReadonlyArray<{ "method": "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; "route": string; "operationId": string; "backendOwners": ReadonlyArray<string>; "m11Consumers": ReadonlyArray<string>; "implementationTask": string | null }> };

export type TransportHealth = { "status": "healthy" | "degraded"; "ready": boolean; "transport": "ready"; "activeRequests": number };

export type PageMetadata = { "snapshotId": string; "nextCursor": string | null; "limit": number; "sort": string; "total"?: number | null };

export type Health = { "status": "healthy" | "degraded" | "blocked" | "unavailable" | "incompatible"; "ready": boolean; "dependencies": ReadonlyArray<{  }> };

export type Dashboard = { "snapshotId": string; "accounts": {  }; "requests": {  }; "sessions": {  }; "capacity": SourceQuality };

export type CliConnection = { "contractVersion": string; "modelGateway": { "available": boolean; "origin": string | null; "chatCompletionsBaseUrl": string | null }; "recommendedEnv": { "name": "GROK_CLI_CHAT_PROXY_BASE_URL"; "value": string | null; "line": string | null } };

export type Account = { "id": string; "label": string | null; "state": string; "health": string; "quota": SourceQuality; "revision": string };

export type AccountPage = { "items": ReadonlyArray<Account>; "nextCursor"?: string | null; "snapshotId": string };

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
} as const;

export class ManagementApiError extends Error {
  constructor(public readonly problem: Problem) { super(problem.title); this.name = 'ManagementApiError'; }
}

export class GeneratedManagementClient {
  constructor(private readonly base = '/api/management/v1', private readonly fetchImpl: typeof fetch = fetch) {}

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
