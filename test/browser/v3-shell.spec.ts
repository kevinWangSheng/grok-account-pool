import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// REDESIGN_V3 §8-2 布局壳 verification exit (test plan §3): shell e2e + axe.
// Covers: 5-pill navigation, old-route redirects, theme light/dark/auto cycle
// with persistence, privacy-mode toggle with persistence, StatusBar last-sync.

const NAV_CASES = [
  { nav: 'dashboard', url: /\/$/, title: 'Dashboard · grok-pool' },
  { nav: 'accounts', url: /\/accounts$/, title: 'Accounts · grok-pool' },
  { nav: 'activity', url: /\/activity\/requests$/, title: 'Activity · Requests · grok-pool' },
  { nav: 'usage', url: /\/usage$/, title: 'Usage · grok-pool' },
  { nav: 'system', url: /\/system\/settings$/, title: 'System · grok-pool' },
];

test('pill navigation routes all 5 destinations and marks the active pill', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Primary' });
  await expect(nav.locator('[data-nav]')).toHaveCount(5);
  for (const item of NAV_CASES) {
    await nav.locator(`[data-nav="${item.nav}"]`).click();
    await expect(page).toHaveURL(item.url);
    await expect(page).toHaveTitle(item.title);
    await expect(nav.locator(`[data-nav="${item.nav}"]`)).toHaveAttribute('aria-current', 'page');
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  }
});

test('old routes redirect into the V3 IA (301 semantics)', async ({ page }) => {
  await page.goto('/activity/usage');
  await expect(page).toHaveURL(/\/usage$/);
  await page.goto('/activity/log');
  await expect(page).toHaveURL(/\/audit$/);
  await page.goto('/requests');
  await expect(page).toHaveURL(/\/activity\/requests$/);
  await page.goto('/sessions/migrations');
  await expect(page).toHaveURL(/\/activity\/sessions\/migrations$/);
  await page.goto('/activity');
  await expect(page).toHaveURL(/\/activity\/requests$/);
  // /usage and /audit are now canonical, not redirected away.
  await page.goto('/audit');
  await expect(page).toHaveURL(/\/audit$/);
});

test('theme cycles light → dark → auto and persists across reload', async ({ page }) => {
  await page.goto('/');
  const toggle = page.locator('[data-action="toggle-theme"]');
  // Fixture context runs colorScheme dark with no stored preference → auto.
  await expect(toggle).toHaveAttribute('data-theme-preference', 'auto');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await toggle.click(); // auto → light
  await expect(toggle).toHaveAttribute('data-theme-preference', 'light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await toggle.click(); // light → dark
  await expect(toggle).toHaveAttribute('data-theme-preference', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => localStorage.getItem('grok-pool.theme'))).toBe('dark');

  await page.locator('[data-action="toggle-theme"]').click(); // dark → auto (OS dark)
  await expect(page.locator('[data-action="toggle-theme"]')).toHaveAttribute('data-theme-preference', 'auto');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => localStorage.getItem('grok-pool.theme'))).toBe('auto');
});

test('privacy mode toggles blur attribute and persists across reload', async ({ page }) => {
  await page.goto('/');
  const toggle = page.locator('[data-action="toggle-privacy"]');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('html')).not.toHaveAttribute('data-privacy', 'blur');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-privacy', 'blur');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-privacy', 'blur');
  await page.locator('[data-action="toggle-privacy"]').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-privacy', 'blur');
});

test('StatusBar shows live state, contract version, and last-sync fed by SSE', async ({ page }) => {
  await page.goto('/');
  const statusbar = page.locator('[data-surface="statusbar"]');
  await expect(statusbar).toBeVisible();
  await expect(statusbar.locator('[data-live-state]')).toHaveAttribute('data-live-state', 'connected');
  await expect(statusbar.locator('[data-metric="contract-version"]')).toContainText('contract v1.0.0');
  // The SSE fixture stream delivers events; last-sync must be populated from them.
  await expect(statusbar.locator('[data-last-sync]')).not.toHaveAttribute('data-last-sync', '');
  await expect(statusbar.locator('[data-nav="audit"]')).toBeVisible();
  await statusbar.locator('[data-nav="audit"]').click();
  await expect(page).toHaveURL(/\/audit$/);
});

test('holes in the live cursor sequence are ordering, not loss', async ({ page }) => {
  await page.goto('/?fixture=sparse-cursors');
  const liveState = page.locator('[data-surface="statusbar"] [data-live-state]');
  await expect(liveState).toHaveAttribute('data-live-state', 'connected');
  await expect(page.locator('[data-last-sync]')).not.toHaveAttribute('data-last-sync', '');
  // The stream ticks every 400ms with a fresh hole in the sequence. Retention
  // makes those holes permanent, so none of them may raise a reconciliation
  // banner or drop the connection.
  await page.waitForTimeout(1_500);
  await expect(page.locator('.live-banner')).toHaveCount(0);
  await expect(liveState).toHaveAttribute('data-live-state', 'connected');
});

test('a service-announced stream gap still raises the reconciliation banner', async ({ page }) => {
  await page.goto('/?fixture=live-gap');
  await expect(page.locator('.live-banner')).toContainText('Live updates gap');
});

for (const theme of ['light', 'dark'] as const) {
  test(`axe: shell has no serious/critical violations (${theme})`, async ({ page }) => {
    await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .include('header')
      .include('[data-surface="statusbar"]')
      .analyze();
    const severe = results.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''));
    expect(severe.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(', ')}`)).toEqual([]);
  });
}
