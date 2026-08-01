import { ManagementError } from '../errors.mjs';

function query(url) {
  return Object.freeze(Object.fromEntries([...url.searchParams].map(([key, value]) => [key, value])));
}

function translate(error) {
  // A handler that already chose a typed management status (e.g. 503 for an unavailable
  // action service) keeps it; only untyped domain errors are classified by code here.
  if (error instanceof ManagementError) throw error;
  const status = error?.code === 'not-found' ? 404 : error?.code?.includes('conflict') ? 409 : error?.code?.includes('limit') ? 413 : 400;
  throw new ManagementError(error?.code ?? 'domain-query-failed', 'management query could not be completed', { status });
}

// M10-T07: the historical report accepts either a preset or a custom from/to (+bucket) range.
// Absent parameters stay null so HistoricalReportQuery owns every range rule — including the
// preset/custom conflict — and its typed codes surface unchanged through `translate`.
function reportQuery(url) {
  const read = name => (url.searchParams.has(name) ? url.searchParams.get(name) : null);
  return { preset: read('preset'), from: read('from'), to: read('to'), bucket: read('bucket') };
}

export function createT03ManagementHandlers({ requests, sessions, migrations, accounting, reports = null, migrationActions = null } = {}) {
  if (!requests || !sessions || !migrations || !accounting) throw new TypeError('T03 management query services are required');
  const invoke = operation => async context => {
    try { return await operation(context); } catch (error) { return translate(error); }
  };
  return Object.freeze({
    listRequests: invoke(({ url }) => ({ status: 200, body: requests.page(query(url)) })),
    getRequest: invoke(({ pathParameters }) => ({ status: 200, body: requests.detail(pathParameters.requestId) })),
    getRequestTimeline: invoke(({ pathParameters }) => ({ status: 200, body: { requestId: pathParameters.requestId, items: requests.detail(pathParameters.requestId).timeline } })),
    exportRequests: invoke(({ url }) => {
      const exported = requests.exportJsonl(query(url));
      return { status: 200, body: exported.body, rawBody: true, contentType: exported.contentType, headers: { 'content-disposition': 'attachment; filename="grok-pool-requests.jsonl"' } };
    }),
    listSessions: invoke(({ url }) => ({ status: 200, body: sessions.page(query(url)) })),
    getSession: invoke(({ pathParameters }) => ({ status: 200, body: sessions.detail(pathParameters.sessionId) })),
    listMigrations: invoke(({ url }) => ({ status: 200, body: migrations.page(query(url)) })),
    getMigration: invoke(({ pathParameters }) => ({ status: 200, body: migrations.detail(pathParameters.migrationId) })),
    recoverMigration: invoke(async ({ pathParameters, mutationContext }) => {
      if (!migrationActions?.recover) throw new ManagementError('endpoint-not-executable', 'migration recovery action is unavailable', { status: 503 });
      const result = await migrationActions.recover({ migrationId: pathParameters.migrationId, expectedRevision: mutationContext.precondition, idempotencyKey: mutationContext.idempotencyKey, actor: mutationContext.actor, correlationId: mutationContext.correlationId });
      return { status: 202, body: result };
    }),
    getUsage: invoke(({ url }) => ({ status: 200, body: accounting.page(query(url)) })),
    getUsageAnalytics: invoke(({ url }) => ({ status: 200, body: accounting.analytics(query(url)) })),
    getQuotaHistory: invoke(({ url }) => ({ status: 200, body: accounting.quotaHistory(query(url)) })),
    getHistoricalReport: invoke(({ url }) => {
      if (!reports) throw new ManagementError('endpoint-not-executable', 'the historical report service is unavailable', { status: 503 });
      try {
        return { status: 200, body: reports.report(reportQuery(url)) };
      } catch (error) {
        // Every HistoricalReportError is a malformed range request, so each keeps its own code
        // at 400. Without this the generic classifier reads `report-input-conflict` as a state
        // conflict and answers 409, which no client-side retry could ever resolve.
        if (error?.name !== 'HistoricalReportError') throw error;
        throw new ManagementError(error.code, error.message, { status: 400 });
      }
    }),
  });
}
