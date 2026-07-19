// Shared helpers for L2 journey e2e. Server truth is read two ways: the management
// API (GET endpoints, no protection token needed) and, for on-disk assertions, a
// read-only node:sqlite connection to the production data directory (WAL mode allows
// concurrent reads while the server holds the writer lease).

import { type APIRequestContext, type BrowserContext, type Page, expect, test } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';

export const IDP = 'http://127.0.0.1:4260';
export const UPSTREAM = 'http://127.0.0.1:4261';

// Each project runs its own production server with its own data dir + its own model
// gateway port; resolve both for the currently-running project so on-disk reads and
// CLI-traffic requests (J6/J9) hit the right pool.
const DATA_DIR_BY_PROJECT: Record<string, string> = { 'chromium-e2e': '.local/e2e/chromium', 'webkit-e2e': '.local/e2e/webkit' };
const MODEL_PORT_BY_PROJECT: Record<string, string> = { 'chromium-e2e': '4263', 'webkit-e2e': '4273' };
function dbPath(): string {
  const project = test.info().project.name;
  return path.resolve(DATA_DIR_BY_PROJECT[project] ?? '.local/e2e/chromium', 'phase2.sqlite');
}
export function modelBaseUrl(): string {
  const project = test.info().project.name;
  return `http://127.0.0.1:${MODEL_PORT_BY_PROJECT[project] ?? '4263'}/v1`;
}
export function uuid(): string { return crypto.randomUUID(); }

export async function resetIdp(request: APIRequestContext): Promise<void> {
  await request.post(`${IDP}/_reset`);
}
export async function configureIdp(request: APIRequestContext, patch: Record<string, unknown>): Promise<void> {
  const res = await request.post(`${IDP}/_control`, { data: patch });
  expect(res.ok()).toBeTruthy();
}

export interface ApiAccount { id: string; label: string | null; authorization: string; state: string; health: string }
export async function listAccounts(request: APIRequestContext): Promise<{ total: number; items: ApiAccount[] }> {
  const res = await request.get('/api/management/v1/accounts?limit=50');
  expect(res.ok()).toBeTruthy();
  return res.json();
}

export function readDb<T>(fn: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(dbPath(), { readOnly: true });
  try { return fn(db); } finally { db.close(); }
}

export interface DbAccount { id: string; label: string | null; administrative_state: string; authorization_state: string }
export function dbAccountByLabel(label: string): DbAccount | undefined {
  return readDb(db => db.prepare('SELECT id, label, administrative_state, authorization_state FROM accounts WHERE label = ?').get(label)) as DbAccount | undefined;
}
export function dbOauthTransactionStatuses(): string[] {
  return (readDb(db => db.prepare('SELECT status FROM oauth_transactions ORDER BY created_at').all()) as Array<{ status: string }>).map(row => row.status);
}

// Drive the auto-redirect completion channel: clicking "Continue sign-in" opens the
// stub /authorize in a popup, which 302s to the loopback redirect_uri; the server-side
// forwarder consumes the code. Resolves once the popup has run the redirect chain.
export async function completeViaRedirect(page: Page, context: BrowserContext): Promise<void> {
  const card = page.locator('[data-oauth-workflow]');
  await expect(card).toBeVisible();
  const [popup] = await Promise.all([
    context.waitForEvent('page'),
    card.getByRole('link', { name: 'Continue sign-in' }).click(),
  ]);
  await popup.waitForLoadState('load').catch(() => {});
  await popup.close().catch(() => {});
}

// Add one account through the whole product OAuth flow (auto-redirect channel) from
// an already-loaded Pool page. Returns once the account row is visible.
export async function addAccountViaRedirect(page: Page, context: BrowserContext, request: APIRequestContext, identity: { email: string; sub: string }): Promise<void> {
  await configureIdp(request, { mode: 'redirect', email: identity.email, sub: identity.sub });
  await page.getByRole('button', { name: '+ Add account' }).first().click();
  await completeViaRedirect(page, context);
  await expect(page.locator('[data-account-id]', { hasText: identity.email })).toBeVisible({ timeout: 15_000 });
}

/* ---------------- fake upstream control (J6/J9) ---------------- */

export async function resetUpstream(request: APIRequestContext): Promise<void> { await request.post(`${UPSTREAM}/_reset`); }
export async function exhaustUpstream(request: APIRequestContext, bearers: string[] | 'all'): Promise<void> {
  await request.post(`${UPSTREAM}/_control`, { data: bearers === 'all' ? { exhaustAll: true } : { exhaust: bearers } });
}
export async function upstreamSeen(request: APIRequestContext): Promise<Record<string, number>> {
  return (await (await request.get(`${UPSTREAM}/_seen`)).json()).seen ?? {};
}

/* ---------------- CLI model traffic through the gateway (J6/J9) ---------------- */

export interface ModelRequestOptions { conversationId: string; clientId: string; operation?: 'new' | 'resume' | 'continue' | 'fork'; turnId?: string; baseUrl?: string; parentConversationId?: string }
export interface ModelResult { status: number; body: string; servedTail: string | null }

// Drive one request through the real model gateway exactly as the wrapper does:
// the conversation-identity headers are what bind a session to an account; a bearer
// tail echoed by the fake upstream identifies which account served it (J6 stickiness).
export async function sendModelRequest(request: APIRequestContext, options: ModelRequestOptions): Promise<ModelResult> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-grok-pool-client-id': options.clientId,
    'x-grok-pool-conversation-id': options.conversationId,
    'x-grok-pool-turn-id': options.turnId ?? uuid(),
    'x-grok-pool-conversation-operation': options.operation ?? 'new',
    'x-grok-pool-client-version': '0.2.93',
  };
  if (options.parentConversationId) headers['x-grok-pool-parent-conversation-id'] = options.parentConversationId;
  const res = await request.post(`${options.baseUrl ?? modelBaseUrl()}/responses`, { headers, data: { model: 'grok-4', input: 'ping' } });
  const body = await res.text();
  const match = body.match(/echo:([0-9A-Za-z_-]{1,6})/);
  return { status: res.status(), body, servedTail: match ? match[1] : null };
}

/* ---------------- read-only sqlite server-truth helpers ---------------- */

export interface DbFullAccount { id: string; label: string | null; administrative_state: string; authorization_state: string; health_state: string; weight: number; priority: number; version: number }
export function dbAllAccounts(): DbFullAccount[] {
  return readDb(db => db.prepare('SELECT id, label, administrative_state, authorization_state, health_state, weight, priority, version FROM accounts ORDER BY created_at').all()) as DbFullAccount[];
}
export function dbAuditActions(): string[] {
  return (readDb(db => db.prepare('SELECT action FROM audit_events ORDER BY observed_at').all()) as Array<{ action: string }>).map(row => row.action);
}
export interface DbAuditRow { action: string; actor_type: string; target_type: string; payload_json: string }
export function dbAuditRows(action?: string): DbAuditRow[] {
  return readDb(db => {
    const sql = 'SELECT action, actor_type, target_type, payload_json FROM audit_events';
    if (action) return db.prepare(`${sql} WHERE action = ? ORDER BY observed_at`).all(action);
    return db.prepare(`${sql} ORDER BY observed_at`).all();
  }) as DbAuditRow[];
}
export function dbSchedulerHealthByLabel(label: string): { state: string; cooldown_until: string | null; consecutive_failures: number } | undefined {
  return readDb(db => db.prepare(
    'SELECT h.state, h.cooldown_until, h.consecutive_failures FROM scheduler_health h JOIN accounts a ON a.id = h.account_id WHERE a.label = ?',
  ).get(label)) as { state: string; cooldown_until: string | null; consecutive_failures: number } | undefined;
}
// Labels of accounts currently in scheduler cooldown (state in cooldown/circuit-open).
// Used to identify the just-cooled account without assuming which account served — the
// pool may hold accounts from earlier journeys (one data dir per project for the run).
export function dbCooledLabels(): string[] {
  return (readDb(db => db.prepare(
    "SELECT a.label AS label FROM scheduler_health h JOIN accounts a ON a.id = h.account_id WHERE h.state IN ('cooldown','circuit-open')",
  ).all()) as Array<{ label: string | null }>).map(row => row.label ?? 'unlabeled');
}
export function dbAttemptCountsByLabel(): Record<string, number> {
  const rows = readDb(db => db.prepare(
    "SELECT a.label AS label, count(*) AS n FROM attempts t JOIN accounts a ON a.id = t.account_id WHERE t.state = 'completed' GROUP BY a.label",
  ).all()) as Array<{ label: string | null; n: number }>;
  return Object.fromEntries(rows.map(row => [row.label ?? 'unlabeled', row.n]));
}
// Conversation-scoped on purpose: both J6 tests reuse the same accounts (identity dedup on
// fixed emails), so an account can carry bindings from earlier tests. Querying by label +
// updated_at DESC was ambiguous whenever two bindings landed in the same second.
export function dbBindingState(conversationId: string, label: string): string | undefined {
  const row = readDb(db => db.prepare(
    'SELECT b.state AS state FROM bindings b JOIN accounts a ON a.id = b.account_id WHERE b.conversation_id = ? AND a.label = ?',
  ).get(conversationId, label)) as { state: string } | undefined;
  return row?.state;
}

// Read a specific data directory's sqlite (used by J8, which runs its own server).
export function readDbAt<T>(dataDir: string, fn: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path.resolve(dataDir, 'phase2.sqlite'), { readOnly: true });
  try { return fn(db); } finally { db.close(); }
}

/* ---------------- restartable dedicated production server (J8) ---------------- */

export interface DedicatedServer { proc: ChildProcess; origin: string; stop: () => Promise<void> }
export interface DedicatedServerConfig { dataDir: string; managementPort: number; modelPort: number; redirectPort: number }

async function waitForUrl(url: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { const res = await fetch(url); if (res.ok) return; } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`server did not become healthy at ${url} within ${timeoutMs}ms`);
}

// Launch scripts/production-server.mjs directly (mirroring playwright.e2e.config.ts's
// productionEnv) against the shared stub IdP + fake upstream, on its own ports and data
// dir, so J8 can stop and restart the exact production entry mid-test.
export async function startDedicatedServer(config: DedicatedServerConfig): Promise<DedicatedServer> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GROK_POOL_DATA_DIR: config.dataDir,
    GROK_POOL_MANAGEMENT_PORT: String(config.managementPort),
    GROK_POOL_MODEL_PORT: String(config.modelPort),
    GROK_POOL_OAUTH_REDIRECT_URI: `http://127.0.0.1:${config.redirectPort}/callback`,
    GROK_POOL_OIDC_ISSUER: IDP,
    GROK_POOL_AUTHORIZATION_ENDPOINT: `${IDP}/oauth2/authorize`,
    GROK_POOL_TOKEN_ENDPOINT: `${IDP}/oauth2/token`,
    GROK_POOL_USERINFO_ENDPOINT: `${IDP}/oauth2/userinfo`,
    GROK_POOL_UPSTREAM: `${UPSTREAM}/v1`,
    GROK_POOL_OAUTH_TRANSACTION_TTL_MS: '60000',
    GROK_POOL_OAUTH_EXPIRY_SWEEP_MS: '3000',
    // Short drain so a graceful SIGTERM releases the writer lease quickly even while a
    // browser holds the live SSE stream open (J8 restarts against the same data dir).
    GROK_POOL_SHUTDOWN_GRACE_MS: '800',
  };
  const proc = spawn('node', ['scripts/production-server.mjs'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let tail = '';
  const capture = (chunk: Buffer): void => { tail = (tail + chunk.toString()).slice(-2000); };
  proc.stdout?.on('data', capture);
  proc.stderr?.on('data', capture);
  const origin = `http://127.0.0.1:${config.managementPort}`;
  const stop = async (): Promise<void> => {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    await new Promise<void>(resolve => { proc.once('exit', () => resolve()); proc.kill('SIGTERM'); setTimeout(() => { try { proc.kill('SIGKILL'); } catch { /* already gone */ } }, 5_000); });
  };
  try { await waitForUrl(`${origin}/api/management/v1/health`); }
  catch (error) { await stop(); throw new Error(`${(error as Error).message}\n--- server output ---\n${tail}`); }
  return { proc, origin, stop };
}
