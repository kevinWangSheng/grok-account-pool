// M07-T03: runtime provider boundary for Grok CLI OAuth billing probes. All HTTP and
// credential mechanics live here; the accounting collector (src/accounting/grok-quota.mjs)
// only sees sanitized { outcome, status, body } results. Response bodies are parsed by
// the collector for accepted fields only and are never persisted or logged here.

const ROUTES = Object.freeze({
  'billing-credits': Object.freeze({ method: 'GET', pathAndQuery: '/billing?format=credits' }),
  billing: Object.freeze({ method: 'GET', pathAndQuery: '/billing' }),
  'user-subscription': Object.freeze({ method: 'GET', pathAndQuery: '/user?include=subscription' }),
});

const CLI_CLIENT_VERSION = '0.2.106';
const TOKEN_AUTH_MARKER = 'xai-grok-cli';

export function createGrokBillingProbe({
  vault, fetchImpl = fetch, upstreamBaseUrl,
  requestTimeoutMs = 15_000, maxBodyBytes = 256 * 1024,
}) {
  if (!vault || typeof fetchImpl !== 'function' || typeof upstreamBaseUrl !== 'string' || !upstreamBaseUrl) {
    throw new TypeError('grok billing probe requires a credential vault, fetch implementation and upstream base URL');
  }
  const base = upstreamBaseUrl.replace(/\/$/, '');
  return async function probe({ accountId, route }) {
    const planned = ROUTES[route];
    if (!planned) throw new TypeError(`unknown grok billing route: ${route}`);
    try {
      return await vault.withAccessToken(accountId, async accessToken => {
        try {
          const response = await fetchImpl(`${base}${planned.pathAndQuery}`, {
            method: planned.method,
            headers: {
              accept: 'application/json',
              authorization: `Bearer ${accessToken}`,
              'user-agent': `grok-cli/${CLI_CLIENT_VERSION}`,
              'x-grok-client-version': CLI_CLIENT_VERSION,
              'x-xai-token-auth': TOKEN_AUTH_MARKER,
            },
            signal: AbortSignal.timeout(requestTimeoutMs),
          });
          let body = await response.text();
          if (Buffer.byteLength(body) > maxBodyBytes) body = body.slice(0, maxBodyBytes);
          return { outcome: 'http', status: response.status, body };
        } catch (error) {
          return { outcome: error?.name === 'TimeoutError' || /timeout/i.test(error?.message ?? '') ? 'timeout' : 'network-error' };
        }
      });
    } catch (error) {
      if (error?.code === 'access-token-expired') return { outcome: 'credential-expired' };
      throw error;
    }
  };
}
