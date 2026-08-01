import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// L3 visual baseline matrix (REDESIGN_V3_TEST_PLAN §1): 7 pages × 2 themes ×
// 2 widths = 26 shots. Run STANDALONE (`npx playwright test test/browser/v3-baselines.spec.ts`)
// so the fixture state is pristine — the accounts spec mutates fixture data.

const PAGES = [
  { name: 'dashboard', url: '/', ready: '[data-surface="dashboard-kpis"]' },
  { name: 'accounts', url: '/accounts', ready: '[data-surface="accounts-list"][data-surface-state="ready"]' },
  { name: 'accounts-detail', url: '/accounts?selected=acct-c47d19e6f8a2b530', ready: '[data-surface="account-detail"][data-surface-state="ready"]' },
  { name: 'requests', url: '/activity/requests', ready: '[data-surface="requests-table"]' },
  { name: 'usage', url: '/usage', ready: '[data-chart="tokens-by-bucket"] svg path.recharts-curve' },
  { name: 'usage-report', url: '/usage/report', ready: '[data-chart="report-tokens-per-bucket"] svg path.recharts-curve' },
  { name: 'system-settings', url: '/system/settings', ready: '[data-surface="system-settings"][data-surface-state="ready"]' },
];

test('V3 visual baseline matrix (26 shots)', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'baselines captured once');
  test.setTimeout(240_000);
  const dir = path.resolve('.local/evidence/ui/baselines');
  fs.mkdirSync(dir, { recursive: true });
  for (const target of PAGES) {
    for (const theme of ['light', 'dark']) {
      for (const [width, viewport] of [['1280', { width: 1280, height: 900 }], ['390', { width: 390, height: 844 }]] as const) {
        await page.setViewportSize(viewport);
        await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
        await page.goto(target.url);
        await expect(page.locator(target.ready).first()).toBeVisible({ timeout: 20_000 });
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(dir, `${target.name}-${theme}-${width}.png`), fullPage: false });
      }
    }
  }
});
