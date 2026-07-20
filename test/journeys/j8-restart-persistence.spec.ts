import { test, expect } from '@playwright/test';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import {
  resetIdp, configureIdp, completeViaRedirect, startDedicatedServer, readDbAt, type DedicatedServer,
} from './_helpers';

// Distinct ports per project so the two serialized projects never contend on the
// dedicated server's management/model/redirect sockets.
const PORTS: Record<string, { mgmt: number; model: number; redirect: number }> = {
  'chromium-e2e': { mgmt: 4290, model: 4291, redirect: 4292 },
  'webkit-e2e': { mgmt: 4293, model: 4294, redirect: 4295 },
};

interface DbSnapshot { total: number; account?: { label: string | null; weight: number; administrative_state: string; authorization_state: string; credential: number } }
function snapshot(dataDir: string): DbSnapshot {
  return readDbAt(dataDir, db => {
    const rows = db.prepare("SELECT id, label, weight, administrative_state, authorization_state FROM accounts WHERE administrative_state <> 'removed'").all() as Array<{ id: string; label: string | null; weight: number; administrative_state: string; authorization_state: string }>;
    const account = rows[0];
    const credential = account ? (db.prepare('SELECT count(*) AS n FROM credential_references WHERE account_id = ?').get(account.id) as { n: number }).n : 0;
    return { total: rows.length, account: account ? { label: account.label, weight: account.weight, administrative_state: account.administrative_state, authorization_state: account.authorization_state, credential } : undefined };
  });
}

// J8: add an account, label + reweight it, and leave a second authorization in-flight;
// then stop and restart the REAL production server against the same data dir. After the
// restart accounts/labels/weights/states/credentials survive, and the in-flight pending
// authorization did NOT resurrect into a phantom account.
test('J8 restart persistence: account/label/weight/state/credential survive, pending authorization does not resurrect', async ({ page, context, request }) => {
  test.slow();
  const { mgmt, model, redirect } = PORTS[test.info().project.name] ?? PORTS['chromium-e2e'];
  const dataDir = path.resolve(`.local/e2e/j8-${test.info().project.name}`);
  await rm(dataDir, { recursive: true, force: true });
  await resetIdp(request);

  const email = 'j8.user@example.test';
  const renamed = 'j8 persisted account';
  let server: DedicatedServer | null = null;
  try {
    server = await startDedicatedServer({ dataDir, managementPort: mgmt, modelPort: model, redirectPort: redirect });

    // Add the first account through the full OAuth flow on the dedicated origin.
    await configureIdp(request, { mode: 'redirect', email, sub: 'sub-j8' });
    await page.goto(`${server.origin}/accounts`);
    await page.getByRole('button', { name: 'Add account' }).first().click();
    await completeViaRedirect(page, context);
    const row = page.locator('[data-account-id]', { hasText: email });
    await expect(row).toBeVisible({ timeout: 15_000 });

    // Rename + reweight via the detail.
    await row.click();
    const detail = page.locator('[data-surface="account-detail"]');
    await detail.getByRole('button', { name: 'Rename' }).click();
    await page.locator('#account-edit').fill(renamed);
    await detail.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved · updateAccount' })).toBeVisible({ timeout: 15_000 });
    await detail.getByRole('button', { name: 'Adjust weight' }).click();
    await page.locator('#account-edit').fill('7');
    await detail.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved · updateAccount' })).toBeVisible({ timeout: 15_000 });

    // Leave a SECOND authorization in-flight (pending, never completed).
    await page.getByRole('button', { name: 'Add account' }).first().click();
    await expect(page.locator('[data-oauth-workflow]')).toContainText('Authorization in progress', { timeout: 15_000 });

    // Pre-restart truth.
    const before = snapshot(dataDir);
    expect(before.total).toBe(1);
    expect(before.account?.label).toBe(renamed);
    expect(before.account?.weight).toBe(7);
    expect(before.account?.authorization_state).toBe('authorized');
    expect(before.account?.credential).toBe(1);

    // Drop the browser's live SSE stream so the server's graceful drain completes fast,
    // then restart the exact production entry against the same data dir.
    await page.goto('about:blank');
    await server.stop();
    server = await startDedicatedServer({ dataDir, managementPort: mgmt, modelPort: model, redirectPort: redirect });

    // On-disk truth survives, and the pending authorization did not become an account.
    const after = snapshot(dataDir);
    expect(after.total, 'pending authorization must not resurrect into a second account').toBe(1);
    expect(after.account?.label).toBe(renamed);
    expect(after.account?.weight).toBe(7);
    expect(after.account?.administrative_state).toBe('enabled');
    expect(after.account?.authorization_state).toBe('authorized');
    expect(after.account?.credential, 'credential survives restart').toBe(1);

    // UI truth after restart: the labeled, serving account is present; no stray OAuth card.
    await page.goto(`${server.origin}/accounts`);
    const restoredRow = page.locator('[data-account-id]', { hasText: renamed });
    await expect(restoredRow).toBeVisible({ timeout: 15_000 });
    await expect(restoredRow.locator('[data-status="active"]')).toBeVisible();
    await expect(page.locator('[data-account-id]')).toHaveCount(1);
  } finally {
    await server?.stop();
  }
});
