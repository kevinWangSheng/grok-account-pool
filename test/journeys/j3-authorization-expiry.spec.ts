import { test, expect } from '@playwright/test';
import { resetIdp, configureIdp, dbOauthTransactionStatuses } from './_helpers';

// J3: start an authorization, never complete it, and confirm the card flips to
// expired at countdown zero, the transaction is persisted 'expired' on disk (server
// sweep), and Start over yields a fresh pending workflow.
// The OAuth transaction TTL floor is 60s, so this journey necessarily runs ~1 minute.
test('J3 authorization expires at countdown zero, persists expired on disk, and start over works', async ({ page, request }) => {
  await resetIdp(request);
  await configureIdp(request, { mode: 'redirect', email: 'j3.user@example.test', sub: 'sub-j3' });

  await page.goto('/accounts');
  await page.getByRole('button', { name: '+ Add account' }).first().click();
  const card = page.locator('[data-oauth-workflow]');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Authorization in progress');

  // Wait out the TTL. The card flips to expired locally at countdown zero (and the
  // poller confirms it server-side).
  await expect(card).toContainText('expired', { timeout: 90_000 });

  // On-disk truth: the expiry sweep persists status='expired'.
  await expect.poll(() => dbOauthTransactionStatuses().includes('expired'), { timeout: 15_000, message: 'expired persisted on disk' }).toBeTruthy();

  // Start over yields a fresh pending workflow.
  await card.getByRole('button', { name: 'Start over' }).click();
  await expect(page.locator('[data-oauth-workflow]')).toContainText('Authorization in progress');
});
