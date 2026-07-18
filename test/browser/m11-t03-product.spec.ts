import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('request, session, migration, and usage workspaces expose privacy-safe causal state', async ({ page }, testInfo) => {
  await page.goto('/requests?fixture=normal');
  await expect(page.getByRole('heading', { name: 'Requests workspace' })).toBeVisible();
  await expect(page.getByText('Content-free request envelopes')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Requests records' })).toContainText('complete boundary');
  if (testInfo.project.name === 'chromium-desktop') await page.screenshot({ path: 'docs/wiki/modules/M11-web-management-ui/evidence/M11-T03/chromium-requests-workspace.png', fullPage: true, animations: 'disabled' });
  await page.getByLabel('Search requests').fill('retrying');
  await page.getByRole('button', { name: 'Apply server filter' }).click();
  await expect(page).toHaveURL(/search=retrying/);
  await page.getByRole('button', { name: 'Export content-free JSONL' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Committed' })).toContainText('exportRequests');

  await page.goto('/sessions?fixture=unknown');
  await expect(page.getByText('Unknown values remain unknown')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Sessions records' })).toContainText('Process restart');

  await page.goto('/recovery?fixture=normal');
  await expect(page.getByRole('region', { name: 'Recovery records' })).toContainText('source preserved');
  await page.getByRole('button', { name: 'Recover safely' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Committed' })).toContainText('recoverMigration');
});

test('usage visualization has an equivalent table and explicit source quality', async ({ page }) => {
  await page.goto('/usage?fixture=normal');
  await expect(page.getByRole('img', { name: /2 usage groups; exact values and quality/ })).toBeVisible();
  const table = page.getByRole('table', { name: 'Tabular alternative for usage groups' });
  await expect(table).toContainText('1.14M');
  await expect(table).toContainText('authoritative');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations).toEqual([]);
});

test('T03 bounded empty/partial/large states and responsive privacy boundary remain explicit', async ({ page }) => {
  await page.goto('/requests?fixture=empty');
  await expect(page.getByRole('heading', { name: /No requests/ })).toBeVisible();
  await page.goto('/requests?fixture=partial');
  await expect(page.getByText('Some sources are outside retention')).toBeVisible();
  await page.goto('/requests?fixture=large');
  await page.getByRole('button', { name: 'Load next bounded page' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'duplicate cursors suppressed' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(await page.locator('body').innerText()).not.toMatch(/prompt|response body|Bearer|oauth[_-]?state|\/Users\//i);
});
