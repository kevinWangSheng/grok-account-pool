import { RuntimeError } from './errors.mjs';

const modelPaths = new Set(['/v1/responses', '/responses', '/v1/models', '/models', '/settings', '/feedback/config']);

export function classifyRuntimeRoute(pathname) {
  if (modelPaths.has(pathname) || pathname.startsWith('/sessions/') || pathname.startsWith('/traces') || pathname.startsWith('/bundle/')) {
    return Object.freeze({ routeClass: pathname.includes('responses') ? 'model' : 'model-auxiliary', protection: 'model-client', limitProfile: 'model' });
  }
  if (pathname === '/health/live' || pathname === '/health/ready') {
    return Object.freeze({ routeClass: 'management', protection: 'health', limitProfile: 'management' });
  }
  if (pathname.startsWith('/api/') || pathname.startsWith('/management/')) {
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
