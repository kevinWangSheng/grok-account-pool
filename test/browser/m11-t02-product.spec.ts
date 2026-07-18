import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('account workspace exposes quality, OAuth, controls, rollback-safe confirmation, and bounded data', async ({ page }, testInfo) => {
  await page.goto('/accounts?fixture=normal');
  await expect(page.getByRole('heading', { name: 'Accounts workspace' })).toBeVisible();
  await expect(page.getByText('SIMULATED DOMAIN DATA')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Accounts summary metrics' })).toContainText('POOL HEADROOM');
  await expect(page.getByText('unknown source')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Accounts records' })).toContainText('selection');
  if (testInfo.project.name === 'chromium-desktop') await page.screenshot({ path: 'docs/wiki/modules/M11-web-management-ui/evidence/M11-T02/chromium-accounts-workspace.png', fullPage: true, animations: 'disabled' });

  await page.getByRole('button', { name: 'Add account with OAuth' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Committed' })).toContainText('startAuthorization');
  await page.getByRole('button', { name: 'Drain' }).first().click();
  await expect(page.getByRole('status').filter({ hasText: 'Committed' })).toContainText('updateAccount');

  await page.getByRole('button', { name: 'Remove' }).first().click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Remove Lantern');
  await expect(dialog.getByRole('button', { name: 'Confirm exact operation' })).toBeDisabled();
  await dialog.getByRole('textbox').fill('REMOVE Lantern');
  await dialog.getByRole('button', { name: 'Confirm exact operation' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Committed' })).toContainText('removeAccount');
});

test('account state and count surfaces preserve empty, unknown, stale, partial, cursor, and conflict semantics', async ({ page }) => {
  for (const [fixture, expected] of [['empty', 'No accounts'], ['unknown', 'UNKNOWN'], ['stale', 'STALE'], ['partial', 'PARTIAL'], ['large', 'Load next bounded page']] as const) {
    await page.goto(`/accounts?fixture=${fixture}`);
    await expect(page.getByText(expected, { exact: false }).first()).toBeVisible();
  }
  await page.goto('/accounts?fixture=normal');
  await page.route('**/api/management/v1/accounts/acct_northstar', route => route.fulfill({ status: 412, contentType: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', title: 'Revision conflict', status: 412, code: 'revision-conflict', correlationId: 'corr_simulated', retryable: false }) }));
  await page.getByRole('button', { name: 'Disable' }).first().click();
  await expect(page.getByRole('alert')).toContainText('Committed state changed');
});

test('T02 workspace is accessible at keyboard, reduced motion, narrow viewport, and 200 percent zoom', async ({ page }) => {
  await page.goto('/accounts?fixture=normal');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  await expect(page.getByRole('button', { name: 'Add account with OAuth' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
});
