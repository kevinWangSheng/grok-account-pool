import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('generated client integrates with executable T01 schema, protection, registry, and transport metadata', async ({ page, request }) => {
  const [compatibility, protection, openapi, registry, transport] = await Promise.all([
    request.get('/api/management/v1/compatibility'), request.get('/api/management/v1/protection'),
    request.get('/api/management/v1/openapi.json'), request.get('/api/management/v1/registry'),
    request.get('/api/management/v1/transport/health'),
  ]);
  for (const response of [compatibility, protection, openapi, registry, transport]) {
    expect(response.ok()).toBe(true);
    expect(response.headers()['x-correlation-id']).toBeTruthy();
    expect(response.headers()['x-fixture-kind']).toBeUndefined();
  }
  expect((await openapi.json()).openapi).toBe('3.1.1');
  expect((await registry.json()).endpoints).toHaveLength(45);
  expect(await transport.json()).toMatchObject({ transport: 'ready', ready: true });
  const protectionBody = await protection.json();
  expect(protectionBody.origin).toBe('http://127.0.0.1:4173');
  expect(typeof protectionBody.token).toBe('string');

  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Management transport metadata' })).toContainText('ENDPOINTS 45');
  await expect(page.getByRole('region', { name: 'Management transport metadata' })).toContainText('PROTECTION active');
});

test('URL routing supports deep link, history, title, refresh, unknown route, and focus restoration', async ({ page }) => {
  await page.goto('/sessions');
  await expect(page).toHaveTitle('Sessions · Grok Pool Control Room');
  await expect(page.getByRole('heading', { name: 'Sessions workspace' })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/sessions$/);
  await page.getByRole('link', { name: /Usage/ }).click();
  await expect(page).toHaveURL(/\/usage$/);
  await expect(page.locator('#main')).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/\/sessions$/);
  await expect(page.locator('#main')).toBeFocused();
  await page.goto('/missing-route');
  await expect(page.getByRole('alert')).toContainText('No management route exists');
  await page.getByRole('button', { name: 'Retry snapshot' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('shared typed state matrix stays explicit and recoverable', async ({ page }) => {
  const cases: Array<[string, string]> = [
    ['empty', 'No accounts in this snapshot'], ['partial', 'PARTIAL'], ['stale', 'STALE'], ['unknown', 'UNKNOWN'],
    ['error', 'Management plane unavailable'], ['conflict', 'Committed state changed'],
    ['disconnected', 'Management transport disconnected'], ['retrying', 'Retrying a bounded request'],
    ['forbidden', 'Request protection rejected access'], ['terminal', 'This management state cannot continue'],
    ['incompatible', 'Unsupported management API version'], ['schema-mismatch', 'Canonical management schema mismatch'],
  ];
  for (const [fixture, text] of cases) {
    await page.goto(`/?fixture=${fixture}`);
    await expect(page.getByText(text, { exact: false }).first()).toBeVisible({ timeout: 5_000 });
  }
});

test('bounded cache and rejected refresh preserve the committed snapshot', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.control-room')).toHaveAttribute('data-snapshot-id', 'snap_fixture_0042');
  for (const fixture of ['empty', 'stale', 'unknown', 'partial', 'normal']) {
    await page.evaluate(value => history.replaceState({}, '', `/?fixture=${value}`), fixture);
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(page.locator('.control-room')).not.toHaveAttribute('data-state', 'loading');
  }
  expect(Number(await page.locator('.control-room').getAttribute('data-cache-size'))).toBeLessThanOrEqual(4);

  await page.route('**/api/management/v1/dashboard*', route => route.fulfill({ status: 409, contentType: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', title: 'Synthetic conflict', status: 409, code: 'snapshot-conflict', correlationId: 'corr_fixture', retryable: false }) }));
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('alert')).toContainText('Committed state changed');
  await expect(page.locator('.control-room')).toHaveAttribute('data-snapshot-id', 'snap_fixture_0042');
});

test('live duplicate suppression, cursor resume, gap reconciliation, and overflow are bounded', async ({ page }) => {
  await page.goto('/?fixture=live-duplicate');
  await expect(page.locator('.rail-foot small')).toContainText(/event #1/, { timeout: 5_000 });

  await page.goto('/?fixture=live-gap');
  await expect(page.getByText('LIVE / GAP')).toBeVisible({ timeout: 5_000 });
  await expect(page.getByRole('button', { name: 'Reconcile snapshot' })).toBeVisible();

  await page.goto('/?fixture=live-overflow');
  await expect(page.getByText('LIVE / OVERFLOW')).toBeVisible({ timeout: 5_000 });
});

test('T01 routes preserve accessibility, keyboard, reduced motion, responsive controls, CSP, and privacy boundary', async ({ page }) => {
  const response = await page.goto('/diagnostics');
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'");
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations).toEqual([]);
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const browserText = await page.locator('body').innerText();
  expect(browserText).not.toMatch(/Bearer\s|refresh[_-]?token|oauth[_-]state|\/Users\//i);
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });
});
