import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// REDESIGN_V3 §8-6 verification exit: Usage e2e + chart assertions + screenshots.

test('usage page renders area chart and model donut from analytics data', async ({ page }) => {
  await page.goto('/usage');
  await expect(page.locator('[data-surface="usage"]')).toHaveAttribute('data-surface-state', /ready|stale/);
  // Area chart: SVG paths exist once buckets load.
  const area = page.locator('[data-chart="tokens-by-bucket"]');
  await expect(area.locator('svg path.recharts-curve').first()).toBeVisible({ timeout: 15_000 });
  // Donut: one sector per attributable model, legend carries token values.
  const donut = page.locator('[data-chart="model-distribution"]');
  await expect(donut.locator('svg .recharts-pie-sector').first()).toBeVisible();
  await expect(page.locator('[data-surface="usage-distribution"]')).toContainText('grok-4');
});

test('time window switch reloads buckets and the all-window states its limits', async ({ page }) => {
  await page.goto('/usage');
  await expect(page.locator('[data-chart="tokens-by-bucket"] svg').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-action="window-7d"]').click();
  await expect(page.locator('[role="group"][aria-label="Time window"]')).toHaveAttribute('data-window', '7d');
  await expect(page.locator('[data-chart="tokens-by-bucket"] svg').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-action="window-all"]').click();
  // Unbounded window: chart explicitly refuses instead of faking buckets.
  await expect(page.locator('[data-surface="usage-chart"]')).toContainText('no honest time buckets');
});

test('detail table groups by model/account/session and keeps unknown explicit', async ({ page }) => {
  await page.goto('/usage');
  const detailTable = page.locator('[data-surface="usage-analytics"]');
  await expect(detailTable.locator('tbody tr').first()).toBeVisible();
  await detailTable.locator('[data-action="groupby-account"]').click();
  await expect(detailTable.locator('[data-groupby]')).toHaveAttribute('data-groupby', 'account', { timeout: 10_000 });
  await expect(detailTable.locator('tbody a').first()).toHaveAttribute('href', /\/accounts\?selected=/);
  await detailTable.locator('[data-action="groupby-model"]').click();
  // No fabricated percentages anywhere on the page; unknown cells say "unknown"/"unk".
  await expect(page.locator('[data-surface="usage"]')).not.toContainText('%');
});

test('quota history table lists observations with reset times', async ({ page }) => {
  await page.goto('/usage');
  const quotaTable = page.locator('[data-surface="quota-history"]');
  await expect(quotaTable.locator('tbody tr').first()).toBeVisible();
  await expect(quotaTable).toContainText('remaining-percent');
  await expect(quotaTable.locator('tbody a').first()).toHaveAttribute('href', /\/accounts\?selected=/);
});

test('axe: usage has no serious/critical violations (both themes)', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
    await page.goto('/usage');
    await expect(page.locator('[data-chart="tokens-by-bucket"] svg path.recharts-curve').first()).toBeVisible({ timeout: 15_000 });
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
    await page.goto('/usage');
    await expect(page.locator('[data-chart="tokens-by-bucket"] svg path.recharts-curve').first()).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(dir, `usage-${theme}-desktop.png`) });
  }
});
