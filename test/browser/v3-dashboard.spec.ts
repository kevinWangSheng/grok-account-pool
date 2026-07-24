import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// REDESIGN_V3 §8-4 verification exit: Dashboard e2e + screenshot evidence.

test('KPI cards read the dashboard snapshot with explicit quality', async ({ page }) => {
  await page.goto('/');
  const kpis = page.locator('[data-surface="dashboard-kpis"]');
  await expect(kpis.locator('[data-metric="serving"]')).toContainText('/');
  await expect(kpis.locator('[data-metric="requests"]')).toContainText('412');
  await expect(kpis.locator('[data-metric="requests"]')).toContainText('err');
  await expect(kpis.locator('[data-metric="tokens"]')).toContainText('in');
  await expect(kpis.locator('[data-metric="sessions"] [data-quality]')).not.toHaveText('');
});

test('accounts area toggles card/list view and persists the choice', async ({ page }) => {
  await page.goto('/');
  const area = page.locator('[data-surface="dashboard-accounts"]');
  await expect(area).toHaveAttribute('data-view', 'cards');
  await expect(area.locator('[data-account-id]').first()).toBeVisible();
  await area.locator('[data-action="viewList"]').click();
  await expect(area).toHaveAttribute('data-view', 'list');
  await expect(area.locator('table')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-surface="dashboard-accounts"]')).toHaveAttribute('data-view', 'list');
  await page.locator('[data-action="viewCards"]').click();
  await expect(page.locator('[data-surface="dashboard-accounts"]')).toHaveAttribute('data-view', 'cards');
  // Card click deep-links into Accounts.
  const first = page.locator('[data-surface="dashboard-accounts"] [data-account-id]').first();
  const id = await first.getAttribute('data-account-id');
  await first.click();
  await expect(page).toHaveURL(new RegExp(`/accounts\\?selected=${id}`));
});

test('request logs table shows operator columns newest-first and opens the detail dialog', async ({ page }) => {
  await page.goto('/');
  const logs = page.locator('[data-surface="dashboard-requests"]');
  await expect(logs).toContainText('Request logs');
  const rows = logs.locator('[data-request-id]');
  await expect(rows.first()).toBeVisible();
  // R2 batch 1: newest-first (fixture req-7d02… has the latest receivedAt).
  await expect(rows.first()).toHaveAttribute('data-request-id', 'req-7d02e8c3f5a65932');
  // Enriched columns: account label (privacy-blur), model, tokens incl. cached sub-line, duration.
  const completedRow = logs.locator('[data-request-id="req-8f21c4a9b6e34d01"]');
  await expect(completedRow).toContainText('personal-main');
  await expect(completedRow.locator('[data-plan="pro"]')).toBeVisible();
  await expect(completedRow).toContainText('grok-4');
  await expect(completedRow).toContainText('2 610');
  await expect(completedRow).toContainText('256 cached');
  await expect(completedRow).toContainText('1.0 s');
  // Never-observed values render as em-dash, not zero.
  const cancelledRow = logs.locator('[data-request-id="req-1be4f9d4a6b77043"]');
  await expect(cancelledRow).toContainText('Unassigned');
  await completedRow.click();
  const dialog = page.locator('[data-surface="request-dialog"]');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Attempts');
  await expect(dialog).toContainText('Timeline');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
});

test('the StatusBar carries the pool summary (event stream replaced by request logs)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-surface="dashboard-events"]')).toHaveCount(0);
  const summary = page.locator('[data-surface="statusbar"] [data-metric="pool-summary"]');
  await expect(summary).toContainText('accounts');
  await expect(summary).toContainText('serving');
});

test('axe: dashboard has no serious/critical violations (both themes)', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
    await page.goto('/');
    await expect(page.locator('[data-surface="dashboard-kpis"]')).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    const severe = results.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''));
    expect(severe.map(v => `${theme} ${v.id}: ${v.nodes.map(n => n.target).join(', ')}`)).toEqual([]);
  }
});

test('evidence screenshots (light/dark desktop)', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'evidence captured once');
  const dir = path.resolve('docs/wiki/testing/evidence/v3');
  fs.mkdirSync(dir, { recursive: true });
  for (const theme of ['light', 'dark']) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
    await page.goto('/');
    await expect(page.locator('[data-surface="dashboard-kpis"]')).toBeVisible();
    await page.screenshot({ path: path.join(dir, `dashboard-${theme}-desktop.png`) });
  }
});
