import { RuntimeError } from './errors.mjs';

// Stateless model-auxiliary endpoints: config / user / bundle / telemetry requests the CLI issues
// outside any turn — many are pre-flight (before the first /responses turn exists), and none
// modify turn state. They select an account and pass through with swapped credentials, but carry
// no conversation turn, so they must not be gated on an accepted turn (see gateway). grok 0.2.103
// issues /models, /settings, /user, /feedback/config, /bundle/*, /subagents/*, and /traces here.
// grok 0.2.112 adds /billing (the account's own credit/quota view — the same route this pool's
// quota probe already calls upstream) and /mcp/*. Both are account-scoped, not session-scoped.
const statelessAuxiliaryExact = new Set(['/models', '/settings', '/user', '/feedback/config', '/traces', '/billing']);
function isStatelessAuxiliary(pathname) {
  return statelessAuxiliaryExact.has(pathname) || pathname.startsWith('/bundle/') || pathname.startsWith('/subagents/') || pathname.startsWith('/mcp/');
}

// Normalize the CLI's `/v1` API prefix so a single canonical path drives classification. Mirrors
// gateway.protocolPath() so the runtime route table and the protocol adapter agree on the path.
function normalizePath(pathname) {
  if (pathname === '/v1' || pathname.startsWith('/v1/')) return pathname.slice(3) || '/';
  return pathname;
}

export function classifyRuntimeRoute(pathname) {
  const normalized = normalizePath(pathname);
  if (normalized === '/responses') {
    return Object.freeze({ routeClass: 'model', protection: 'model-client', limitProfile: 'model' });
  }
  if (isStatelessAuxiliary(normalized)) {
    return Object.freeze({ routeClass: 'model-auxiliary', auxScope: 'stateless', protection: 'model-client', limitProfile: 'model' });
  }
  // Turn-scoped auxiliary correlates to an accepted turn (upstream session signals / turn deltas).
  if (normalized.startsWith('/sessions/')) {
    return Object.freeze({ routeClass: 'model-auxiliary', auxScope: 'turn-scoped', protection: 'model-client', limitProfile: 'model' });
  }
  if (normalized === '/health/live' || normalized === '/health/ready') {
    return Object.freeze({ routeClass: 'management', protection: 'health', limitProfile: 'management' });
  }
  if (normalized.startsWith('/api/') || normalized.startsWith('/management/')) {
    return Object.freeze({ routeClass: 'management', protection: 'management', limitProfile: 'management' });
  }
  throw new RuntimeError('route-not-found', 'route is not classified');
}

export function routeLimits(config, route) {
  const management = route.limitProfile === 'management';
  return Object.freeze({
    concurrency: management ? config.managementConcurrency : config.modelConcurrency,
    bodyBytes: management ? config.managementBodyBytes : config.modelBodyBytes,
    headerBytes: config.headerBytes,
    requestTimeoutMs: config.requestTimeoutMs,
  });
}
