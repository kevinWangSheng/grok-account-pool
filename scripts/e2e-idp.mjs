// L2 journey e2e — stub Identity Provider mimicking auth.x.ai.
//
// TEST INFRASTRUCTURE ONLY. Never imported by production code. It is wired into the
// real scripts/production-server.mjs exclusively through the already-existing env
// overrides (GROK_POOL_OIDC_ISSUER / _AUTHORIZATION_ENDPOINT / _TOKEN_ENDPOINT /
// _USERINFO_ENDPOINT), so the product runs its genuine OAuth code against this stub.
//
// Supports both completion channels the product implements:
//   - redirect: GET /oauth2/authorize 302s to the loopback redirect_uri with code+state
//   - manual:   GET /oauth2/authorize renders a "copy this code" page (OOB), no redirect
//
// Identity claims (email/sub/name/subscription_tier), the channel mode, and failure
// injection (denial, invalid_grant, slow token response) are set at runtime via the
// /_control endpoint, so a single running stub serves every journey in one suite.

import crypto from 'node:crypto';
import http from 'node:http';

const PORT = Number(process.env.E2E_IDP_PORT || 4260);
const ISSUER = process.env.E2E_IDP_ISSUER || `http://127.0.0.1:${PORT}`;

const b64url = value => Buffer.from(value).toString('base64url');
const jwt = claims => `${b64url(JSON.stringify({ alg: 'none', typ: 'JWT' }))}.${b64url(JSON.stringify(claims))}.`;
const json = (response, status, body) => { response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); response.end(JSON.stringify(body)); };

// Default sign-in identity and behaviour; mutated by POST /_control.
const defaults = () => ({ mode: 'redirect', email: 'operator@example.test', sub: null, name: null, subscriptionTier: null, deny: false, invalidGrant: false, slowMs: 0 });
let config = defaults();
const subFor = identity => identity.sub || `sub-${crypto.createHash('sha256').update(identity.email || 'anonymous').digest('hex').slice(0, 24)}`;

// code / access-token / refresh-token → identity snapshot taken at authorize time.
const codes = new Map();
const accessTokens = new Map();
const refreshTokens = new Map();
let lastIssuedCode = null;

async function readBody(request) {
  const chunks = []; for await (const chunk of request) chunks.push(chunk); return Buffer.concat(chunks).toString('utf8');
}

function snapshotIdentity() {
  return { email: config.email, sub: subFor(config), name: config.name, subscriptionTier: config.subscriptionTier };
}

function issueTokens(identity) {
  const accessToken = `at-${crypto.randomUUID()}`;
  const refreshToken = `rt-${crypto.randomUUID()}`;
  accessTokens.set(accessToken, identity);
  refreshTokens.set(refreshToken, identity);
  const now = Math.floor(Date.now() / 1000);
  const idToken = jwt({ iss: ISSUER, sub: identity.sub, email: identity.email, name: identity.name ?? undefined, aud: 'e2e-client', iat: now, exp: now + 3600 });
  return { access_token: accessToken, refresh_token: refreshToken, id_token: idToken, token_type: 'Bearer', expires_in: 3600, scope: 'openid email profile' };
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, ISSUER);
  try {
    // ---- control plane (test-only) ----
    if (request.method === 'POST' && url.pathname === '/_control') {
      const patch = JSON.parse((await readBody(request)) || '{}');
      config = { ...config, ...patch };
      return json(response, 200, { ok: true, config });
    }
    if (request.method === 'POST' && url.pathname === '/_reset') { config = defaults(); codes.clear(); accessTokens.clear(); refreshTokens.clear(); lastIssuedCode = null; return json(response, 200, { ok: true }); }
    if (url.pathname === '/_health') return json(response, 200, { ok: true });
    if (url.pathname === '/_issued') return json(response, 200, { code: lastIssuedCode });

    // ---- OIDC discovery (unused when endpoints are injected, provided for parity) ----
    if (url.pathname === '/.well-known/openid-configuration') {
      return json(response, 200, {
        issuer: ISSUER, authorization_endpoint: `${ISSUER}/oauth2/authorize`, token_endpoint: `${ISSUER}/oauth2/token`,
        userinfo_endpoint: `${ISSUER}/oauth2/userinfo`, jwks_uri: `${ISSUER}/.well-known/jwks.json`,
        response_types_supported: ['code'], id_token_signing_alg_values_supported: ['none'],
        claims_supported: ['sub', 'iss', 'email', 'name'],
      });
    }

    // ---- authorize: pick the completion channel ----
    if (url.pathname === '/oauth2/authorize') {
      const redirectUri = url.searchParams.get('redirect_uri');
      const state = url.searchParams.get('state');
      if (config.deny) {
        response.writeHead(302, { location: `${redirectUri}?error=access_denied&state=${encodeURIComponent(state ?? '')}`, 'cache-control': 'no-store' }).end();
        return;
      }
      const code = `code-${crypto.randomUUID()}`;
      codes.set(code, snapshotIdentity());
      lastIssuedCode = code;
      if (config.mode === 'manual') {
        // Out-of-band: display the code for the operator to copy, like x.ai's page.
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        response.end(`<!doctype html><meta charset="utf-8"><title>Copy this code</title><body style="font-family:sans-serif;padding:40px">
<h1>输入此代码以完成登录</h1><p>将下面的代码复制到 Grok Build 以完成登录（请勿刷新，本页会自动检测完成）。</p>
<code id="oob-code" style="font-size:22px;font-weight:700">${code}</code></body>`);
        return;
      }
      // redirect channel: hand the code back on the loopback redirect_uri.
      response.writeHead(302, { location: `${redirectUri}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state ?? '')}`, 'cache-control': 'no-store' }).end();
      return;
    }

    // ---- token exchange / refresh ----
    if (request.method === 'POST' && url.pathname === '/oauth2/token') {
      if (config.slowMs > 0) await new Promise(resolve => setTimeout(resolve, config.slowMs));
      const params = new URLSearchParams(await readBody(request));
      if (config.invalidGrant) return json(response, 400, { error: 'invalid_grant', error_description: 'injected' });
      const grant = params.get('grant_type');
      if (grant === 'authorization_code') {
        const identity = codes.get(params.get('code'));
        if (!identity) return json(response, 400, { error: 'invalid_grant', error_description: 'unknown or used code' });
        codes.delete(params.get('code')); // single-use
        return json(response, 200, issueTokens(identity));
      }
      if (grant === 'refresh_token') {
        const identity = refreshTokens.get(params.get('refresh_token'));
        if (!identity) return json(response, 400, { error: 'invalid_grant', error_description: 'unknown refresh token' });
        refreshTokens.delete(params.get('refresh_token')); // rotate
        return json(response, 200, issueTokens(identity));
      }
      return json(response, 400, { error: 'unsupported_grant_type' });
    }

    // ---- userinfo (authoritative profile, keyed by the access token) ----
    if (url.pathname === '/oauth2/userinfo') {
      const token = (request.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const identity = accessTokens.get(token);
      if (!identity) return json(response, 401, { error: 'invalid_token' });
      return json(response, 200, { sub: identity.sub, email: identity.email, ...(identity.name ? { name: identity.name } : {}), ...(identity.subscriptionTier ? { subscription_tier: identity.subscriptionTier } : {}) });
    }

    json(response, 404, { error: 'not_found', path: url.pathname });
  } catch (error) {
    json(response, 500, { error: 'stub_idp_error', message: error.message });
  }
});

server.listen(PORT, '127.0.0.1', () => process.stdout.write(`[e2e-idp] listening on ${ISSUER}\n`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
