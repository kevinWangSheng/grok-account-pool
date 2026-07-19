import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('pool merges overview + accounts with verdict, resolved status, filters, OAuth, controls, and rollback-safe confirmation', async ({ page }, testInfo) => {
  await page.goto('/?fixture=normal');
  await expect(page.getByRole('heading', { name: 'Pool', exact: true })).toBeVisible();
  await expect(page.locator('[data-surface="pool"]')).toHaveAttribute('data-data-source', 'fixture');
  await expect(page.locator('[data-surface="accounts-list"] tbody tr')).toHaveCount(6);
  // G7 verdict line, client-derived from the same rollup as the nav badge.
  await expect(page.locator('[data-verdict]')).toHaveAttribute('data-verdict', 'attention');
  await expect(page.locator('[data-verdict]')).toContainText('need');
  // attention/serving/off counts are client-derived from loaded accounts —
  // the dashboard's own attention field (5) must NOT leak into the UI
  await expect(page.locator('[data-nav="/"] .n')).toHaveText('2');
  await expect(page.locator('.crumb .sub')).toContainText('2 serving');
  await expect(page.locator('.crumb .sub')).toContainText('2 need attention');
  const seg = page.locator('[data-filter] .seg');
  await expect(seg.getByRole('button', { name: 'All 6' })).toBeVisible();
  await expect(seg.getByRole('button', { name: 'Attention 2' })).toBeVisible();
  await seg.getByRole('button', { name: 'Attention 2' }).click();
  await expect(page.locator('[data-surface="accounts-list"] tbody tr')).toHaveCount(2);
  await seg.getByRole('button', { name: 'Off 2' }).click();
  await expect(page.locator('[data-surface="accounts-list"] tbody tr')).toHaveCount(2);
  await seg.getByRole('button', { name: /All/ }).click();
  if (testInfo.project.name === 'chromium-desktop') await page.screenshot({ path: 'docs/wiki/modules/M11-web-management-ui/evidence/M11-REDESIGN/fixture-pool.png', fullPage: true, animations: 'disabled' });

  // OAuth start from the detail drawer of an account needing reauth
  await page.locator('[data-account-id="acct-91e5d3b7a0c4f682"]').click();
  await expect(page.locator('[data-surface="account-detail"]')).toContainText('Why it isn\'t serving');
  await page.getByRole('button', { name: 'Reauthorize' }).click();
  await expect(page.locator('[data-oauth-workflow]')).toBeVisible();
  await expect(page.locator('[data-oauth-workflow]')).toContainText('Authorization in progress');
  await page.locator('[data-oauth-workflow]').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('[data-oauth-workflow]')).toContainText('cancelled');

  // protected control with committed feedback
  await page.locator('[data-account-id="acct-3f9a2c81d4e5b706"]').click();
  await page.getByRole('button', { name: 'Drain' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toContainText('updateAccount');

  // destructive confirmation: one explicit click confirms, no typed phrase
  await page.locator('[data-account-id="acct-d2c7e491b5f0a368"]').click();
  await page.getByRole('button', { name: 'Remove…' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Remove “retired-old” from the pool?');
  await expect(dialog).toContainText('Deleted from the vault');
  const confirm = dialog.getByRole('button', { name: 'Remove account' });
  await expect(confirm).toBeEnabled();
  // Hover must keep the solid danger background — .btn:hover once repainted it
  // to the surface color, rendering white-on-white (user-reported).
  await confirm.hover();
  const hoverColors = await confirm.evaluate(element => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, text: style.color };
  });
  expect(hoverColors.background).not.toBe(hoverColors.text);
  expect(['rgb(193, 18, 31)', 'rgb(248, 81, 73)']).toContain(hoverColors.background);
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'Removed' })).toContainText('retired-old');
  await expect(page.locator('[data-surface="accounts-list"] tbody tr')).toHaveCount(5);
});

test('authorization card flips to expired the moment the countdown reaches zero (G13)', async ({ page }) => {
  await page.clock.install();
  await page.goto('/?fixture=normal');
  await page.locator('[data-account-id="acct-91e5d3b7a0c4f682"]').click();
  await page.getByRole('button', { name: 'Reauthorize' }).click();
  await expect(page.locator('[data-oauth-workflow]')).toContainText('Authorization in progress');
  // Fixture workflows expire in 600s; the server keeps reporting pending, so this
  // proves the card expires locally instead of showing "expires in 00:00" forever.
  await page.clock.fastForward(601_000);
  await expect(page.locator('[data-oauth-workflow]')).toContainText('Authorization expired');
  await expect(page.locator('[data-oauth-workflow]')).toContainText('expired before sign-in completed');
  await expect(page.locator('[data-oauth-workflow]').getByRole('button', { name: 'Start over' })).toBeVisible();
});

test('pool state surfaces preserve empty, unknown, stale, partial, cursor, and conflict semantics', async ({ page }) => {
  await page.goto('/?fixture=empty');
  await expect(page.locator('[data-surface="accounts-list"]')).toHaveAttribute('data-surface-state', 'empty');
  await expect(page.getByText('No accounts yet')).toBeVisible();

  await page.goto('/?fixture=unknown');
  // C2 + G4: an unknown quota renders the word "unknown" (never a number) with a
  // one-line absence reason in the detail — raw enums live in the detail now.
  await page.locator('[data-account-id="acct-91e5d3b7a0c4f682"]').click();
  await expect(page.locator('[data-surface="account-detail"]').getByText('unknown').first()).toBeVisible();

  await page.goto('/?fixture=stale');
  await expect(page.locator('[data-surface="accounts-list"]')).toBeVisible();

  await page.goto('/?fixture=partial');
  await expect(page.locator('[data-surface="accounts-list"]')).toHaveAttribute('data-surface-state', 'retrying');
  await expect(page.getByText('Retrying…')).toBeVisible();

  await page.goto('/?fixture=large');
  await expect(page.locator('[data-surface="accounts-list"] tbody tr')).toHaveCount(50);
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.locator('[data-surface="accounts-list"] tbody tr')).toHaveCount(100);
  await expect(page.locator('[data-page-cursor]')).toHaveAttribute('data-page-cursor', '');

  // 412 conflict keeps the operator's input and offers review
  await page.goto('/?fixture=normal');
  await page.route('**/api/management/v1/accounts/acct-3f9a2c81d4e5b706', route => {
    if (route.request().method() === 'PATCH') return route.fulfill({ status: 412, contentType: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', title: 'Revision conflict', status: 412, code: 'revision-conflict', correlationId: 'corr_simulated', retryable: false }) });
    return route.continue();
  });
  await page.locator('[data-account-id="acct-3f9a2c81d4e5b706"]').click();
  await page.getByRole('button', { name: 'Adjust weight' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('[data-surface="account-detail"]')).toHaveAttribute('data-surface-state', 'conflict');
  await expect(page.getByText(/changed while you were editing/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Discard my edits' })).toBeVisible();
});

test('T02 pool is accessible at keyboard, reduced motion, narrow viewport, and 200 percent zoom', async ({ page }) => {
  await page.goto('/?fixture=normal');
  const light = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(light.violations).toEqual([]);
  await page.getByLabel('Toggle color theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const dark = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(dark.violations).toEqual([]);
  await page.getByLabel('Toggle color theme').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  await expect(page.getByRole('button', { name: '+ Add account' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
});
