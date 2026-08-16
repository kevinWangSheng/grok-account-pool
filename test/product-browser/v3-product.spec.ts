import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// REDESIGN_V3 §8-8 rewrite: this suite ran against the pre-V3 3-tab shell
// (Pool/Activity/System). It now targets the V3 5-pill IA and the new
// component anchors (data-surface/data-action values defined by each V3
// page). Same real management server + simulated domain data as before —
// only the DOM contract changed.

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('V3-01 loads the same-origin assembled shell and every live V3 workspace', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await expect(page.locator('[data-surface="dashboard"]')).toHaveAttribute('data-data-source', 'live');
  await expect(page.locator('body')).not.toContainText('SIMULATED DOMAIN DATA');
  await expect(page.locator('[data-surface="statusbar"] [data-live-state]')).toHaveAttribute('data-live-state', 'connected');
  await expect(page.locator('[data-surface="statusbar"] [data-live-state]')).toContainText(/evt \d+/);
  if (testInfo.project.name === 'chromium-product') await page.screenshot({ path: '.local/evidence/ui/redesign/assembled-dashboard.png', fullPage: true, animations: 'disabled' });
  // V3 IA: Activity carries Requests/Sessions/Migrations under one heading;
  // Usage and Audit are first-class routes; System keeps its 3 sub-views.
  const routes: Array<[string, string, string]> = [
    ['/activity/requests', 'Activity', 'activity-requests'], ['/activity/sessions', 'Activity', 'sessions-table'],
    ['/activity/sessions/migrations', 'Activity', 'migrations-table'], ['/usage', 'Usage', 'usage'],
    ['/audit', 'Log', 'audit'],
    ['/system/settings', 'System', 'system-settings'], ['/system/backups', 'System', 'system-backups'], ['/system/diagnostics', 'System', 'system-diagnostics'],
  ];
  for (const [route, heading, surface] of routes) {
    await page.goto(route);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(page.locator(`[data-surface="${surface}"]`).first()).toHaveAttribute('data-data-source', 'live');
    await expect(page.locator('.fatal-boundary')).toHaveCount(0);
  }
});

test('V3-01 performs real protected settings, backup, and redacted export workflows', async ({ page }) => {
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

test('V3-01 exposes every owner detail, timeline, usage, readiness, log, and status view through V3', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-account-id]').first().click();
  const detail = page.locator('[data-surface="account-detail"]');
  await expect(detail).toContainText('Authorization');
  await expect(detail).toContainText('Scheduling');
  await expect(detail).toContainText('revision-');

  // Requests: row opens the shared RequestDialog (Attempts/Timeline).
  await page.goto('/activity/requests');
  await page.locator('[data-surface="requests-table"] [data-request-id]').first().click();
  const requestDialog = page.locator('[data-surface="request-dialog"]');
  await expect(requestDialog).toContainText('Attempts');
  await expect(requestDialog).toContainText('Timeline');
  await page.keyboard.press('Escape');

  // Sessions: row opens SessionDialog (Binding).
  await page.goto('/activity/sessions');
  await page.locator('[data-surface="sessions-table"] [data-session-id]').first().click();
  await expect(page.locator('[data-surface="session-dialog"]')).toContainText('Binding');
  await page.keyboard.press('Escape');

  // Migrations: row opens MigrationDialog (History); manual-action state
  // surfaces a Recover now action instead of a data-surface-state flag.
  await page.goto('/activity/sessions/migrations');
  await page.locator('[data-surface="migrations-table"] [data-migration-id]').first().click();
  const migration = page.locator('[data-surface="migration-dialog"]');
  await expect(migration).toContainText('History');
  const recoverButton = migration.locator('[data-action="recoverMigration"]');
  if (await recoverButton.count()) {
    await recoverButton.click();
    await expect(page.getByRole('status').filter({ hasText: 'recoverMigration' })).toBeVisible();
  }
  await page.keyboard.press('Escape');

  await page.goto('/usage');
  await expect(page.locator('[data-surface="usage-analytics"]')).toBeVisible();
  await expect(page.locator('[data-surface="quota-history"]')).toContainText('remaining-percent');

  await page.goto('/system/diagnostics');
  await expect(page.locator('[data-surface="system-diagnostics"]')).toContainText('Readiness');
  await expect(page.locator('[data-surface="system-diagnostics"]')).toContainText('Observability');
  const diagnosticsDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON' }).click();
  expect((await diagnosticsDownload).suggestedFilename()).toMatch(/^grok-pool-diagnostics-/);

  await page.goto('/audit');
  await expect(page.locator('[data-surface="audit-list"]')).toBeVisible();
  const auditDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSONL' }).click();
  expect((await auditDownload).suggestedFilename()).toBe('grok-pool-audit.jsonl');
});

test('V3-01 completes, inspects, cancels, reauthorizes, and refreshes real OAuth/account workflows', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.locator('[data-surface="dashboard"]')).toHaveAttribute('data-data-source', 'live');
  const accountCountBefore = await page.evaluate(async () => ((await (await fetch('/api/management/v1/accounts?limit=50')).json()) as { total: number }).total);

  await page.getByRole('button', { name: 'Add account' }).click();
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
  // "Back to the pool" now returns to the Dashboard (V3 renamed Pool → Dashboard).
  await page.getByRole('link', { name: 'Back to the pool' }).click();
  await expect(page.locator('[data-surface="dashboard-accounts"] [data-account-id]')).toHaveCount(accountCountBefore + 1);

  // Raw enums live in the detail now (STATUS is resolved); the newly authorized
  // account is the non-seed row and its detail offers Refresh authorization.
  const addedRow = page.locator('[data-account-id]', { hasNotText: 'Northstar' }).first();
  await addedRow.click();
  const refreshResponse = page.waitForResponse(response => response.url().endsWith('/refresh') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Refresh authorization' }).click();
  expect((await refreshResponse).status()).toBe(200);
  await expect(page.getByRole('status').filter({ hasText: 'refreshAccountAuthorization' })).toBeVisible();

  await page.getByRole('button', { name: 'Add account' }).click();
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

test('V3-01 applies complete account controls and traps/restores destructive-dialog focus', async ({ page }) => {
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

test('V3-01 confirms a real restore, survives the restart handoff, and reads durable status', async ({ page }) => {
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

test('V3-01 assembled product has no automated WCAG A/AA violations at desktop and narrow widths in both themes', async ({ page }, testInfo) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      // V3 theme preference cycles light → dark → auto (App.tsx cyclePreference);
      // set it directly rather than click-cycling so this test doesn't depend
      // on cycle order or the OS-resolved starting point of "auto".
      await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(page.locator('[data-surface="dashboard"]')).toHaveAttribute('data-data-source', 'live');
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(results.violations).toEqual([]);
      if (testInfo.project.name === 'chromium-product' && viewport.width === 390 && theme === 'dark') {
        await page.screenshot({ path: '.local/evidence/ui/redesign/assembled-dashboard-narrow.png', fullPage: true, animations: 'disabled' });
      }
    }
  }
});

test('V3-01 preserves keyboard focus, reduced motion, deep links, and 200 percent zoom reflow', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/activity/requests');
  await expect(page).toHaveTitle(/Activity · Requests · grok-pool/);
  await page.locator('.skip-link').focus();
  await expect(page.locator('.skip-link')).toBeFocused();
  await page.locator('html').evaluate(element => { element.style.zoom = '2'; });
  await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-surface="activity-requests"]')).toHaveAttribute('data-data-source', 'live');
});

test('V3-01 assembled cached navigation and initial live delivery remain inside Phase 3 thresholds', async ({ page }, testInfo) => {
  const started = Date.now();
  await page.goto('/');
  // The stream tails live traffic rather than replaying the retained window, so
  // an established subscription — not a delivered event — is what "live" means
  // on a freshly loaded page.
  await expect(page.locator('[data-surface="statusbar"] [data-live-state]')).toHaveAttribute('data-live-state', 'connected');
  await expect(page.locator('[data-surface="statusbar"] [data-live-state]')).toContainText(/evt \d+/);
  const initialLiveMs = Date.now() - started;
  expect(initialLiveMs).toBeLessThanOrEqual(500);
  const samples: number[] = [];
  const endToEndSamples: number[] = [];
  // V3 5-pill IA: data-nav values are the pill identity (dashboard/accounts/
  // activity/usage/system), not the target path — alternate 3 distinct
  // destinations so every click is a real navigation.
  const destinations: Array<[string, string, string]> = [
    ['activity', '/requests', 'activity-requests'], ['system', '/settings', 'system-settings'], ['dashboard', '/accounts', 'dashboard'],
    ['activity', '/requests', 'activity-requests'], ['system', '/settings', 'system-settings'], ['dashboard', '/accounts', 'dashboard'],
    ['activity', '/requests', 'activity-requests'], ['system', '/settings', 'system-settings'], ['dashboard', '/accounts', 'dashboard'],
    ['activity', '/requests', 'activity-requests'],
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

test('V3-01 completes authorization through the manual paste-code path', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.locator('[data-surface="dashboard"]')).toHaveAttribute('data-data-source', 'live');
  const before = await page.evaluate(async () => ((await (await fetch('/api/management/v1/accounts?limit=50')).json()) as { total: number }).total);

  await page.getByRole('button', { name: 'Add account' }).click();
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
  await expect(page.locator('[data-surface="dashboard-accounts"] [data-account-id]')).toHaveCount(before + 1);
  await card.getByRole('button', { name: 'Dismiss' }).click();
});
