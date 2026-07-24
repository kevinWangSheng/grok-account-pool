import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// REDESIGN_V3 §8-4 + M11-T05 R2 parity: Dashboard e2e against the fixture snapshot.

test('KPI cards render the five codex-lb parity metrics from the snapshot with explicit quality', async ({ page }) => {
  await page.goto('/');
  const kpis = page.locator('[data-surface="dashboard-kpis"]');
  await expect(kpis.locator('[data-metric="requests"]')).toContainText('412');
  await expect(kpis.locator('[data-metric="requests"]')).toContainText('37 last hour');
  await expect(kpis.locator('[data-metric="tokens"]')).toContainText('Cached: 210k');
  // Credits card replaces codex-lb "Est. API Cost" (no USD source): observed used/limit.
  await expect(kpis.locator('[data-metric="credits"]')).toContainText('8/15 000');
  await expect(kpis.locator('[data-metric="burn"]')).toContainText('No exhaustion before reset');
  await expect(kpis.locator('[data-metric="error-rate"]')).toContainText('2.0%');
  await expect(kpis.locator('[data-metric="error-rate"]')).toContainText('Top: upstream-server');
  for (const metric of ['requests', 'tokens', 'credits', 'burn', 'error-rate']) {
    await expect(kpis.locator(`[data-metric="${metric}"][data-quality]`)).toHaveCount(1);
  }
});

test('timeframe control drives the snapshot query, defaults to 7d and persists the choice', async ({ page }) => {
  await page.goto('/');
  const header = page.locator('[data-surface="dashboard-header"]');
  await expect(header.locator('[data-action="timeframe-7d"]')).toHaveAttribute('aria-pressed', 'true');
  const oneDay = page.waitForRequest(request => request.url().includes('/dashboard') && request.url().includes('timeframe=1d'));
  await header.locator('[data-action="timeframe-1d"]').click();
  await oneDay;
  await expect(header.locator('[data-action="timeframe-1d"]')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('[data-surface="dashboard-header"] [data-action="timeframe-1d"]')).toHaveAttribute('aria-pressed', 'true');
  // Manual refresh re-queries the snapshot and keeps the last-observed stamp populated.
  const refetch = page.waitForRequest(request => request.url().includes('/dashboard'));
  await page.locator('[data-action="dashboard-refresh"]').click();
  await refetch;
  await expect(page.locator('[data-surface="dashboard-header"] [data-metric="last-observed"]')).not.toHaveText('—');
});

test('credits donut renders only observed period kinds and the pace card only with satisfied prerequisites', async ({ page }) => {
  await page.goto('/');
  const credits = page.locator('[data-surface="dashboard-credits"]');
  const donut = credits.locator('[data-metric="credits-donut"][data-period-kind="monthly"]');
  await expect(donut).toBeVisible();
  await expect(donut).toContainText('personal-main');
  await expect(donut).toContainText('Used');
  await expect(donut).toContainText('Total 15 000');
  // Unobserved account listed with a plain-language reason instead of a 0% slice.
  await expect(donut).toContainText('backup-pro');
  const pace = credits.locator('[data-metric="pace"]');
  await expect(pace).toContainText('Scheduled used');
  await expect(pace).toContainText('No exhaustion before reset');
});

test('accounts area shows plan badges and usage bars, toggles card/list view and persists the choice', async ({ page }) => {
  await page.goto('/');
  const area = page.locator('[data-surface="dashboard-accounts"]');
  await expect(area.locator('[data-metric="account-counts"]')).toContainText('registered');
  await expect(area).toHaveAttribute('data-view', 'cards');
  const firstCard = area.locator('[data-account-id="acct-3f9a2c81d4e5b706"]').first();
  await expect(firstCard.locator('[data-plan="GrokPro"]')).toBeVisible();
  await expect(firstCard.locator('[data-usage-percent]')).toBeVisible();
  await area.locator('[data-action="viewList"]').click();
  await expect(area).toHaveAttribute('data-view', 'list');
  await expect(area.locator('table')).toBeVisible();
  await expect(area.locator('th', { hasText: 'Plan' })).toBeVisible();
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

test('narrow width has no horizontal page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('[data-surface="dashboard-kpis"]')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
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
