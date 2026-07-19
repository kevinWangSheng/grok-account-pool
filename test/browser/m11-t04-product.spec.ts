import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('settings preserve typed validation, committed value, source/default, restart, write-only secret, and CLI-connect block', async ({ page }, testInfo) => {
  await page.goto('/system/settings?fixture=normal');
  await expect(page.getByRole('heading', { name: 'System', exact: true })).toBeVisible();
  // G3: System carries the "Connect the grok CLI" block.
  await expect(page.locator('[data-surface="cli-connect"]')).toContainText('Connect the grok CLI');
  await expect(page.locator('[data-surface="settings"]')).toContainText(/write-only/i);
  await expect(page.locator('[data-surface="settings"]')).toContainText('configured');
  if (testInfo.project.name === 'chromium-desktop') await page.screenshot({ path: 'docs/wiki/modules/M11-web-management-ui/evidence/M11-REDESIGN/fixture-settings.png', fullPage: true, animations: 'disabled' });

  const field = page.getByLabel('management.pageSize');
  await field.fill('500');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'committed value remains unchanged' })).toBeVisible();

  // project-shared server: pick a value that differs from whatever is stored
  const current = await field.inputValue();
  const next = current === '48' ? '49' : '48';
  await field.fill(next);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved · updateSettings' })).toBeVisible();

  const timeout = page.getByLabel('runtime.requestTimeoutMs');
  await timeout.fill((await timeout.inputValue()) === '60000' ? '61000' : '60000');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('[data-restart-required]')).toContainText('runtime.requestTimeoutMs');

  expect(await page.locator('body').innerText()).not.toMatch(/secret[_-]?value|Bearer|refresh[_-]?token/i);
});

test('restore runs preflight, exact confirmation, and tracks progress in three steps', async ({ page }) => {
  await page.goto('/system/backups?fixture=normal');
  await expect(page.locator('[data-restore-step]')).toHaveAttribute('data-restore-step', 'preflight');
  await expect(page.locator('[data-backup-id]')).toHaveCount(2);

  await page.locator('[data-backup-id]').first().getByRole('button', { name: 'Restore…' }).click();
  await expect(page.locator('[data-restore-step]')).toHaveAttribute('data-restore-step', 'confirm');
  await expect(page.locator('[data-surface="restore"]')).toContainText('writer pauses');
  const phrase = await page.locator('[data-surface="restore"] code').first().innerText();
  await page.locator('[data-surface="restore"] input[type="text"]').fill(phrase);
  await page.getByRole('button', { name: 'Confirm restore' }).click();
  await expect(page.locator('[data-restore-step]')).toHaveAttribute('data-restore-step', 'progress');
  await expect(page.locator('[data-surface="restore"]')).toContainText('succeeded');

  // cancel path returns to preflight without writing
  await page.locator('[data-backup-id]').first().getByRole('button', { name: 'Restore…' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('[data-restore-step]')).toHaveAttribute('data-restore-step', 'preflight');
});

test('diagnostics distinguish compatibility, readiness, dependencies, and redacted download', async ({ page }) => {
  await page.goto('/system/diagnostics?fixture=dependency');
  const panel = page.locator('[data-surface="diagnostics"]');
  await expect(panel).toContainText('blocked');
  await expect(panel).toContainText('durable-store');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON' }).click();
  expect((await download).suggestedFilename()).toMatch(/^grok-pool-diagnostics-/);

  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test('activity log is a cursor snapshot with filters, live-new banner, and content-free export', async ({ page }) => {
  await page.goto('/activity/log?fixture=normal');
  await expect(page.getByRole('heading', { name: 'Log', exact: true })).toBeVisible();
  await expect(page.locator('[data-surface="audit-list"] tbody tr').first()).toBeVisible();
  await expect(page.locator('[data-surface="audit-list"]')).toContainText('settings.update');

  // SSE audit.mutation ticks drive the "N new events" snapshot banner
  await expect(page.getByText(/new event/)).toBeVisible({ timeout: 8_000 });
  await page.getByRole('button', { name: 'Reload snapshot' }).click();
  await expect(page.getByText(/new event/)).toHaveCount(0);

  await page.getByLabel('Filter by action').fill('createBackup');
  await page.waitForTimeout(400);
  await expect(page.locator('[data-surface="audit-list"] tbody tr')).toHaveCount(1);

  await page.getByLabel('Filter by action').clear();
  await page.waitForTimeout(400);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSONL' }).click();
  expect((await download).suggestedFilename()).toBe('grok-pool-audit.jsonl');

  expect(await page.locator('body').innerText()).not.toMatch(/Bearer\s|refresh[_-]?token|oauth[_-]state/i);
});
