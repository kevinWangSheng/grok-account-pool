import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('settings preserve typed validation, committed value, source/default, restart, and write-only secret semantics', async ({ page }, testInfo) => {
  await page.goto('/settings?fixture=normal');
  await expect(page.getByRole('heading', { name: 'Settings workspace' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Settings records' })).toContainText('write-only');
  if (testInfo.project.name === 'chromium-desktop') await page.screenshot({ path: 'docs/wiki/modules/M11-web-management-ui/evidence/M11-T04/chromium-settings-workspace.png', fullPage: true, animations: 'disabled' });
  const field = page.getByLabel('Rows per page');
  await field.fill('500');
  await page.getByRole('button', { name: 'Save with revision check' }).click();
  await expect(page.getByRole('alert')).toContainText('committed value remains unchanged');
  await field.fill('48');
  await page.getByRole('button', { name: 'Save with revision check' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Committed' })).toContainText('updateSettings');
  expect(await page.locator('body').innerText()).not.toMatch(/secret[_-]?value|Bearer|refresh[_-]?token/i);
});

test('restore requires exact preflight-scoped confirmation and returns focus-safe cancel/confirm controls', async ({ page }) => {
  await page.goto('/backups?fixture=normal');
  await expect(page.getByText('RESTORE PREFLIGHT')).toBeVisible();
  await page.getByRole('button', { name: 'Restore from selected backup' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('writer pause, atomic data replacement');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('textbox').fill('RESTORE bak_20260717_1240');
  await dialog.getByRole('button', { name: 'Confirm exact operation' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Committed' })).toContainText('confirmRestore');
});

test('diagnostics distinguish compatibility, readiness, dependencies, audit, and redacted download', async ({ page }) => {
  await page.goto('/diagnostics?fixture=dependency');
  await expect(page.getByRole('region', { name: 'Diagnostics summary metrics' })).toContainText('blocked');
  await expect(page.getByRole('region', { name: 'Diagnostics records' })).toContainText('Writer lease unavailable');
  await page.getByRole('button', { name: 'Download redacted diagnostics' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Committed' })).toContainText('downloadDiagnostics');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
