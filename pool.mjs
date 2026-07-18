// grok-account-pool — 本地 OAuth 账号池 + cli-chat-proxy 反向代理
//
// 通过版本化 wrapper 把 grok CLI 指向本进程：
//   GROK_POOL_BASE_URL="http://127.0.0.1:8787/v1" node scripts/grok-pool-wrapper.mjs
// 然后打开 http://127.0.0.1:8787/ 添加账号（网页 OAuth 授权）。
//
// 单进程 / 单写者：refresh_token 每次刷新会轮换，绝不能多副本并发刷新。

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createProtocolObserver } from './src/protocol/observer.mjs';
import { createConversationRequest } from './src/protocol/conversation.mjs';
import { adaptProtocolRequest } from './src/protocol/adapter.mjs';
import { transportProtocolResponse } from './src/protocol/transport.mjs';

// ── 常量（全部从 grok-build 源码确认）───────────────────────────────
const ISSUER = process.env.GROK_POOL_OIDC_ISSUER || 'https://auth.x.ai';
const CLIENT_ID = 'b1a00492-073a-47ea-816f-4c329264a828'; // 公开 PKCE client
const UPSTREAM = process.env.GROK_POOL_UPSTREAM || 'https://cli-chat-proxy.grok.com/v1';
const PORT = Number(process.env.GROK_POOL_PORT || 8787);
const SCOPES = [
  'openid', 'profile', 'email', 'offline_access',
  'grok-cli:access', 'api:access',
  'conversations:read', 'conversations:write',
  'workspaces:read', 'workspaces:write',
].join(' ');
// grok 发往上游的两个凭证 header
const TOKEN_AUTH_HEADER = 'X-XAI-Token-Auth';
const TOKEN_AUTH_VALUE = 'xai-grok-cli';
// 额度耗尽的 well-known code（HTTP 429）
const EXHAUSTED_CODE = 'subscription:free-usage-exhausted';
const COOLDOWN_MS = Number(process.env.GROK_POOL_COOLDOWN_MS || 10 * 60 * 1000);
const REFRESH_SKEW_S = 120; // 提前 2 分钟刷新

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE = path.resolve(process.env.GROK_POOL_STORE || path.join(__dirname, 'accounts.json'));
const REDIRECT_URI = `http://127.0.0.1:${PORT}/callback`;
const protocolObserver = createProtocolObserver({
  filePath: process.env.GROK_POOL_PROTOCOL_LOG,
  label: process.env.GROK_POOL_PROTOCOL_LABEL || null,
});

// ── 持久化：accounts.json（原子写）───────────────────────────────
/** @type {{id:string,email:string|null,user_id:string|null,refresh_token:string,added_at:string}[]} */
let accounts = [];
function load() {
  try {
    accounts = JSON.parse(fs.readFileSync(STORE, 'utf8'));
    fs.chmodSync(STORE, 0o600);
  }
  catch { accounts = []; }
}
function save() {
  const tmp = STORE + '.tmp';
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(accounts, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, STORE); // 原子替换，避免刷新中途崩溃损坏文件
  fs.chmodSync(STORE, 0o600);
}
load();

// ── 运行时状态（仅内存）──────────────────────────────────────────
const tokenCache = new Map();     // id -> { access_token, exp(ms) }
const inflight = new Map();       // id -> Promise（刷新去重）
const cooldownUntil = new Map();  // id -> ms（429 冷却到期）
const sessionMap = new Map();     // sessionKey -> id（对话粘性）
let rrCursor = 0;
let oidc = null;                  // { authorization_endpoint, token_endpoint }
const pendingAuth = new Map();    // state -> { verifier }

// ── OIDC 发现 ────────────────────────────────────────────────────
async function discover() {
  if (oidc) return oidc;
  const r = await fetch(`${ISSUER}/.well-known/openid-configuration`);
  if (!r.ok) throw new Error(`discovery failed: ${r.status}`);
  oidc = await r.json();
  return oidc;
}

// ── PKCE ─────────────────────────────────────────────────────────
function b64url(buf) { return buf.toString('base64url'); }
function pkce() {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

// ── 账号选择 ──────────────────────────────────────────────────────
function healthy() {
  const now = Date.now();
  return accounts.filter(a => (cooldownUntil.get(a.id) || 0) <= now);
}
function pickForSession(sessionKey) {
  const stuck = sessionMap.get(sessionKey);
  if (stuck && accounts.some(a => a.id === stuck) &&
      (cooldownUntil.get(stuck) || 0) <= Date.now()) {
    return accounts.find(a => a.id === stuck);
  }
  const pool = healthy();
  if (pool.length === 0) return null;
  const acc = pool[rrCursor % pool.length];
  rrCursor++;
  sessionMap.set(sessionKey, acc.id);
  return acc;
}

// ── access_token 获取（带刷新 + 轮换持久化 + 去重）──────────────────
async function accessTokenFor(acc) {
  const cached = tokenCache.get(acc.id);
  if (cached && cached.exp - Date.now() > REFRESH_SKEW_S * 1000) return cached.access_token;
  if (inflight.has(acc.id)) return inflight.get(acc.id);

  const p = (async () => {
    const { token_endpoint } = await discover();
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: acc.refresh_token,
      client_id: CLIENT_ID,
    });
    const r = await fetch(token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!r.ok) {
      const t = await r.text();
      throw new Error(`refresh ${acc.email || acc.id} failed: ${r.status} ${t.slice(0, 200)}`);
    }
    const j = await r.json();
    // refresh_token 轮换：立刻写回磁盘，否则该账号下次登不上
    if (j.refresh_token && j.refresh_token !== acc.refresh_token) {
      acc.refresh_token = j.refresh_token;
      save();
    }
    const exp = Date.now() + (Number(j.expires_in || 900) * 1000);
    tokenCache.set(acc.id, { access_token: j.access_token, exp });
    return j.access_token;
  })().finally(() => inflight.delete(acc.id));

  inflight.set(acc.id, p);
  return p;
}

// ── 反向代理 ──────────────────────────────────────────────────────
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

async function proxy(req, res, subpath) {
  const method = req.method;
  const body = (method === 'GET' || method === 'HEAD') ? undefined : await readBody(req);
  let conversation;
  try {
    const pathname = new URL(subpath, 'http://protocol.local').pathname;
    conversation = createConversationRequest({
      headers: req.headers,
      requestId: crypto.randomUUID(),
      routeClass: pathname === '/responses' ? 'model' : 'model-auxiliary',
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"invalid_conversation_identity"}');
    return;
  }
  const sessionKey = `c:${conversation.identity.conversationId}`;
  const acc = pickForSession(sessionKey);
  const observation = protocolObserver.startRequest({
    method,
    url: subpath,
    headers: req.headers,
    body,
    sessionKey,
    accountId: acc?.id,
  });
  if (!acc) {
    observation.finish({ status: 503, outcome: 'rejected', errorClass: 'no_healthy_account' });
    res.writeHead(503).end('no healthy account in pool'); return;
  }

  let token;
  try { token = await accessTokenFor(acc); }
  catch (e) {
    observation.finish({ status: 502, outcome: 'failed', errorClass: 'token_refresh' });
    console.error('[token]', e.message); res.writeHead(502).end(String(e.message)); return;
  }

  let adapted;
  try {
    adapted = adaptProtocolRequest({
      context: conversation.context,
      attemptId: crypto.randomUUID(),
      method,
      url: subpath,
      headers: req.headers,
      body,
      selectedCredential: { authorization: `Bearer ${token}`, tokenAuth: TOKEN_AUTH_VALUE },
    });
  } catch {
    observation.finish({ status: 400, outcome: 'rejected', errorClass: 'protocol_adapter' });
    res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"incompatible_protocol_request"}');
    return;
  }
  const headers = adapted.wire.headers;

  const target = `${UPSTREAM}${subpath}`;
  console.log(`[proxy] ${method} ${subpath} -> account [${sessionKey === 'default' ? 'default' : 'session'}]`);

  const result = await transportProtocolResponse({
    target, method, headers, body, downstream: res, clientRequest: req,
    requestTimeoutMs: 30_000, idleTimeoutMs: 60_000,
    beforePipe: async up => {
      // 429 额度耗尽 → 冷却该账号，解绑该 session（下次分配换号）
      if (up.status === 429) {
        const peek = await up.clone().text().catch(() => '');
        if (peek.includes(EXHAUSTED_CODE)) {
          console.warn('[quota] selected account exhausted; cooling down');
          cooldownUntil.set(acc.id, Date.now() + COOLDOWN_MS);
          if (sessionMap.get(sessionKey) === acc.id) sessionMap.delete(sessionKey);
        }
      }
    },
    onHeaders: responseHeaders => observation.captureResponse({ headers: responseHeaders }),
    onChunk: chunk => observation.observeChunk(chunk),
  });
  observation.finish({
    status: result.status,
    outcome: result.outcome ? 'failed' : 'complete',
    errorClass: result.outcome ?? null,
  });
}

// ── 管理页 + OAuth 授权 ────────────────────────────────────────────
function html(res, body) {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><meta charset=utf8><title>grok account pool</title>
  <style>body{font:14px system-ui;margin:40px;max-width:760px}
  table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px 10px;text-align:left}
  .btn{display:inline-block;padding:8px 14px;background:#111;color:#fff;text-decoration:none;border-radius:6px}
  .cool{color:#b00}</style>${body}`);
}
function statusPage(res) {
  const now = Date.now();
  const rows = accounts.map(a => {
    const cd = cooldownUntil.get(a.id) || 0;
    const st = cd > now ? `<span class=cool>冷却中 ${Math.ceil((cd - now) / 1000)}s</span>` : '可用';
    return `<tr><td>${a.email || a.id}</td><td>${st}</td>
      <td><a href="/remove?id=${a.id}">删除</a></td></tr>`;
  }).join('');
  html(res, `<h1>grok 账号池</h1>
    <p>上游 <code>${UPSTREAM}</code> · 让 grok 用: <code>GROK_POOL_BASE_URL=http://127.0.0.1:${PORT}/v1 node scripts/grok-pool-wrapper.mjs</code></p>
    <p><a class=btn href="/add">+ 添加账号（浏览器授权）</a></p>
    <table><tr><th>账号</th><th>状态</th><th></th></tr>${rows || '<tr><td colspan=3>暂无账号</td></tr>'}</table>`);
}
async function startAuth(res) {
  const { authorization_endpoint } = await discover();
  const { verifier, challenge } = pkce();
  const state = b64url(crypto.randomBytes(16));
  pendingAuth.set(state, { verifier });
  const u = new URL(authorization_endpoint);
  u.search = new URLSearchParams({
    response_type: 'code', client_id: CLIENT_ID, redirect_uri: REDIRECT_URI,
    scope: SCOPES, state, code_challenge: challenge, code_challenge_method: 'S256',
  }).toString();
  res.writeHead(302, { location: u.toString() }).end();
}
async function handleCallback(res, url) {
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const pend = pendingAuth.get(state);
  if (!code || !pend) { res.writeHead(400).end('bad callback'); return; }
  pendingAuth.delete(state);
  try {
    const { token_endpoint } = await discover();
    const r = await fetch(token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI,
        client_id: CLIENT_ID, code_verifier: pend.verifier,
      }),
    });
    if (!r.ok) throw new Error(`token ${r.status} ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    if (!j.refresh_token) throw new Error('no refresh_token in response (缺 offline_access?)');
    // 从 id_token / access_token 里读 email、sub 做展示
    let email = null, sub = null;
    try {
      const claims = JSON.parse(Buffer.from((j.id_token || j.access_token).split('.')[1], 'base64url').toString());
      email = claims.email || null; sub = claims.sub || null;
    } catch {}
    const id = sub || crypto.randomUUID();
    accounts = accounts.filter(a => a.id !== id); // 同账号重授权则覆盖
    accounts.push({ id, email, user_id: sub, refresh_token: j.refresh_token, added_at: new Date().toISOString() });
    save();
    tokenCache.delete(id);
    console.log(`[auth] added ${email || id}`);
    res.writeHead(302, { location: '/' }).end();
  } catch (e) {
    console.error('[auth]', e.message);
    res.writeHead(500).end('auth failed: ' + e.message);
  }
}

// ── 路由 ──────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const p = url.pathname;
  try {
    if (p === '/' ) return statusPage(res);
    if (p === '/add') return startAuth(res);
    if (p === '/callback') return handleCallback(res, url);
    if (p === '/remove') {
      accounts = accounts.filter(a => a.id !== url.searchParams.get('id'));
      save(); res.writeHead(302, { location: '/' }).end(); return;
    }
    if (p.startsWith('/v1/')) return proxy(req, res, p.slice(3) + url.search); // 去掉 /v1 前缀，上游已含 /v1
    res.writeHead(404).end('not found');
  } catch (e) {
    console.error('[server]', e); if (!res.headersSent) res.writeHead(500).end('err');
  }
});
server.listen(PORT, '127.0.0.1', () => {
  const listeningPort = server.address().port;
  console.log(`grok-account-pool on http://127.0.0.1:${listeningPort}  (${accounts.length} accounts)`);
  console.log(`  管理页: http://127.0.0.1:${listeningPort}/`);
  console.log(`  让 grok 用: GROK_POOL_BASE_URL=http://127.0.0.1:${listeningPort}/v1 node scripts/grok-pool-wrapper.mjs`);
  if (protocolObserver.enabled) {
    console.log(`  P0 协议观测: ${path.resolve(process.env.GROK_POOL_PROTOCOL_LOG)}（仅结构与哈希）`);
  }
});
