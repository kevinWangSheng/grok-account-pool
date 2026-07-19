import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('activity requests/sessions/migrations expose privacy-safe causal state with full-width attempts', async ({ page }, testInfo) => {
  await page.goto('/activity/requests?fixture=normal');
  await expect(page.getByRole('heading', { name: 'Requests', exact: true })).toBeVisible();
  await expect(page.locator('[data-surface="requests-list"] tbody tr')).toHaveCount(4);
  await expect(page.locator('[data-surface="requests"]')).toHaveAttribute('data-data-source', 'fixture');
  if (testInfo.project.name === 'chromium-desktop') await page.screenshot({ path: 'docs/wiki/modules/M11-web-management-ui/evidence/M11-REDESIGN/fixture-requests.png', fullPage: true, animations: 'disabled' });

  // detail: attempts render full-width (G2) and answer "did this failure have side effects"
  await page.locator('[data-surface="requests-list"] tbody tr', { hasText: 'req-3ac0d7b2e' }).click();
  const detail = page.locator('[data-surface="request-detail"]');
  await expect(detail).toContainText('side effect');
  await expect(detail).toContainText('partial-output');
  await expect(detail.locator('a', { hasText: 'acct-c47d19e6f8a2b530' })).toBeVisible();

  // retention gap is explicit, never silent
  await page.locator('[data-surface="requests-list"] tbody tr', { hasText: 'req-7d02e8c3f' }).click();
  await expect(page.locator('[data-completeness="retention-gap"]')).toContainText('aged out of retention');

  // server-side search + export with backend-provided filename
  await page.getByLabel('Search requests').fill('req-8f21');
  await page.waitForTimeout(500);
  await expect(page.locator('[data-surface="requests-list"] tbody tr')).toHaveCount(1);
  await page.getByLabel('Search requests').clear();
  await page.waitForTimeout(500);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSONL' }).click();
  expect((await download).suggestedFilename()).toBe('grok-pool-requests.jsonl');

  await page.goto('/activity/sessions?fixture=normal');
  await expect(page.locator('[data-surface="sessions-list"] tbody tr')).toHaveCount(3);
  await expect(page.locator('[data-surface="session-detail"]')).toContainText('Binding');
  await expect(page.locator('[data-surface="session-detail"]')).toContainText('acct-3f9a2c81d4e5b706');

  await page.goto('/activity/sessions/migrations?fixture=normal');
  await expect(page.locator('[data-surface="migrations-list"] tbody tr')).toHaveCount(2);
  await page.locator('[data-surface="migrations-list"] tbody tr', { hasText: 'mig-12de34ab' }).click();
  const migration = page.locator('[data-surface="migration-detail"]');
  await expect(migration).toHaveAttribute('data-surface-state', 'recovery');
  await expect(migration).toContainText('Needs a manual step');
  await page.getByRole('button', { name: 'Recover now' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'recoverMigration' })).toBeVisible();
});

test('activity usage keeps an equivalent table, honest unknowns, and explicit quality', async ({ page }) => {
  await page.goto('/activity/usage?fixture=normal');
  await expect(page.getByRole('heading', { name: 'Usage', exact: true })).toBeVisible();
  const analytics = page.locator('[data-surface="usage-analytics"]');
  await expect(analytics).toBeVisible();
  // every CSS bar has an adjacent number; unattributed stays unknown, never zero
  await expect(analytics.locator('tbody tr').first()).toContainText('986k');
  await expect(analytics.getByText(/\+37 unk/).first()).toBeVisible();
  await expect(analytics).toContainText('unattributed');
  await expect(page.locator('[data-surface="quota-history"]')).toContainText('remaining-percent');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations).toEqual([]);
});

test('T03 bounded empty/large states and responsive privacy boundary remain explicit', async ({ page }) => {
  await page.goto('/activity/requests?fixture=empty');
  await expect(page.locator('[data-surface="requests-list"]')).toHaveAttribute('data-surface-state', 'empty');
  await expect(page.getByText('No requests yet')).toBeVisible();

  await page.goto('/activity/requests?fixture=large');
  await expect(page.locator('[data-surface="requests-list"] tbody tr')).toHaveCount(50);
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.locator('[data-surface="requests-list"] tbody tr')).toHaveCount(100);
  await expect(page.locator('[data-page-cursor]')).not.toHaveAttribute('data-page-cursor', '');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  expect(await page.locator('body').innerText()).not.toMatch(/prompt|response body|Bearer|oauth[_-]?state|\/Users\//i);
});
