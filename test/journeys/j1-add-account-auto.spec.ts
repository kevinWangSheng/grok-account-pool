import { test, expect } from '@playwright/test';
import { resetIdp, configureIdp, listAccounts, dbAccountByLabel, completeViaRedirect } from './_helpers';

// J1: empty pool → Add account → auto-redirect completion → account appears,
// labeled by the id_token/userinfo email, and serving. Runs first (workers:1) so the
// empty-pool assertion holds.
test('J1 empty pool, add account via auto redirect, labeled by email and serving', async ({ page, context, request }) => {
  await resetIdp(request);
  const email = 'j1.user@example.test';
  await configureIdp(request, { mode: 'redirect', email, sub: 'sub-j1' });

  await page.goto('/accounts');
  expect((await listAccounts(request)).total).toBe(0);
  await expect(page.locator('[data-surface="accounts-list"]')).toContainText('pool is empty');

  await page.getByRole('button', { name: 'Add account' }).first().click();
  await completeViaRedirect(page, context);

  // UI truth: the account appears, labeled by email, authorized.
  const row = page.locator('[data-account-id]', { hasText: email });
  await expect(row).toBeVisible({ timeout: 15_000 });
  // Selector-only migration: the raw authorization enum now lives in the account
  // detail (the row shows the resolved STATUS badge). Open the detail to read it.
  await row.click();
  const detail = page.locator('[data-surface="account-detail"]');
  await expect(detail).toContainText('authorized');
  await expect(detail.locator('[data-status="active"]')).toBeVisible();

  // Server truth: management API + on-disk sqlite agree.
  const after = await listAccounts(request);
  expect(after.total).toBe(1);
  expect(after.items[0].label).toBe(email);
  expect(after.items[0].authorization).toBe('authorized');
  const dbRow = dbAccountByLabel(email);
  expect(dbRow?.administrative_state).toBe('enabled');
  expect(dbRow?.authorization_state).toBe('authorized');
});
