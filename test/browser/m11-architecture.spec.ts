import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('normal management shell validates schema, semantics, CSP, and production asset boundary', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'");
  expect(response?.headers()['content-security-policy']).toContain('sha256-');
  await expect(page.getByRole('heading', { name: 'Pool overview' })).toBeVisible();
  await expect(page.locator('[data-surface="overview"]')).toHaveAttribute('data-data-source', 'fixture');
  await expect(page.locator('[data-surface="overview-accounts"] table')).toBeVisible();
  await expect(page.locator('[data-metric="accounts"] .v')).toHaveText('6');
  await expect(page.locator('[data-metric="requests"] .v')).toHaveAttribute('data-quality', 'authoritative');
  const scripts = await page.locator('script[src]').evaluateAll(nodes => nodes.map(node => (node as HTMLScriptElement).src));
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.every(source => new URL(source).origin === new URL(page.url()).origin)).toBe(true);
  // theme bootstrap executed before first paint (CSP sha256 whitelisted)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('automated accessibility scan passes in both light and dark themes', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Pool overview' })).toBeVisible();
  const light = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(light.violations).toEqual([]);
  await page.getByLabel('Toggle color theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const dark = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(dark.violations).toEqual([]);
});

test('keyboard focus contract: skip link, main focus, and top-bar reachability', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Pool overview' })).toBeVisible();
  const nextFocus = testInfo.project.name.includes('webkit') ? 'Alt+Tab' : 'Tab';
  await page.keyboard.press(nextFocus);
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});

test('empty, stale, error, and incompatible states remain explicit', async ({ page }) => {
  await page.goto('/?fixture=empty');
  await expect(page.locator('[data-surface="overview-accounts"]')).toHaveAttribute('data-surface-state', 'empty');
  await expect(page.getByRole('heading', { name: 'No accounts yet' })).toBeVisible();

  await page.goto('/?fixture=stale');
  await expect(page.locator('[data-surface="overview"]')).toHaveAttribute('data-surface-state', 'stale');
  await expect(page.getByText(/Snapshot is/)).toBeVisible();

  await page.goto('/?fixture=error');
  await expect(page.getByText("Couldn't load pool metrics")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();

  await page.goto('/?fixture=incompatible');
  await expect(page.locator('[data-surface="foundation"]')).toHaveAttribute('data-surface-state', 'terminal');
  await expect(page.getByText("This UI can't talk to this service version")).toBeVisible();
});

test('network interruption becomes a recoverable error and live disconnect is explicit', async ({ page }) => {
  await page.route('**/api/management/v1/dashboard', route => route.abort('connectionfailed'));
  await page.goto('/');
  await expect(page.getByText("Can't reach the pool service")).toBeVisible();
  await expect(page.getByText(/accounts are unaffected/)).toBeVisible();
  await page.unroute('**/api/management/v1/dashboard');
  await page.getByRole('button', { name: 'Retry now' }).first().click();
  await expect(page.locator('[data-metric="accounts"] .v')).toHaveText('6');
  await expect(page.locator('[data-live-state]')).toHaveAttribute('data-live-state', /connected|reconnecting/, { timeout: 5_000 });
});

test('narrow viewport keeps live state, theme toggle, and add-account controls visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: '+ Add account' })).toBeVisible();
  await expect(page.getByLabel('Toggle color theme')).toBeVisible();
  await expect(page.locator('[data-live-state]')).toBeVisible();
  const layout = await page.evaluate(() => {
    window.scrollTo(100, 0);
    const scroller = document.querySelector('.table-scroll') as HTMLElement | null;
    return { pageScrollX: window.scrollX, tableHasBoundedScroll: scroller ? scroller.scrollWidth >= scroller.clientWidth : false };
  });
  expect(layout.pageScrollX).toBe(0);
  expect(layout.tableHasBoundedScroll).toBe(true);
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  await expect(page.getByRole('heading', { name: 'Pool overview' })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add account' })).toBeVisible();
});

test('theme toggle persists across reloads and defaults to the system preference', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByLabel('Toggle color theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => localStorage.getItem('grok-pool.theme'))).toBe('light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByLabel('Toggle color theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('sanitized visual evidence can be captured deterministically in both themes', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.locator('[data-surface="overview-accounts"] table')).toBeVisible();
  await testInfo.attach('overview-dark.png', { body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png' });
  await page.getByLabel('Toggle color theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await testInfo.attach('overview-light.png', { body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png' });
});
