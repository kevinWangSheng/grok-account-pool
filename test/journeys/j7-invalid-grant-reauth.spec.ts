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
  await expect(detail.locator('.d-section:has(h3:text-is("Authorization"))')).toContainText('reauthorization-required');
  await expect(detail.getByRole('button', { name: 'Reauthorize' })).toBeVisible();
  await expect(detail.locator('.why')).toContainText('reauthorize');

  // Pool: the row resolves to Action needed with the reauthorize fix; verdict calls it out.
  await page.goto('/');
  const poolRow = page.locator(`[data-account-id="${accountId}"]`);
  await expect(poolRow.locator('td').nth(1)).toContainText('Action needed');
  await expect(poolRow.locator('td.whatdo')).toContainText('reauthorize');
  // The verdict flags attention (wording is singular "needs you" / plural "need you"
  // depending on how many accounts need attention in the shared pool).
  await expect(page.locator('[data-verdict="attention"]')).toContainText(/needs? you/);

  // Reauthorize: clear the injection, drive the account's own OAuth workflow to completion.
  await configureIdp(request, { invalidGrant: false, mode: 'redirect', email, sub });
  await poolRow.click();
  await detail.getByRole('button', { name: 'Reauthorize' }).click();
  await completeViaRedirect(page, context);

  // Back to Serving — server truth and the Pool row agree.
  await expect.poll(() => dbAccountByLabel(email)?.authorization_state, { timeout: 15_000 }).toBe('authorized');
  expect(dbAllAccounts().find(item => item.label === email)?.health_state).toBe('healthy');
  await page.goto('/');
  await expect(page.locator(`[data-account-id="${accountId}"]`).locator('td').nth(1)).toContainText('Serving', { timeout: 15_000 });
});
