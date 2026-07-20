import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// REDESIGN_V3 §8-7 verification exit: System (Settings/Backups/Diagnostics) e2e.
//
// NOTE (component-reachability caveat): SystemV3Page is not yet wired into App.tsx's
// router — a parallel task owns that wiring. Until it lands, `/system/*` renders the
// legacy SystemPage, so these specs cannot be run green today. The assertions below
// target SystemV3's actual anchors (data-surface="system-settings" / "system-backups" /
// "system-diagnostics", data-action values carried over unchanged from the old page) so
// they're ready to run as soon as the route swap merges. This round's verification exit
// is `npx tsc --noEmit` only, per the task brief; do not report this file's tests as
// passing until someone runs them post-wiring.

const settings = (page: import('@playwright/test').Page) => page.locator('[data-surface="system-settings"]');
const backups = (page: import('@playwright/test').Page) => page.locator('[data-surface="system-backups"]');
const restorePanel = (page: import('@playwright/test').Page) => page.locator('[data-surface="restore"]');
const diagnostics = (page: import('@playwright/test').Page) => page.locator('[data-surface="system-diagnostics"]');

test('settings reads current values and saves a change through compare-and-swap', async ({ page }) => {
  await page.goto('/system/settings');
  await expect(settings(page)).toHaveAttribute('data-surface-state', 'ready');
  const rateLimit = page.getByLabel('management.rateLimit');
  await expect(rateLimit).toHaveValue('900');
  await rateLimit.fill('950');
  await settings(page).locator('[data-action="updateSettings"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved · updateSettings' })).toBeVisible();
  // revision advances after a successful compare-and-swap write.
  await expect(settings(page)).toContainText('revision-19');
});

test('settings validates numeric range and shows a conflict panel on stale If-Match', async ({ page }) => {
  await page.goto('/system/settings');
  const pageSize = page.getByLabel('management.pageSize');
  await pageSize.fill('999');
  await settings(page).locator('[data-action="updateSettings"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'must be a whole number from 1 through 200' })).toBeVisible();
  await pageSize.fill('50');

  // Bump the settings revision behind the UI's back, then save with the now-stale revision.
  const bumped = await page.request.patch('/api/management/v1/settings', { data: { changes: { 'management.rateLimit': 901 } } });
  expect(bumped.ok()).toBe(true);
  const rateLimit = page.getByLabel('management.rateLimit');
  await rateLimit.fill('905');
  await settings(page).locator('[data-action="updateSettings"]').click();
  await expect(settings(page)).toHaveAttribute('data-surface-state', 'conflict');
  await expect(page.getByRole('alert')).toContainText('changed while you were editing');
});

test('write-only secret replace flow requires the Replace… affordance and a minimum length', async ({ page }) => {
  await page.goto('/system/settings');
  await expect(settings(page).locator('[data-action="replaceSecret"]')).toBeVisible();
  await settings(page).locator('[data-action="replaceSecret"]').click();
  const secretInput = page.getByLabel('Replace oauth.clientSecret');
  await secretInput.fill('short');
  await settings(page).locator('[data-action="updateSettings"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'at least 16 characters' })).toBeVisible();
});

test('backups: create records a new row, restore stepper reaches confirm', async ({ page }) => {
  await page.goto('/system/backups');
  await expect(backups(page)).toHaveAttribute('data-surface-state', 'ready');
  const rowsBefore = await backups(page).locator('[data-backup-id]').count();
  await backups(page).locator('[data-action="createBackup"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved · createBackup' })).toBeVisible();
  await expect(backups(page).locator('[data-backup-id]')).toHaveCount(rowsBefore + 1);

  const firstRow = backups(page).locator('[data-backup-id]').first();
  await firstRow.locator('[data-action="preflightRestore"]').click();
  await expect(restorePanel(page)).toHaveAttribute('data-surface-state', 'destructive-confirmation');
  await expect(restorePanel(page)).toHaveAttribute('data-restore-step', 'confirm');
  const backupId = await firstRow.getAttribute('data-backup-id');
  const phraseInput = page.locator('#restore-phrase');
  await phraseInput.fill(`restore ${backupId}`);
  const confirmButton = restorePanel(page).locator('[data-action="confirmRestore"]');
  await expect(confirmButton).toBeEnabled();
  await confirmButton.click();
  await expect(restorePanel(page)).toHaveAttribute('data-restore-step', 'progress');
});

test('diagnostics renders compatibility/health/readiness/observability and downloads a redacted JSON', async ({ page }) => {
  await page.goto('/system/diagnostics');
  await expect(diagnostics(page)).toHaveAttribute('data-surface-state', 'ready');
  await expect(diagnostics(page)).toContainText('Compatibility');
  await expect(diagnostics(page)).toContainText('Health');
  await expect(diagnostics(page)).toContainText('Readiness');
  await expect(diagnostics(page)).toContainText('Observability');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    diagnostics(page).locator('[data-action="downloadDiagnostics"]').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/diagnostics.*\.json$/);
  await expect(page.getByRole('status').filter({ hasText: 'Downloaded redacted diagnostics' })).toBeVisible();
});

test('axe: System (settings/backups/diagnostics) has no serious/critical violations (both themes)', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
    for (const view of ['settings', 'backups', 'diagnostics']) {
      await page.goto(`/system/${view}`);
      await expect(page.locator(`[data-surface="system-${view}"]`)).toBeVisible();
      const results = await new AxeBuilder({ page }).analyze();
      const severe = results.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''));
      expect(severe.map(v => `${theme} ${view} ${v.id}: ${v.nodes.map(n => n.target).join(', ')}`)).toEqual([]);
    }
  }
});
