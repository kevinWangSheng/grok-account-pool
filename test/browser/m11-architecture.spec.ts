import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('normal management shell validates schema, semantics, CSP, and production asset boundary', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'");
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /accounts carrying traffic/ })).toContainText('1 / 3');
  await expect(page.getByRole('table', { name: 'Configured pool accounts' })).toBeVisible();
  await expect(page.getByText('authoritative · fresh').first()).toBeVisible();
  await expect(page.getByText('unknown source')).toBeVisible();
  const scripts = await page.locator('script[src]').evaluateAll(nodes => nodes.map(node => (node as HTMLScriptElement).src));
  expect(scripts.every(source => new URL(source).origin === 'http://127.0.0.1:4173')).toBe(true);
});

test('automated accessibility scan and keyboard focus contract pass', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations).toEqual([]);
  const nextFocus = testInfo.project.name.includes('webkit') ? 'Alt+Tab' : 'Tab';
  await page.keyboard.press(nextFocus);
  await expect(page.getByRole('link', { name: 'Skip to Overview content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await page.keyboard.press(nextFocus);
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeFocused();
});

test('empty, stale, error, and incompatible states remain explicit', async ({ page }) => {
  await page.goto('/?fixture=empty');
  await expect(page.getByRole('heading', { name: 'No accounts in this snapshot' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open account workspace' }).last()).toBeVisible();

  await page.goto('/?fixture=stale');
  await expect(page.getByText('STALE', { exact: true })).toBeVisible();
  await expect(page.getByText('estimated · stale')).toBeVisible();

  await page.goto('/?fixture=error');
  await expect(page.getByRole('alert')).toContainText('Dashboard snapshot failed');
  await expect(page.getByRole('button', { name: 'Retry snapshot' })).toBeVisible();

  await page.goto('/?fixture=incompatible');
  await expect(page.getByRole('alert')).toContainText('Unsupported management API version');
});

test('network interruption becomes a recoverable error and live disconnect is explicit', async ({ page }) => {
  await page.route('**/api/management/v1/dashboard', route => route.abort('connectionfailed'));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Management transport disconnected');
  await page.unroute('**/api/management/v1/dashboard');
  await page.getByRole('button', { name: 'Retry snapshot' }).click();
  await expect(page.getByRole('heading', { name: /accounts carrying traffic/ })).toBeVisible();
  await expect(page.locator('.rail-foot strong')).toContainText(/live|retrying|disconnected/, { timeout: 5_000 });
});

test('narrow viewport and 200 percent zoom preserve controls and bounded layout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Open account workspace' }).first()).toBeVisible();
  const narrowOverflow = await page.evaluate(() => {
    window.scrollTo(100, 0);
    const tableScroller = document.querySelector('.table-scroll') as HTMLElement;
    return { pageScrollX: window.scrollX, tableHasBoundedScroll: tableScroller.scrollWidth > tableScroller.clientWidth };
  });
  expect(narrowOverflow).toEqual({ pageScrollX: 0, tableHasBoundedScroll: true });
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  await expect(page.getByRole('heading', { name: /accounts carrying traffic/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open account workspace' }).first()).toBeVisible();
});

test('sanitized visual evidence can be captured deterministically', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /accounts carrying traffic/ })).toBeVisible();
  const screenshot = await page.screenshot({ fullPage: true, animations: 'disabled' });
  await testInfo.attach('management-shell.png', { body: screenshot, contentType: 'image/png' });
});
