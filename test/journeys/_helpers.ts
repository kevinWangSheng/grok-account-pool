// Shared helpers for L2 journey e2e. Server truth is read two ways: the management
// API (GET endpoints, no protection token needed) and, for on-disk assertions, a
// read-only node:sqlite connection to the production data directory (WAL mode allows
// concurrent reads while the server holds the writer lease).

import { type APIRequestContext, type BrowserContext, type Page, expect, test } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

export const IDP = 'http://127.0.0.1:4260';
export const UPSTREAM = 'http://127.0.0.1:4261';

// Each project runs its own production server with its own data dir; resolve the
// sqlite path for the currently-running project so on-disk reads hit the right pool.
const DATA_DIR_BY_PROJECT: Record<string, string> = { 'chromium-e2e': '.local/e2e/chromium', 'webkit-e2e': '.local/e2e/webkit' };
function dbPath(): string {
  const project = test.info().project.name;
  return path.resolve(DATA_DIR_BY_PROJECT[project] ?? '.local/e2e/chromium', 'phase2.sqlite');
}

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
