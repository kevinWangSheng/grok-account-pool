import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// M11-T07 — Usage Report. The page must present only what the report contract observes:
// preset/custom UTC ranges, period-over-period deltas, per-bucket charts, distributions,
// a sortable breakdown with CSV, and an explicit statement that cost is unavailable.

test('report renders KPI cards, both per-bucket charts and both distributions', async ({ page }) => {
  await page.goto('/usage/report');
  await expect(page.locator('[data-surface="report"]')).toHaveAttribute('data-surface-state', /ready|stale/, { timeout: 15_000 });

  for (const kpi of ['requests', 'tokens', 'error-rate', 'latency']) {
    await expect(page.locator(`[data-kpi="${kpi}"]`)).toBeVisible();
  }
  // The fixture's previous window is smaller, so at least one delta badge must render.
  await expect(page.locator('[data-metric="delta"]').first()).toBeVisible();

  await expect(page.locator('[data-chart="report-requests-per-bucket"] svg .recharts-bar-rectangle').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-chart="report-tokens-per-bucket"] svg path.recharts-curve').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-chart="report-distribution-by-model"] svg .recharts-pie-sector').first()).toBeVisible();
  await expect(page.locator('[data-surface="report-distribution-by-model"]')).toContainText('grok-4');
  await expect(page.locator('[data-chart="report-distribution-by-account"] svg .recharts-pie-sector').first()).toBeVisible();
});

test('a distribution with nothing attributable states the reason instead of drawing a full ring', async ({ page }) => {
  // Real pools hit this whenever traffic is dominated by requests with no usage leaf (session
  // polls): every request lands in `unattributed`, and a donut of one 100% slice says nothing.
  await page.setExtraHTTPHeaders({ 'x-simulated-fixture': 'unattributed' });
  await page.goto('/usage/report');
  const byModel = page.locator('[data-surface="report-distribution-by-model"]');
  await expect(byModel).toHaveAttribute('data-surface-state', 'partial', { timeout: 15_000 });
  await expect(byModel.locator('[data-metric="unattributed-only"]')).toContainText('none attributable');
  await expect(byModel).toContainText('without an active usage leaf');
  await expect(byModel.locator('svg .recharts-pie-sector')).toHaveCount(0);

  // The account distribution still has real rows, so it keeps its donut.
  const byAccount = page.locator('[data-surface="report-distribution-by-account"]');
  await expect(byAccount).toHaveAttribute('data-surface-state', 'ready');
  await expect(byAccount.locator('svg .recharts-pie-sector').first()).toBeVisible();
});

test('cost is stated as unavailable rather than silently omitted or inferred', async ({ page }) => {
  await page.goto('/usage/report');
  const provenance = page.locator('[data-surface="report-provenance"]');
  await expect(provenance).toBeVisible({ timeout: 15_000 });
  await expect(provenance).toContainText('no accepted provider cost source');
  // Nothing anywhere on the report may present a currency figure.
  await expect(page.locator('[data-surface="report"]')).not.toContainText('$');
});

test('preset switch re-queries and a custom range switches the bucket controls on', async ({ page }) => {
  await page.goto('/usage/report');
  await expect(page.locator('[data-surface="report"]')).toHaveAttribute('data-surface-state', /ready|stale/, { timeout: 15_000 });
  await expect(page.locator('[role="group"][aria-label="Preset range"]')).toHaveAttribute('data-preset', '7d');
  // A preset owns its own bucket; the bucket control stays disabled until the range is custom.
  await expect(page.locator('[data-action="bucket-hour"]')).toBeDisabled();

  await page.locator('[data-action="preset-1d"]').click();
  await expect(page.locator('[role="group"][aria-label="Preset range"]')).toHaveAttribute('data-preset', '1d');
  await expect(page.locator('[data-surface="report-breakdown"]')).toContainText('Hour (UTC)', { timeout: 15_000 });

  await page.locator('[data-action="range-from"]').fill('2026-07-10');
  await expect(page.locator('[role="group"][aria-label="Preset range"]')).toHaveAttribute('data-preset', 'custom');
  await expect(page.locator('[data-action="bucket-day"]')).toBeEnabled();
  await expect(page.locator('[data-surface="report-breakdown"]')).toContainText('Day (UTC)', { timeout: 15_000 });
});

test('breakdown table sorts on demand and exposes a CSV export', async ({ page }) => {
  await page.goto('/usage/report');
  const table = page.locator('[data-surface="report-breakdown"]');
  await expect(table.locator('tbody tr').first()).toBeVisible({ timeout: 15_000 });

  const firstDay = async () => (await table.locator('tbody tr').first().getAttribute('data-bucket-from')) ?? '';
  const newestFirst = await firstDay();
  await table.locator('[data-action="sort-from"]').click();
  await expect.poll(firstDay).not.toBe(newestFirst);
  await expect(table.locator('th[aria-sort="ascending"]')).toHaveCount(1);

  await table.locator('[data-action="sort-requests"]').click();
  await expect(table.locator('th[aria-sort="descending"]')).toHaveCount(1);

  const download = page.waitForEvent('download');
  await table.locator('[data-action="export-csv"]').click();
  expect((await download).suggestedFilename()).toMatch(/^grok-pool-usage-report-.*\.csv$/);
});

test('the usage sub-nav moves between analytics and report and keeps deep links', async ({ page }) => {
  await page.goto('/usage');
  await expect(page.locator('[data-subview]')).toHaveAttribute('data-subview', 'analytics');
  await page.locator('[data-nav-subview="report"]').click();
  await expect(page).toHaveURL(/\/usage\/report$/);
  await expect(page.locator('[data-surface="report"]')).toBeVisible({ timeout: 15_000 });
  await page.locator('[data-nav-subview="analytics"]').click();
  await expect(page).toHaveURL(/\/usage$/);
  await expect(page.locator('[data-surface="usage"]')).toBeVisible();
});

test('axe: usage report has no serious/critical violations (both themes)', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
    await page.goto('/usage/report');
    await expect(page.locator('[data-chart="report-tokens-per-bucket"] svg path.recharts-curve').first()).toBeVisible({ timeout: 15_000 });
    const results = await new AxeBuilder({ page }).analyze();
    const severe = results.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''));
    expect(severe.map(v => `${theme} ${v.id}: ${v.nodes.map(n => n.target).join(', ')}`)).toEqual([]);
  }
});
