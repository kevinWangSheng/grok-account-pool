import { test, expect } from '@playwright/test';
import {
  resetIdp, resetUpstream, configureIdp, addAccountViaRedirect, completeViaRedirect,
  dbAccountByLabel, dbAllAccounts,
} from './_helpers';

// J7: a token refresh is rejected with invalid_grant → the account flips to
// reauthorization-required, the Pool WHAT-TO-DO carries the reauthorize fix and the
// detail offers Reauthorize; completing reauthorization restores it to Serving.
test('J7 invalid_grant on refresh drives reauthorization-required, and Reauthorize restores serving', async ({ page, context, request }) => {
  await resetIdp(request);
  await resetUpstream(request);
  const email = 'j7.user@example.test';
  const sub = 'sub-j7';

  await page.goto('/accounts');
  await addAccountViaRedirect(page, context, request, { email, sub });
  const row = page.locator('[data-account-id]', { hasText: email });
  const accountId = await row.getAttribute('data-account-id');
  expect(accountId).toBeTruthy();

  // Inject invalid_grant, then trigger a refresh from the detail. The server transitions
  // the account and surfaces an error; reload to read the settled state.
  await configureIdp(request, { invalidGrant: true });
  await row.click();
  const detail = page.locator('[data-surface="account-detail"]');
  await detail.getByRole('button', { name: 'Refresh authorization' }).click();
  await expect(page.getByRole('status').filter({ hasText: "Couldn't" })).toBeVisible({ timeout: 15_000 });

  // Server truth: refresh rejection put the account in reauthorization-required.
  await expect.poll(() => dbAccountByLabel(email)?.authorization_state, { timeout: 15_000 }).toBe('reauthorization-required');

  // Detail (after reload) shows the raw state + the Reauthorize action + the plain fix.
  await page.reload();
  await expect(detail.locator('section:has(h3:text-is("Authorization"))')).toContainText('reauthorization-required');
  await expect(detail.getByRole('button', { name: 'Reauthorize' })).toBeVisible();
  await expect(detail.locator('[data-surface="why-not-serving"]')).toContainText('reauthorize');

  // Accounts row: resolved STATUS is reauth, and the row's one-line reason names the fix;
  // the Dashboard accounts header counts it as unavailable (M11-T05 R2 header:
  // "N registered · N active · N unavailable") and the Accounts nav pill still badges it.
  const poolRow = page.locator(`[data-account-id="${accountId}"]`);
  await expect(poolRow.locator('[data-status="reauth"]')).toBeVisible();
  await expect(poolRow).toContainText(/reauthorize/i);
  await page.goto('/');
  await expect(page.locator('[data-surface="dashboard-accounts"] [data-metric="account-counts"]')).toContainText(/[1-9] unavailable/);
  await expect(page.locator('[data-nav="accounts"]')).toContainText(/[1-9]/);

  // Reauthorize: clear the injection, drive the account's own OAuth workflow to completion.
  await configureIdp(request, { invalidGrant: false, mode: 'redirect', email, sub });
  await page.goto('/accounts');
  await poolRow.click();
  await detail.getByRole('button', { name: 'Reauthorize' }).click();
  await completeViaRedirect(page, context);

  // Back to Serving — server truth and the Accounts row agree.
  await expect.poll(() => dbAccountByLabel(email)?.authorization_state, { timeout: 15_000 }).toBe('authorized');
  expect(dbAllAccounts().find(item => item.label === email)?.health_state).toBe('healthy');
  await page.goto('/accounts');
  await expect(page.locator(`[data-account-id="${accountId}"] [data-status="active"]`)).toBeVisible({ timeout: 15_000 });
});
