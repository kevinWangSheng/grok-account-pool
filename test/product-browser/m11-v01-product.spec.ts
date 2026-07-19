import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('M11-V01 loads the same-origin assembled shell and every live M10 workspace', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Pool', exact: true })).toBeVisible();
  await expect(page.locator('[data-surface="pool"]')).toHaveAttribute('data-data-source', 'live');
  await expect(page.locator('body')).not.toContainText('SIMULATED DOMAIN DATA');
  await expect(page.locator('[data-live-state]')).toHaveAttribute('data-live-state', 'connected');
  await expect(page.locator('[data-live-state]')).toContainText(/evt \d+/);
  if (testInfo.project.name === 'chromium-product') await page.screenshot({ path: 'docs/wiki/modules/M11-web-management-ui/evidence/M11-REDESIGN/assembled-pool.png', fullPage: true, animations: 'disabled' });
  // 3-tab IA: the four investigation surfaces relocate under Activity.
  const routes: Array<[string, string, string]> = [
    ['/activity/requests', 'Requests', 'requests'], ['/activity/sessions', 'Sessions', 'sessions'],
    ['/activity/sessions/migrations', 'Sessions', 'migrations'], ['/activity/usage', 'Usage', 'usage'],
    ['/activity/log', 'Log', 'audit'],
    ['/system/settings', 'System', 'settings'], ['/system/backups', 'System', 'backups'], ['/system/diagnostics', 'System', 'diagnostics'],
  ];
  for (const [route, heading, surface] of routes) {
    await page.goto(route);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(page.locator(`[data-surface="${surface}"], [data-surface="${surface}-list"]`).first()).toHaveAttribute('data-data-source', 'live');
    await expect(page.locator('.fatal-boundary')).toHaveCount(0);
  }
});

test('M11-V01 performs real protected settings, backup, and redacted export workflows', async ({ page }) => {
  await page.goto('/system/settings');
  const pageSize = page.getByLabel('management.pageSize');
  // project-shared server: pick a value that differs from whatever is stored
  const current = await pageSize.inputValue();
  await pageSize.fill(current === '75' ? '76' : '75');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved · updateSettings' })).toBeVisible();

  await page.goto('/system/backups');
  const backupCountBefore = await page.evaluate(async () => ((await (await fetch('/api/management/v1/backups')).json()) as { items: unknown[] }).items.length);
  await page.locator('[data-action="createBackup"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved · createBackup' })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => ((await (await fetch('/api/management/v1/backups')).json()) as { items: unknown[] }).items.length)).toBe(backupCountBefore + 1);
  await expect(page.locator('[data-backup-id]')).toHaveCount(backupCountBefore + 1);

  await page.goto('/activity/requests');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSONL' }).click();
  expect((await download).suggestedFilename()).toBe('grok-pool-requests.jsonl');
});

test('M11-V01 exposes every owner detail, timeline, usage, readiness, log, and status view through M10', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-account-id]').first().click();
  const detail = page.locator('[data-surface="account-detail"]');
  await expect(detail).toContainText('Authorization');
  await expect(detail).toContainText('Scheduling');
  await expect(detail).toContainText('revision-');

  await page.goto('/activity/requests');
  await page.locator('[data-surface="requests-list"] tbody tr').first().click();
  await expect(page.locator('[data-surface="request-detail"]')).toContainText('Attempts');
  await expect(page.locator('[data-surface="request-detail"]')).toContainText('Timeline');

  await page.goto('/activity/sessions');
  await expect(page.locator('[data-surface="session-detail"]')).toContainText('Binding');

  await page.goto('/activity/sessions/migrations');
  const migration = page.locator('[data-surface="migration-detail"]');
  await expect(migration).toContainText('History');
  if ((await migration.getAttribute('data-surface-state')) === 'recovery') {
    await page.getByRole('button', { name: 'Recover now' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'recoverMigration' })).toBeVisible();
  }

  await page.goto('/activity/usage');
  await expect(page.locator('[data-surface="usage-analytics"]')).toBeVisible();
  await expect(page.locator('[data-surface="quota-history"]')).toContainText('remaining-percent');

  await page.goto('/system/diagnostics');
  await expect(page.locator('[data-surface="diagnostics"]')).toContainText('Readiness');
  await expect(page.locator('[data-surface="diagnostics"]')).toContainText('Observability');
  const diagnosticsDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON' }).click();
  expect((await diagnosticsDownload).suggestedFilename()).toMatch(/^grok-pool-diagnostics-/);

  await page.goto('/activity/log');
  await expect(page.locator('[data-surface="audit-list"]')).toBeVisible();
  const auditDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSONL' }).click();
  expect((await auditDownload).suggestedFilename()).toBe('grok-pool-audit.jsonl');
});

test('M11-V01 completes, inspects, cancels, reauthorizes, and refreshes real OAuth/account workflows', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.locator('[data-surface="pool"]')).toHaveAttribute('data-data-source', 'live');
  const accountCountBefore = await page.evaluate(async () => ((await (await fetch('/api/management/v1/accounts?limit=50')).json()) as { total: number }).total);

  await page.getByRole('button', { name: '+ Add account' }).click();
  const card = page.getByRole('region', { name: /Authorization pending/ });
  await expect(card).toBeVisible();
  const workflowId = await card.getAttribute('data-oauth-workflow');
  expect(workflowId).toMatch(/^oauth-[0-9a-f]{24}$/);
  const launch = await page.request.get(`/api/management/v1/oauth/authorizations/${workflowId}/launch`, { maxRedirects: 0 });
  expect(launch.status()).toBe(303);
  const state = new URL(launch.headers().location).searchParams.get('state');
  expect(state).toBeTruthy();

  await page.goto(`/oauth/callback?state=${encodeURIComponent(state!)}&code=phase3-browser-code-${testInfo.project.name}`);
  await expect(page.getByText('Authorization completed')).toBeVisible();
  expect(page.url()).not.toContain('code=');
  expect(page.url()).not.toContain('state=');
  await page.getByRole('link', { name: 'Back to the pool' }).click();
  await expect(page.locator('[data-surface="accounts-list"] tbody tr')).toHaveCount(accountCountBefore + 1);

  // Raw enums live in the detail now (STATUS is resolved); the newly authorized
  // account is the non-seed row and its detail offers Refresh authorization.
  const addedRow = page.locator('[data-account-id]', { hasNotText: 'Northstar' }).first();
  await addedRow.click();
  const refreshResponse = page.waitForResponse(response => response.url().endsWith('/refresh') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Refresh authorization' }).click();
  expect((await refreshResponse).status()).toBe(200);
  await expect(page.getByRole('status').filter({ hasText: 'refreshAccountAuthorization' })).toBeVisible();

  await page.getByRole('button', { name: '+ Add account' }).click();
  await page.getByRole('region', { name: /Authorization pending/ }).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('region', { name: /Authorization cancelled/ })).toBeVisible();
  await page.locator('[data-oauth-workflow]').getByRole('button', { name: 'Dismiss' }).click();

  await page.locator('[data-account-id]').first().click();
  const reauthorize = page.getByRole('button', { name: 'Reauthorize' });
  if (await reauthorize.count()) {
    await reauthorize.click();
    await expect(page.getByRole('region', { name: /Authorization pending/ })).toBeVisible();
    await page.getByRole('region', { name: /Authorization pending/ }).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('region', { name: /Authorization cancelled/ })).toBeVisible();
    await page.locator('[data-oauth-workflow]').getByRole('button', { name: 'Dismiss' }).click();
  }

  await page.locator('[data-account-id]', { hasNotText: 'Northstar' }).first().click();
  await page.getByRole('button', { name: 'Disable' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'updateAccount' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove…' }).click();
  const removeDialog = page.getByRole('alertdialog');
  await removeDialog.getByRole('button', { name: 'Remove account' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Removed' })).toBeVisible();
});

test('M11-V01 applies complete account controls and traps/restores destructive-dialog focus', async ({ page }) => {
  await page.goto('/');
  const firstRow = page.locator('[data-account-id]').first();
  const accountId = await firstRow.getAttribute('data-account-id');
  expect(accountId).toBeTruthy();
  await firstRow.click();
  const detail = page.locator('[data-surface="account-detail"]');

  await detail.getByRole('button', { name: 'Rename' }).click();
  await detail.locator('#account-edit').fill('Managed account');
  await detail.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'updateAccount' })).toBeVisible();

  await detail.getByRole('button', { name: 'Adjust weight' }).click();
  await detail.locator('#account-edit').fill('2');
  await detail.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'updateAccount' })).toBeVisible();

  const drain = detail.getByRole('button', { name: 'Drain' });
  if (await drain.count()) { await drain.click(); await expect(page.getByRole('status').filter({ hasText: 'updateAccount' })).toBeVisible(); }
  const enable = detail.getByRole('button', { name: 'Enable' });
  if (await enable.count()) { await enable.click(); await expect(page.getByRole('status').filter({ hasText: 'updateAccount' })).toBeVisible(); }
  const disable = detail.getByRole('button', { name: 'Disable' });
  if (await disable.count()) { await disable.click(); await expect(page.getByRole('status').filter({ hasText: 'updateAccount' })).toBeVisible(); }

  const trigger = detail.getByRole('button', { name: 'Remove…' });
  await trigger.focus();
  await trigger.click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Remove account' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('M11-V01 confirms a real restore, survives the restart handoff, and reads durable status', async ({ page }) => {
  await page.goto('/system/backups');
  if (await page.locator('[data-backup-id]').count() === 0) {
    await page.locator('[data-action="createBackup"]').click();
    await expect(page.getByRole('status').filter({ hasText: 'createBackup' })).toBeVisible();
  }
  await page.locator('[data-backup-id]').first().getByRole('button', { name: 'Restore…' }).click();
  const restoreSurface = page.locator('[data-surface="restore"]');
  await expect(restoreSurface).toContainText(/coordinated/);
  const restoreId = await page.evaluate(() => sessionStorage.getItem('grok-pool.restore-id'));
  expect(restoreId).toBeTruthy();
  const phrase = (await restoreSurface.locator('code').first().innerText()).trim();
  await restoreSurface.locator('input[type="text"]').fill(phrase);
  const accepted = page.waitForResponse(response => response.url().endsWith('/api/management/v1/restores') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Confirm restore' }).click();
  expect((await accepted).status()).toBe(202);
  await expect.poll(async () => {
    try {
      const status = await page.request.get(`/api/management/v1/restores/${restoreId}`);
      return status.status() === 200 ? ((await status.json()) as { phase?: string; status?: string }).phase ?? ((await status.json()) as { status?: string }).status : '';
    } catch { return ''; }
  }, { timeout: 20_000 }).toBe('completed');
  await expect(restoreSurface).toContainText(/succeeded|completed/);
});

test('M11-V01 assembled product has no automated WCAG A/AA violations at desktop and narrow widths in both themes', async ({ page }, testInfo) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.locator('[data-surface="pool"]')).toHaveAttribute('data-data-source', 'live');
    const dark = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(dark.violations).toEqual([]);
    await page.getByLabel('Toggle color theme').click();
    const light = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(light.violations).toEqual([]);
    await page.getByLabel('Toggle color theme').click();
    if (testInfo.project.name === 'chromium-product' && viewport.width === 390) await page.screenshot({ path: 'docs/wiki/modules/M11-web-management-ui/evidence/M11-REDESIGN/assembled-pool-narrow.png', fullPage: true, animations: 'disabled' });
  }
});

test('M11-V01 preserves keyboard focus, reduced motion, deep links, and 200 percent zoom reflow', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/activity/requests');
  await expect(page).toHaveTitle(/Activity · Requests · grok-pool/);
  await page.locator('.skip-link').focus();
  await expect(page.locator('.skip-link')).toBeFocused();
  await page.locator('html').evaluate(element => { element.style.zoom = '2'; });
  await expect(page.getByRole('heading', { name: 'Requests', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-surface="requests"]')).toHaveAttribute('data-data-source', 'live');
});

test('M11-V01 assembled cached navigation and initial live delivery remain inside Phase 3 thresholds', async ({ page }, testInfo) => {
  const started = Date.now();
  await page.goto('/');
  await expect(page.locator('[data-live-state]')).toContainText(/evt \d+/);
  const initialLiveMs = Date.now() - started;
  expect(initialLiveMs).toBeLessThanOrEqual(500);
  const samples: number[] = [];
  const endToEndSamples: number[] = [];
  // 3-tab IA: alternate Pool / Activity(Requests) / System, each a cached route.
  const destinations: Array<[string, string, string]> = [
    ['/activity/requests', '/requests', 'requests'], ['/system/settings', '/settings', 'settings'], ['/', '/accounts', 'pool'],
    ['/activity/requests', '/requests', 'requests'], ['/system/settings', '/settings', 'settings'], ['/', '/accounts', 'pool'],
    ['/activity/requests', '/requests', 'requests'], ['/system/settings', '/settings', 'settings'], ['/', '/accounts', 'pool'],
    ['/activity/requests', '/requests', 'requests'],
  ];
  for (const [navRoute, apiPath, surface] of destinations) {
    const before = performance.now();
    const response = page.waitForResponse(candidate => new URL(candidate.url()).pathname === `/api/management/v1${apiPath}` && candidate.request().method() === 'GET');
    await page.locator(`[data-nav="${navRoute}"]`).click();
    await (await response).finished();
    const apiComplete = performance.now();
    await expect(page.locator(`[data-surface="${surface}"]`)).toBeVisible();
    samples.push(performance.now() - apiComplete);
    endToEndSamples.push(performance.now() - before);
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const navigationP95Ms = sorted[Math.ceil(sorted.length * 0.95) - 1];
  expect(navigationP95Ms).toBeLessThanOrEqual(150);
  await testInfo.attach('phase3-thresholds.json', { body: JSON.stringify({ initialLiveMs, navigationP95Ms, samples, endToEndSamples, measurement: 'response body completion to committed route render; API dependency excluded' }, null, 2), contentType: 'application/json' });
});

test('M11-V01 completes authorization through the manual paste-code path', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.locator('[data-surface="pool"]')).toHaveAttribute('data-data-source', 'live');
  const before = await page.evaluate(async () => ((await (await fetch('/api/management/v1/accounts?limit=50')).json()) as { total: number }).total);

  await page.getByRole('button', { name: '+ Add account' }).click();
  const card = page.locator('[data-oauth-workflow]');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Authorization in progress');
  const workflowId = await card.getAttribute('data-oauth-workflow');
  expect(workflowId).toMatch(/^oauth-[0-9a-f]{24}$/);

  // Manual copy-code completion: paste the code the provider displays (no redirect).
  await card.getByLabel('Paste the code shown by x.ai').fill(`phase3-manual-code-${testInfo.project.name}`);
  const complete = page.waitForResponse(response => response.url().endsWith('/oauth/callback') && response.request().method() === 'POST');
  await card.getByRole('button', { name: 'Complete sign-in' }).click();
  expect((await complete).status()).toBe(200);

  await expect(card).toContainText('Authorization completed');
  await expect(page.locator('[data-surface="accounts-list"] tbody tr')).toHaveCount(before + 1);
  await card.getByRole('button', { name: 'Dismiss' }).click();
});
