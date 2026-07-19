import { test, expect } from '@playwright/test';
import { resetIdp, configureIdp, listAccounts, dbAccountByLabel, completeViaRedirect } from './_helpers';

// J4: remove an account (disable → one-click confirm, no typed phrase) → it leaves the
// list → re-add the SAME identity → it is resurrected enabled with the same account id
// and its label intact. Regression for the real-walkthrough bug (removed account
// re-added, authorized, but invisible forever).
test('J4 remove then re-add the same identity resurrects it enabled with the same id', async ({ page, context, request }) => {
  await resetIdp(request);
  const email = 'j4.user@example.test';
  await configureIdp(request, { mode: 'redirect', email, sub: 'sub-j4' });

  // Add.
  await page.goto('/accounts');
  await page.getByRole('button', { name: '+ Add account' }).first().click();
  await completeViaRedirect(page, context);
  const row = page.locator('[data-account-id]', { hasText: email });
  await expect(row).toBeVisible({ timeout: 15_000 });
  const originalId = dbAccountByLabel(email)?.id;
  expect(originalId).toBeTruthy();

  // Remove is a disable-then-remove flow; the confirm is one-click (no typed phrase).
  await row.click();
  const detail = page.locator('[data-surface="account-detail"]');
  await detail.getByRole('button', { name: 'Disable' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'updateAccount' })).toBeVisible();
  await detail.getByRole('button', { name: 'Remove…' }).click();
  const dialog = page.getByRole('alertdialog');
  const confirm = dialog.getByRole('button', { name: 'Remove account' });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'Removed' })).toBeVisible({ timeout: 15_000 });

  // Gone from the default list (both UI and API).
  await expect(page.locator('[data-account-id]', { hasText: email })).toHaveCount(0, { timeout: 15_000 });
  expect((await listAccounts(request)).items.some(account => account.label === email)).toBeFalsy();

  // Re-add the SAME identity.
  await configureIdp(request, { mode: 'redirect', email, sub: 'sub-j4' });
  await page.getByRole('button', { name: '+ Add account' }).first().click();
  await completeViaRedirect(page, context);
  await expect(page.locator('[data-account-id]', { hasText: email })).toBeVisible({ timeout: 15_000 });

  // Resurrected: same id, enabled, label intact, authorized.
  const resurrected = dbAccountByLabel(email);
  expect(resurrected?.id).toBe(originalId);
  expect(resurrected?.administrative_state).toBe('enabled');
  expect(resurrected?.authorization_state).toBe('authorized');
  expect((await listAccounts(request)).items.find(account => account.label === email)?.authorization).toBe('authorized');
});
