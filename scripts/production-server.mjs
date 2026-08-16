// Real production startup entry (M12 minimal).
//
// Boots the managed Phase 2 application for daily local use:
//   - real on-disk data directory + persistent file master-key provider
//   - real Grok/X.ai OAuth (auth.x.ai, PKCE public client) via OIDC discovery
//   - the built web UI (dist/web) served same-origin under the strict CSP
//   - the request gateway that the Grok CLI points at, forwarding to the real
//     cli-chat-proxy upstream
//
// Loopback only, no new dependencies. Configuration follows src/runtime/config.mjs
// (GROK_POOL_* env / optional --config file). OAuth/upstream knobs are additional
// env overrides documented in README.md.
//
// This is the product entry point.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { OAuthLifecycleService } from '../src/accounts/oauth-lifecycle.mjs';
import { loadRuntimeConfig, summarizeConfig } from '../src/runtime/config.mjs';
import { startManagedPhase2Application } from '../src/runtime/managed-application.mjs';
import { FileMasterKeyProvider } from '../src/security/key-provider.mjs';

// ── Real Grok / X.ai OAuth constants (confirmed from the legacy prototype and a
// live OIDC discovery against https://auth.x.ai). The client is a public PKCE
// client, so no client secret is required; oauth.clientSecret is honored only if
// an operator has configured one. ────────────────────────────────────────────
const OIDC_ISSUER = process.env.GROK_POOL_OIDC_ISSUER || 'https://auth.x.ai';
const CLIENT_ID = process.env.GROK_POOL_OAUTH_CLIENT_ID || 'b1a00492-073a-47ea-816f-4c329264a828';
const UPSTREAM_BASE_URL = process.env.GROK_POOL_UPSTREAM || 'https://cli-chat-proxy.grok.com/v1';
const OAUTH_SCOPES = (process.env.GROK_POOL_OAUTH_SCOPES || [
  'openid', 'profile', 'email', 'offline_access',
  'grok-cli:access', 'api:access',
  'conversations:read', 'conversations:write',
  'workspaces:read', 'workspaces:write',
].join(' ')).split(/\s+/).filter(Boolean);

// Fallback endpoints matching a confirmed live discovery, used only when the
// network discovery call fails (e.g. offline). Never guessed: verified against
// auth.x.ai's published OIDC configuration.
const FALLBACK_ENDPOINTS = Object.freeze({
  authorization_endpoint: 'https://auth.x.ai/oauth2/authorize',
  token_endpoint: 'https://auth.x.ai/oauth2/token',
  userinfo_endpoint: 'https://auth.x.ai/oauth2/userinfo',
  jwks_uri: 'https://auth.x.ai/.well-known/jwks.json',
  issuer: 'https://auth.x.ai',
});

function logInfo(message) { process.stdout.write(`[grok-pool] ${message}\n`); }
function logWarn(message) { process.stderr.write(`[grok-pool] ${message}\n`); }

// OAuth diagnostics: timestamped, structured, and value-free so a failed sign-in is
// self-explanatory from the console. Only presence booleans, error codes, and a
// short non-reversible pseudonym of the transaction id are ever logged — never a
// code, state, token, or any credential material.
function logOAuth(event, detail = '') { process.stdout.write(`[grok-pool] ${new Date().toISOString()} oauth.${event}${detail ? ` ${detail}` : ''}\n`); }
function oauthPseudonym(value) { return value ? crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 12) : 'unknown'; }
function classifyOAuthFailure(error) {
  switch (error?.code) {
    case 'oauth-state-expired': return 'expired';
    case 'oauth-authorization-denied': return 'denied';
    default: return 'failed';
  }
}

function hostForUrl(host) { return host === '::1' ? '[::1]' : host; }

async function discoverEndpoints() {
  const explicit = {
    authorization_endpoint: process.env.GROK_POOL_AUTHORIZATION_ENDPOINT,
    token_endpoint: process.env.GROK_POOL_TOKEN_ENDPOINT,
    userinfo_endpoint: process.env.GROK_POOL_USERINFO_ENDPOINT,
    jwks_uri: process.env.GROK_POOL_JWKS_URI,
    issuer: OIDC_ISSUER,
  };
  if (explicit.authorization_endpoint && explicit.token_endpoint) {
    logInfo(`OAuth endpoints from environment (issuer ${OIDC_ISSUER})`);
    return Object.freeze({ ...FALLBACK_ENDPOINTS, ...Object.fromEntries(Object.entries(explicit).filter(([, value]) => value)) });
  }
  try {
    const response = await fetch(`${OIDC_ISSUER}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`discovery status ${response.status}`);
    const document = await response.json();
    if (typeof document.authorization_endpoint !== 'string' || typeof document.token_endpoint !== 'string') throw new Error('discovery document incomplete');
    logInfo(`OAuth endpoints discovered from ${OIDC_ISSUER}`);
    return Object.freeze({
      authorization_endpoint: explicit.authorization_endpoint || document.authorization_endpoint,
      token_endpoint: explicit.token_endpoint || document.token_endpoint,
      userinfo_endpoint: explicit.userinfo_endpoint || document.userinfo_endpoint || FALLBACK_ENDPOINTS.userinfo_endpoint,
      jwks_uri: explicit.jwks_uri || document.jwks_uri || FALLBACK_ENDPOINTS.jwks_uri,
      issuer: document.issuer || OIDC_ISSUER,
    });
  } catch (error) {
    logWarn(`OAuth discovery failed (${error.message}); using confirmed fallback endpoints for ${OIDC_ISSUER}`);
    return FALLBACK_ENDPOINTS;
  }
}

function tokenTypeOf(value) { return String(value ?? 'bearer').toLowerCase() === 'session' ? 'session' : 'bearer'; }

function expiryFrom(expiresIn) {
  const seconds = Number.isFinite(Number(expiresIn)) && Number(expiresIn) > 0 ? Number(expiresIn) : 900;
  return new Date(Date.now() + seconds * 1000).toISOString();
}

async function readTokenResponse(response) {
  const text = await response.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch { /* keep raw for error surfacing */ }
  if (!response.ok) {
    const oauthError = typeof body.error === 'string' ? body.error : null;
    const error = new Error(`token endpoint responded ${response.status}${oauthError ? ` (${oauthError})` : ''}`);
    if (oauthError) { error.oauthError = oauthError; error.code = oauthError; }
    throw error;
  }
  if (typeof body.access_token !== 'string') throw new Error('token response is missing an access token');
  return body;
}

// The X.ai id_token / access_token arrives directly from the token endpoint over
// TLS in the same exchange, so its claims are trusted by transport. We derive the
// stable OIDC identity (iss + sub) from those claims WITHOUT verifying the JWT
// signature against JWKS, and therefore label the identity quality 'derived'
// rather than 'authoritative'. Upgrading to full signature verification would use
// createOidcIdentityVerifier() with a JWKS resolver over discovery.jwks_uri; see
// the open items in the run docs.
function decodeJwtClaims(token) {
  if (typeof token !== 'string') return {};
  const segments = token.split('.');
  if (segments.length < 2) return {};
  try { const value = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8')); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
  catch { return {}; }
}

// Best-effort OIDC userinfo lookup. Returns the claims object the provider serves
// (authoritative, since it is fetched with the access token over TLS), or null on
// any failure. Never throws — authorization must not depend on it. Only the HTTP
// status / error name is logged, never any profile value or token.
async function fetchUserinfo(endpoint, accessToken) {
  if (!endpoint || typeof accessToken !== 'string' || !accessToken) return null;
  try {
    const response = await fetch(endpoint, { headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' }, signal: AbortSignal.timeout(5_000) });
    if (!response.ok) { logOAuth('userinfo-unavailable', `status=${response.status}`); return null; }
    const body = await response.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch (error) { logOAuth('userinfo-unavailable', `error=${error?.name ?? 'fetch-failed'}`); return null; }
}

// Captured from the real CLI's login flow (grok login --debug): the authorize URL
// carries `referrer=grok-build` in addition to the standard OIDC params. Evidence
// suggests auth.x.ai uses it to decide between the automatic loopback redirect and
// the manual "copy this code" page, so we mirror it exactly.
class GrokBuildOAuthLifecycleService extends OAuthLifecycleService {
  async beginAuthorization() {
    const begun = await super.beginAuthorization();
    const url = new URL(begun.authorizationUrl);
    url.searchParams.set('referrer', 'grok-build');
    logOAuth('started', `workflow=${oauthPseudonym(begun.transactionId)}`);
    return Object.freeze({ ...begun, authorizationUrl: url.toString() });
  }

  // Resolve the transaction pseudonym from state without ever logging state itself;
  // the stored lookup key is sha256(state), so a truncation of it is a safe handle.
  #workflowFromState(state) {
    try { return oauthPseudonym(this.store.getOAuthTransactionByStateHash(crypto.createHash('sha256').update(String(state)).digest('hex'))?.id); }
    catch { return 'unknown'; }
  }

  // Both the redirect and manual paths converge on handleCallback (completeWithCode
  // recovers state from the envelope and delegates here), so logging once here gives
  // exactly one completed/failed/expired/denied event per attempt without duplication.
  // Redirect attempts are additionally preceded by an `oauth.callback-forwarder` line.
  async handleCallback(input = {}) {
    const workflow = this.#workflowFromState(input.state);
    try { const result = await super.handleCallback(input); logOAuth('completed', `workflow=${workflow}`); return result; }
    catch (error) { logOAuth(classifyOAuthFailure(error), `workflow=${workflow} code=${error?.code ?? 'unknown'}`); throw error; }
  }
}

function createRealOAuthServiceFactory({ endpoints, clientId, redirectUri, scopes, readClientSecret, transactionTtlMs, now }) {
  const provider = {
    async exchangeCode({ code, codeVerifier, redirectUri: callbackUri, clientId: id }) {
      const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackUri, client_id: id, code_verifier: codeVerifier });
      const secret = readClientSecret(); if (secret) form.set('client_secret', secret);
      let body;
      try { body = await readTokenResponse(await fetch(endpoints.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: form })); }
      catch (error) { logOAuth('token-exchange-failed', `op=exchange code=${error?.oauthError ?? error?.code ?? 'unknown'}`); throw error; }
      return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresAt: expiryFrom(body.expires_in), tokenType: tokenTypeOf(body.token_type), idToken: body.id_token ?? null };
    },
    async refresh({ refreshToken, clientId: id }) {
      const form = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: id });
      const secret = readClientSecret(); if (secret) form.set('client_secret', secret);
      let body;
      try { body = await readTokenResponse(await fetch(endpoints.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: form })); }
      catch (error) { logOAuth('token-exchange-failed', `op=refresh code=${error?.oauthError ?? error?.code ?? 'unknown'}`); throw error; }
      // Rotation-safe: X.ai rotates refresh tokens, but if a response omits one we
      // carry the previous token forward so the account stays usable.
      return { accessToken: body.access_token, refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : refreshToken, expiresAt: expiryFrom(body.expires_in), tokenType: tokenTypeOf(body.token_type) };
    },
  };
  const identityVerifier = async ({ tokens }) => {
    const claims = decodeJwtClaims(tokens?.idToken ?? tokens?.id_token ?? tokens?.accessToken);
    // Enrich defensively from userinfo; where a claim exists in both, userinfo wins.
    const userinfo = await fetchUserinfo(endpoints.userinfo_endpoint, tokens?.accessToken);
    const merged = { ...claims, ...(userinfo ?? {}) };
    const enriched = userinfo !== null;
    const str = value => (typeof value === 'string' && value ? value : null);
    const subject = str(merged.sub);
    if (!subject) throw new Error('OAuth identity is unavailable: token contains no subject claim');
    // Account label defaults to the email (falls back to name) so the operator can
    // tell pooled accounts apart. Label is the user-editable display field; the store
    // applies it only on first authorization and never overwrites an operator label.
    const label = str(merged.email) ?? str(merged.name) ?? null;
    // Plan/subscription is not in the advertised OIDC claim set, so surface it only if
    // the provider actually returns one. No fabrication — unknown stays unknown.
    const planClass = [merged.subscription_tier, merged.subscriptionTier, merged.plan, merged.plan_class, merged.tier].find(value => typeof value === 'string' && value) ?? null;
    return Object.freeze({
      issuer: str(merged.iss) ?? endpoints.issuer,
      subject, label,
      profileSource: enriched ? 'oidc-userinfo' : 'derived-id-token',
      planClass, planSource: planClass ? (enriched ? 'oidc-userinfo' : 'derived-id-token') : 'unknown',
      capabilities: [], capabilitiesSource: 'unknown',
      quality: enriched ? 'authoritative' : 'derived',
    });
  };
  return ({ store, vault, keyProvider }) => new GrokBuildOAuthLifecycleService({
    store, vault, keyProvider, now, provider, identityVerifier,
    clientId, authorizationEndpoint: endpoints.authorization_endpoint, redirectUri, scopes,
    // Undefined keeps the lifecycle's default (300s). The lifecycle enforces the
    // 60s–900s bounds, so an out-of-range env value fails fast at startup.
    ...(transactionTtlMs !== undefined ? { transactionTtlMs } : {}),
  });
}

// The provider validates redirect_uri against the client registration. The
// /callback path shape is what the reverse-engineered CLI client registers, so
// we default to http://127.0.0.1:8788/callback (see the default below) and run a
// tiny loopback forwarder on it that 302s into the SPA's /oauth/callback route.
// Returns null when the redirect already lives on the management origin.
async function startCallbackForwarder({ redirectUri, managementOrigin }) {
  const target = new URL(redirectUri);
  if (`${target.protocol}//${target.host}` === managementOrigin) return null;
  // Consume the code server-side, like the real CLI's loopback listener does. The
  // provider may deliver the code via a background fetch rather than a navigation,
  // in which case a plain 302 into the SPA never executes any completion logic.
  const completeDirectly = async search => {
    const params = new URLSearchParams(search);
    const state = params.get('state'); const code = params.get('code'); const error = params.get('error');
    if (!state || (!code && !error)) return false;
    const api = `${managementOrigin}/api/management/v1`;
    const protection = await (await fetch(`${api}/protection`)).json();
    const response = await fetch(`${api}/oauth/callback`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json', origin: managementOrigin,
        'x-management-request-token': protection.token, 'if-match': '"*"',
        'idempotency-key': `oauth-cb-${crypto.randomUUID()}`, 'x-management-actor': 'oauth-loopback',
      },
      body: JSON.stringify({ state, code, error }),
    });
    logOAuth('loopback-completion', `ok=${response.ok} status=${response.status}`);
    return response.ok;
  };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, `http://${target.host}`);
    if (request.method === 'GET' && url.pathname === target.pathname) {
      logOAuth('callback-forwarder', `path=${url.pathname} code=${url.searchParams.has('code')} state=${url.searchParams.has('state')} error=${url.searchParams.get('error') ?? 'none'}`);
      completeDirectly(url.search)
        .catch(error => { logWarn(`OAuth loopback completion error: ${error.message}`); return false; })
        .then(ok => {
          response.writeHead(302, {
            location: ok ? `${managementOrigin}/accounts` : `${managementOrigin}/oauth/callback${url.search}`,
            'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
          }).end();
        });
      return;
    }
    response.writeHead(404, { 'cache-control': 'no-store' }).end();
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(target.port) || 80, target.hostname, resolve);
  });
  return server;
}

async function loadRuntimeSecrets(dataDir) {
  const secretsPath = path.join(dataDir, 'runtime-secrets.json');
  try {
    const parsed = JSON.parse(await fs.readFile(secretsPath, 'utf8'));
    const pseudonymKey = Buffer.from(parsed.pseudonymKey, 'base64');
    const managementProtectionKey = Buffer.from(parsed.managementProtectionKey, 'base64');
    if (pseudonymKey.length >= 32 && managementProtectionKey.length >= 32) return { pseudonymKey, managementProtectionKey };
  } catch { /* generate below */ }
  const secrets = { pseudonymKey: crypto.randomBytes(32).toString('base64'), managementProtectionKey: crypto.randomBytes(32).toString('base64') };
  const handle = await fs.open(secretsPath, 'w', 0o600);
  try { await handle.writeFile(`${JSON.stringify(secrets)}\n`); await handle.sync(); } finally { await handle.close(); }
  await fs.chmod(secretsPath, 0o600);
  return { pseudonymKey: Buffer.from(secrets.pseudonymKey, 'base64'), managementProtectionKey: Buffer.from(secrets.managementProtectionKey, 'base64') };
}

function clientSecretStore(dataDir) {
  const secretPath = path.join(dataDir, 'oauth-client-secret');
  return {
    async write(value) {
      const handle = await fs.open(secretPath, 'w', 0o600);
      try { await handle.writeFile(value, 'utf8'); await handle.sync(); } finally { await handle.close(); }
      await fs.chmod(secretPath, 0o600);
    },
    configured() { return fsSync.existsSync(secretPath); },
    read() { try { const value = fsSync.readFileSync(secretPath, 'utf8').trim(); return value || null; } catch { return null; } },
  };
}

export async function startProductionServer({ argv = process.argv.slice(2), env = process.env } = {}) {
  const fileIndex = argv.indexOf('--config');
  const configFile = fileIndex >= 0 ? argv[fileIndex + 1] : env.GROK_POOL_CONFIG_FILE;
  const loaded = await loadRuntimeConfig({ env, file: configFile });
  const config = loaded.values;
  if (config.modelPort === 0 || config.managementPort === 0) throw new Error('production server requires fixed model and management ports for a stable OAuth redirect');

  await fs.mkdir(config.dataDir, { recursive: true, mode: 0o700 });
  await fs.chmod(config.dataDir, 0o700);

  const keyProvider = new FileMasterKeyProvider({ keyDir: path.join(config.dataDir, 'keys') });
  const { pseudonymKey, managementProtectionKey } = await loadRuntimeSecrets(config.dataDir);
  const secretStore = clientSecretStore(config.dataDir);
  const endpoints = await discoverEndpoints();

  const managementOrigin = `http://${hostForUrl(config.host)}:${config.managementPort}`;
  // Loopback port is operator-flexible (the legacy prototype exposed it via env),
  // but the /callback path shape matches the reverse-engineered client. 8788 avoids
  // colliding with unrelated local services commonly found on 8787.
  const redirectUri = env.GROK_POOL_OAUTH_REDIRECT_URI || 'http://127.0.0.1:8788/callback';
  let callbackForwarder = null;
  try {
    callbackForwarder = await startCallbackForwarder({ redirectUri, managementOrigin });
  } catch (error) {
    throw new Error(`cannot listen on OAuth redirect ${redirectUri} (${error.code ?? error.message}); free the port or set GROK_POOL_OAUTH_REDIRECT_URI`);
  }
  const realOAuthServiceFactory = createRealOAuthServiceFactory({
    endpoints, clientId: CLIENT_ID, redirectUri, scopes: OAUTH_SCOPES,
    readClientSecret: () => secretStore.read(),
    transactionTtlMs: env.GROK_POOL_OAUTH_TRANSACTION_TTL_MS ? Number(env.GROK_POOL_OAUTH_TRANSACTION_TTL_MS) : undefined,
    now: () => new Date(),
  });
  // Capture the store the supervisor hands to the factory so the expiry sweep
  // below can harden lapsed pending transactions without a second store handle.
  const oauthStoreRef = { current: null };
  const oauthServiceFactory = context => { oauthStoreRef.current = context.store; return realOAuthServiceFactory(context); };

  const webRoot = path.resolve(env.GROK_POOL_WEB_ROOT || 'dist/web');
  // Opt-in proxy access log (GROK_POOL_ACCESS_LOG=<path>): the only place a request that never
  // reaches the store shows up — a rejected client version, an unclassified route, or a stateless
  // auxiliary retry loop. Structure only, mode 0600 like every other file we write.
  const accessLogPath = env.GROK_POOL_ACCESS_LOG ? path.resolve(env.GROK_POOL_ACCESS_LOG) : null;
  const accessLogStream = accessLogPath ? fsSync.createWriteStream(accessLogPath, { flags: 'a', mode: 0o600 }) : null;
  const supervisor = await startManagedPhase2Application({
    config,
    upstreamBaseUrl: UPSTREAM_BASE_URL,
    keyProvider,
    pseudonymKey,
    managementProtectionKey,
    oauthServiceFactory,
    managementWebRoot: webRoot,
    // A 429 (free-usage-exhausted) parks the account for a few seconds before it auto-recovers
    // to Serving (the scheduler admit and management read paths return an elapsed cooldown to
    // healthy): long enough for bound conversations to migrate off it, short enough to resume
    // promptly once the upstream window resets.
    scheduler: { baseCooldownMs: Number(env.GROK_POOL_SCHEDULER_BASE_COOLDOWN_MS ?? 4_000) },
    accessLogger: accessLogPath
      ? ({ method, path: requestPath, status, durationMs }) => { accessLogStream.write(`${new Date().toISOString()} ${method} ${requestPath} ${status} ${durationMs}ms\n`); }
      : null,
    // Quota compaction is a destructive pass over the owner's real observations, so every run
    // that removes anything says so and how much. Silence means it found nothing to do.
    retentionLogger: ({ deleted, windowsCompacted, unwindowedDeleted, remaining, cutoffAt }) =>
      logInfo(`quota retention: removed ${deleted} observations (${windowsCompacted} closed windows, ${unwindowedDeleted} unwindowed) before ${cutoffAt}; ${remaining} retained`),
    managementSecretWriter: async ({ name, value }) => { if (name === 'oauth.clientSecret') await secretStore.write(value); },
    managementSecretConfigured: () => secretStore.configured(),
  });

  const modelOrigin = `http://${hostForUrl(config.host)}:${supervisor.application.address()?.port ?? config.modelPort}`;
  logInfo(`data directory: ${config.dataDir}`);
  if (callbackForwarder) logInfo(`OAuth redirect: ${redirectUri} (forwarding to ${managementOrigin}/oauth/callback)`);
  logInfo(`management + web UI: ${supervisor.application.managementOrigin() ?? managementOrigin}`);
  logInfo(`grok CLI upstream (proxy): ${modelOrigin}/v1  →  ${UPSTREAM_BASE_URL}`);
  logInfo(`point the Grok CLI at it with: GROK_CLI_CHAT_PROXY_BASE_URL=${modelOrigin}/v1`);
  if (!fsSync.existsSync(path.join(webRoot, 'index.html'))) logWarn(`web UI assets not found at ${webRoot}; run "npm run web:build" (management UI will return 503)`);

  // Status reads already derive "expired" lazily; this sweep persists the
  // transition so restarts and transaction listings agree with what pollers saw.
  const sweepIntervalMs = env.GROK_POOL_OAUTH_EXPIRY_SWEEP_MS ? Number(env.GROK_POOL_OAUTH_EXPIRY_SWEEP_MS) : 60_000;
  const oauthExpiryTimer = setInterval(() => {
    try {
      const expired = oauthStoreRef.current?.expireOAuthTransactions() ?? 0;
      if (expired > 0) logOAuth('expired-sweep', `count=${expired}`);
    } catch { /* best-effort; next tick retries */ }
  }, sweepIntervalMs);
  oauthExpiryTimer.unref?.();

  return Object.freeze({ supervisor, callbackForwarder, config: loaded, endpoints, managementOrigin: supervisor.application.managementOrigin() ?? managementOrigin, modelOrigin, stopOAuthExpirySweep: () => clearInterval(oauthExpiryTimer) });
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (invokedDirectly) {
  const started = await startProductionServer();
  logInfo(`configuration summary: ${JSON.stringify(Object.fromEntries(Object.entries(summarizeConfig(started.config)).map(([key, meta]) => [key, `${meta.value} (${meta.source})`])))}`);
  let closing = false;
  const shutdown = async signal => {
    if (closing) return; closing = true;
    logInfo(`received ${signal}, shutting down`);
    try { started.stopOAuthExpirySweep?.(); } catch { /* best effort */ }
    try { started.callbackForwarder?.close(); } catch { /* best effort */ }
    try { await started.supervisor.shutdown(); } catch (error) { logWarn(`shutdown error: ${error.message}`); }
    process.exit(0);
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void shutdown(signal));
}
