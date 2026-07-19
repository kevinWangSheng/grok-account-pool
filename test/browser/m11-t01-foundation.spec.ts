import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('generated client integrates with executable T01 schema, protection, registry, and transport metadata', async ({ page, request }, testInfo) => {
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
  expect((await registry.json()).endpoints).toHaveLength(46);
  expect(await transport.json()).toMatchObject({ transport: 'ready', ready: true });
  const protectionBody = await protection.json();
  expect(protectionBody.origin).toBe(testInfo.project.use.baseURL);
  expect(typeof protectionBody.token).toBe('string');

  await page.goto('/');
  await expect(page.locator('[data-surface="pool"]')).toHaveAttribute('data-surface-state', 'ready');
  // Provenance moved off the header into a single muted footer line (G11), operationId preserved.
  await expect(page.locator('.prov-foot')).toContainText('snapshot snap_fixture_0042 · getDashboard');
});

test('URL routing supports deep link, history, title, refresh, unknown route, and focus restoration', async ({ page }) => {
  await page.goto('/activity/sessions');
  await expect(page).toHaveTitle('Activity · Sessions · grok-pool');
  await expect(page.getByRole('heading', { name: 'Sessions', exact: true })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/activity\/sessions$/);
  // Scope switch inside Activity is deep-linkable and restores focus like top-nav.
  await page.locator('.activity-scope').getByRole('button', { name: 'Usage' }).click();
  await expect(page).toHaveURL(/\/activity\/usage$/);
  await expect(page.locator('#main')).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/\/activity\/sessions$/);
  await expect(page.locator('#main')).toBeFocused();
  await page.goto('/missing-route');
  await expect(page.getByText('No management route exists')).toBeVisible();
  await page.getByRole('button', { name: 'Back to Pool' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('old deep links redirect to the new IA without breaking (301 semantics)', async ({ page }) => {
  await page.goto('/requests');
  await expect(page).toHaveURL(/\/activity\/requests$/);
  await expect(page.getByRole('heading', { name: 'Requests', exact: true })).toBeVisible();
  await page.goto('/usage');
  await expect(page).toHaveURL(/\/activity\/usage$/);
  await page.goto('/audit');
  await expect(page).toHaveURL(/\/activity\/log$/);
  await page.goto('/sessions/migrations');
  await expect(page).toHaveURL(/\/activity\/sessions\/migrations$/);
  await page.goto('/accounts');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Pool', exact: true })).toBeVisible();
});

test('shared typed state matrix stays explicit and recoverable', async ({ page }) => {
  await page.goto('/?fixture=empty');
  await expect(page.locator('[data-surface="accounts-list"]')).toHaveAttribute('data-surface-state', 'empty');
  await expect(page.getByText('No accounts yet')).toBeVisible();

  await page.goto('/?fixture=partial');
  await expect(page.locator('[data-surface="pool"]')).toHaveAttribute('data-surface-state', 'partial');
  await expect(page.getByText("Some data couldn't load")).toBeVisible();

  await page.goto('/?fixture=stale');
  await expect(page.locator('[data-surface="pool"]')).toHaveAttribute('data-surface-state', 'stale');
  await expect(page.getByText(/Snapshot is/)).toBeVisible();

  await page.goto('/?fixture=unknown');
  const requestsMetric = page.locator('[data-metric="requests"] .v');
  await expect(requestsMetric).toHaveAttribute('data-quality', 'unknown');
  await expect(requestsMetric).toHaveText('unknown');
  await expect(requestsMetric).not.toHaveText('0');
  await expect(page.locator('[data-metric="sessions"] .v')).toHaveText('unknown');

  await page.goto('/?fixture=error');
  await expect(page.locator('[data-surface="pool-metrics"]')).toHaveAttribute('data-surface-state', 'error');
  await expect(page.getByText("Couldn't load pool metrics")).toBeVisible();

  await page.goto('/?fixture=conflict');
  await expect(page.locator('[data-surface="pool-metrics"]')).toHaveAttribute('data-surface-state', 'conflict');
  await expect(page.getByText(/changed while you were editing/)).toBeVisible();

  await page.goto('/?fixture=disconnected');
  await expect(page.locator('[data-surface="pool-metrics"]')).toHaveAttribute('data-surface-state', 'disconnected');
  await expect(page.getByText("Can't reach the pool service")).toBeVisible();

  await page.goto('/?fixture=retrying');
  await expect(page.getByText('Retrying…')).toBeVisible();

  await page.goto('/?fixture=forbidden');
  await expect(page.locator('[data-surface="foundation"]')).toHaveAttribute('data-surface-state', 'permission-denied');
  await expect(page.getByText("This action isn't allowed right now")).toBeVisible();

  await page.goto('/?fixture=terminal');
  await expect(page.locator('[data-surface="pool-metrics"]')).toHaveAttribute('data-surface-state', 'terminal');
  await expect(page.getByText("This UI can't talk to this service version")).toBeVisible();

  await page.goto('/?fixture=incompatible');
  await expect(page.locator('[data-surface="foundation"]')).toHaveAttribute('data-surface-state', 'terminal');
  await expect(page.getByText("This UI can't talk to this service version")).toBeVisible();

  await page.goto('/?fixture=schema-mismatch');
  await expect(page.locator('[data-surface="foundation"]')).toHaveAttribute('data-surface-state', 'terminal');
  await expect(page.getByText("This UI can't talk to this service version")).toBeVisible();
});

test('bounded cache and rejected refresh preserve the committed snapshot', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-metric="serving"] .v')).toHaveText('2/6');
  for (const fixture of ['empty', 'stale', 'unknown', 'partial', 'normal']) {
    await page.evaluate(value => history.replaceState({}, '', `/?fixture=${value}`), fixture);
    await page.keyboard.press('r');
    await page.waitForTimeout(300);
    await expect(page.locator('[data-surface="pool"]')).toBeVisible();
  }
  expect(Number(await page.locator('.app').getAttribute('data-cache-size'))).toBeLessThanOrEqual(12);

  await page.evaluate(() => history.replaceState({}, '', '/'));
  await page.route('**/api/management/v1/dashboard*', route => route.fulfill({ status: 409, contentType: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', title: 'Synthetic conflict', status: 409, code: 'snapshot-conflict', correlationId: 'corr_fixture', retryable: false }) }));
  await page.keyboard.press('r');
  await expect(page.getByText("Some data couldn't load")).toBeVisible();
  // committed snapshot stays rendered after the rejected refresh
  await expect(page.locator('[data-metric="serving"] .v')).toHaveText('2/6');
  await expect(page.locator('.prov-foot')).toContainText('snap_fixture_0042');
});

test('live duplicate suppression, cursor resume, gap reconciliation, and overflow are bounded', async ({ page }) => {
  await page.goto('/?fixture=live-duplicate');
  await expect(page.locator('[data-live-state]')).toContainText('evt 1', { timeout: 5_000 });

  await page.goto('/?fixture=live-gap');
  await expect(page.getByText('Live updates gap')).toBeVisible({ timeout: 5_000 });

  await page.goto('/?fixture=live-overflow');
  await expect(page.getByText('Live updates overflow')).toBeVisible({ timeout: 5_000 });
});

test('T01 routes preserve accessibility, keyboard, reduced motion, responsive controls, CSP, and privacy boundary', async ({ page }) => {
  const response = await page.goto('/system/diagnostics');
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'");
  await expect(page.getByRole('button', { name: 'Download JSON' })).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations).toEqual([]);
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  await expect(page.getByRole('button', { name: 'Download JSON' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  const browserText = await page.locator('body').innerText();
  expect(browserText).not.toMatch(/Bearer\s|refresh[_-]?token|oauth[_-]state|\/Users\//i);
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });
});
