import { accountManagementContractVersion } from '../../accounts/management-service.mjs';
import { composeDashboardSnapshot, dashboardTimeframes, defaultDashboardTimeframe } from './t02-dashboard.mjs';

function version(value) {
  const match = /^revision-(\d+)$/.exec(String(value ?? ''));
  if (!match) { const error = new Error('account revision precondition is invalid'); error.code = 'invalid-precondition'; throw error; }
  return Number(match[1]);
}

function quality(value) {
  return {
    source: value?.source ?? 'unobserved', quality: value?.quality ?? 'unknown',
    freshness: value?.freshness === 'unknown' ? 'missing' : value?.freshness ?? 'missing', observedAt: value?.observedAt ?? null,
  };
}

function accountBody(account) {
  return {
    ...account, revision: `revision-${account.revision}`,
    quota: quality(account.capacity),
  };
}

function mutation(context) {
  return {
    expectedVersion: version(context.mutationContext?.precondition),
    idempotencyKey: context.mutationContext?.idempotencyKey,
    actor: context.mutationContext?.actor ?? 'operator',
  };
}

function operation(name, result, status = 'succeeded') {
  return { ...result, ...(result.status && result.status !== status ? { domainStatus: result.status } : {}), operationId: name, status, auditId: result.auditId };
}

export function createT02Handlers({ accountManagement, runtime = null, operationalQuery = null, accountingQuery = null, snapshotScope = operation => operation(), modelOrigin = null } = {}) {
  if (!accountManagement) throw new TypeError('account management service is required');
  const resolveModelOrigin = () => {
    const origin = typeof modelOrigin === 'function' ? modelOrigin() : modelOrigin;
    return typeof origin === 'string' && origin ? origin : null;
  };
  return Object.freeze({
    // M10-T05: one typed snapshot per call. The async runtime health probe happens before
    // the storage scope; every storage-backed section is then read inside one snapshot so
    // snapshotId binds account, operational and accounting state at one boundary.
    getDashboard: async context => {
      const timeframe = context?.url?.searchParams?.get('timeframe') ?? defaultDashboardTimeframe;
      if (!dashboardTimeframes.includes(timeframe)) {
        const error = new Error('dashboard timeframe must be one of 1d, 7d, 30d'); error.code = 'dashboard-timeframe-invalid'; throw error;
      }
      const runtimeHealth = await runtime?.checkHealth?.() ?? runtime?.status?.() ?? null;
      const body = snapshotScope(() => {
        const operational = operationalQuery?.summary?.({ timeframe }) ?? null;
        const dashboard = accountManagement.dashboard({ runtimeHealth, operational });
        const accounts = accountManagement.list({ limit: 1000 }).items;
        return composeDashboardSnapshot({ timeframe, dashboard, accounts, accountingQuery });
      });
      return { status: 200, body };
    },
    getPool: async () => ({ status: 200, body: accountManagement.dashboard({ runtimeHealth: await runtime?.checkHealth?.() ?? null }).pool }),
    getCliConnection: async () => {
      const origin = resolveModelOrigin();
      const chatCompletionsBaseUrl = origin ? `${origin}/v1` : null;
      return { status: 200, body: {
        contractVersion: accountManagementContractVersion,
        modelGateway: { available: Boolean(origin), origin, chatCompletionsBaseUrl },
        recommendedEnv: { name: 'GROK_CLI_CHAT_PROXY_BASE_URL', value: chatCompletionsBaseUrl, line: chatCompletionsBaseUrl ? `GROK_CLI_CHAT_PROXY_BASE_URL=${chatCompletionsBaseUrl}` : null },
      } };
    },
    listAccounts: async context => {
      const page = accountManagement.list({
        cursor: context.url.searchParams.get('cursor'), limit: Number(context.url.searchParams.get('limit') ?? 100),
        state: context.url.searchParams.get('state'), search: context.url.searchParams.get('search'), sort: context.url.searchParams.get('sort') ?? 'label',
      });
      return { status: 200, body: { ...page, items: page.items.map(accountBody) } };
    },
    getAccount: async context => ({ status: 200, body: accountBody(accountManagement.get(context.pathParameters.accountId)) }),
    listOperatorAccounts: async context => {
      const page = accountManagement.operatorList({
        cursor: context.url.searchParams.get('cursor'), limit: Number(context.url.searchParams.get('limit') ?? 100),
        state: context.url.searchParams.get('state'), search: context.url.searchParams.get('search'), sort: context.url.searchParams.get('sort') ?? 'label',
      });
      return { status: 200, body: page };
    },
    getOperatorAccount: async context => ({ status: 200, body: await accountManagement.operatorDetail(context.pathParameters.accountId) }),
    getOperatorAuthorization: async context => ({ status: 200, body: accountManagement.authorizationDetail(context.pathParameters.authorizationId) }),
    updateAccount: async context => {
      const requested = context.body?.operation ?? (context.body?.state ? context.body.state : context.body?.label !== undefined ? 'set-label' : context.body?.priority !== undefined ? 'set-priority' : context.body?.weight !== undefined ? 'set-weight' : null);
      const operationName = ({ enabled: 'enable', disabled: 'disable', draining: 'drain' })[requested] ?? requested;
      const value = requested === 'set-label' ? context.body.label : requested === 'set-priority' ? context.body.priority : requested === 'set-weight' ? context.body.weight : context.body?.value;
      const result = accountManagement.control(context.pathParameters.accountId, { operation: operationName, value, ...mutation(context) });
      return { status: 200, body: accountBody(result.account) };
    },
    removeAccount: async context => {
      const result = accountManagement.remove(context.pathParameters.accountId, mutation(context));
      return { status: 202, body: operation('removeAccount', result) };
    },
    startAuthorization: async context => {
      const result = await accountManagement.startAuthorization({ idempotencyKey: context.mutationContext.idempotencyKey, actor: context.mutationContext.actor });
      return { status: 201, body: operation('startAuthorization', result, 'pending') };
    },
    getAuthorizationStatus: async context => ({ status: 200, body: accountManagement.authorizationStatus(context.pathParameters.authorizationId) }),
    launchAuthorization: async context => {
      const result = accountManagement.consumeLaunch(context.pathParameters.authorizationId);
      return { status: 303, body: null, headers: { location: result.location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } };
    },
    completeAuthorization: async context => {
      const result = await accountManagement.callback({ state: context.body?.state, workflowId: context.body?.workflowId ?? null, code: context.body?.code ?? null, error: context.body?.error ?? null });
      return { status: 200, body: operation('completeAuthorization', { ...result, account: accountBody(result.account) }) };
    },
    cancelAuthorization: async context => {
      const result = accountManagement.cancelAuthorization(context.pathParameters.authorizationId, { actor: context.mutationContext?.actor });
      return { status: 200, body: operation('cancelAuthorization', result) };
    },
    reauthorizeAccount: async context => {
      const result = await accountManagement.reauthorizeAccount(context.pathParameters.accountId, { idempotencyKey: context.mutationContext.idempotencyKey, actor: context.mutationContext.actor });
      return { status: 201, body: operation('reauthorizeAccount', result, 'pending') };
    },
    refreshAccountAuthorization: async context => {
      const result = await accountManagement.refreshAccount(context.pathParameters.accountId, { actor: context.mutationContext.actor });
      return { status: 200, body: operation('refreshAccountAuthorization', { ...result, account: accountBody(result.account) }) };
    },
  });
}

export const t02OperationIds = Object.freeze([
  'getDashboard', 'getCliConnection', 'getPool', 'listAccounts', 'getAccount', 'updateAccount', 'removeAccount',
  'listOperatorAccounts', 'getOperatorAccount', 'getOperatorAuthorization',
  'startAuthorization', 'getAuthorizationStatus', 'launchAuthorization', 'completeAuthorization',
  'cancelAuthorization', 'reauthorizeAccount', 'refreshAccountAuthorization',
]);
