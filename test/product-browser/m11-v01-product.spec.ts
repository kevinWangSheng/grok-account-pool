import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('M11-V01 loads the same-origin assembled shell and every live M10 workspace', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.locator('.hero-copy')).toContainText('accounts carrying traffic');
  await expect(page.locator('body')).not.toContainText('SIMULATED DOMAIN DATA');
  await expect(page.locator('.rail-foot')).toContainText('live');
  await expect(page.locator('.rail-foot')).toContainText(/event #\d+/);
  if (testInfo.project.name === 'chromium-product') await page.screenshot({ path: 'docs/wiki/modules/M11-web-management-ui/evidence/M11-V01/assembled-overview-chromium.png', fullPage: true, animations: 'disabled' });
  const routes = [
    ['/accounts', 'listAccounts'], ['/requests', 'listRequests'], ['/sessions', 'listSessions'],
    ['/recovery', 'listMigrations'], ['/usage', 'getUsageAnalytics'], ['/settings', 'getSettings'],
    ['/backups', 'listBackups'], ['/diagnostics', 'getDiagnostics'],
  ];
  for (const [route, operation] of routes) {
    await page.goto(route);
    await expect(page.locator('[data-domain-operation]')).toHaveAttribute('data-domain-operation', operation);
    await expect(page.getByText('LIVE M10 DATA')).toBeVisible();
    await expect(page.locator('.fatal-boundary')).toHaveCount(0);
  }
});

test('M11-V01 performs real protected settings, backup, and redacted export workflows', async ({ page }) => {
  await page.goto('/settings');
  await page.getByLabel('Rows per page').fill('75');
  await page.getByRole('button', { name: 'Save with revision check' }).click();
  await expect(page.getByRole('status')).toContainText('Committed · updateSettings');

  await page.goto('/backups');
  const backupCards = page.locator('.record-card');
  const backupCountBefore = await page.evaluate(async () => ((await (await fetch('/api/management/v1/backups')).json()) as { items: unknown[] }).items.length);
  await page.getByRole('button', { name: 'Create validated backup' }).click();
  await expect(page.getByRole('status')).toContainText('Committed · createBackup');
  await expect.poll(() => page.evaluate(async () => ((await (await fetch('/api/management/v1/backups')).json()) as { items: unknown[] }).items.length)).toBe(backupCountBefore + 1);
  await expect(backupCards).toHaveCount(backupCountBefore + 1);

  await page.goto('/requests');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export content-free JSONL' }).click();
  expect((await download).suggestedFilename()).toBe('grok-pool-export.jsonl');
});

test('M11-V01 exposes every owner detail, timeline, usage, readiness, audit, and status view through M10', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Inspect scheduler pool' }).click();
  await expect(page.locator('.inspection-panel')).toContainText('getPool');
  await page.goto('/backups');
  if (await page.locator('.record-card').count() === 0) { await page.getByRole('button', { name: 'Create validated backup' }).click(); await expect(page.getByRole('status')).toContainText('createBackup'); }

  const cases: Array<[string, string, string]> = [
    ['/accounts', 'Inspect account', 'getAccount'], ['/accounts', 'Quota history', 'getQuotaHistory'],
    ['/requests', 'Inspect request', 'getRequest'], ['/requests', 'Open timeline', 'getRequestTimeline'],
    ['/sessions', 'Inspect session', 'getSession'], ['/recovery', 'Inspect migration', 'getMigration'],
    ['/backups', 'Check backup status', 'getBackupStatus'],
  ];
  for (const [route, control, operation] of cases) {
    await page.goto(route); await page.getByRole('button', { name: control }).first().click();
    await expect(page.locator('.inspection-panel')).toContainText(operation);
  }
  await page.goto('/usage'); await page.getByRole('button', { name: 'Inspect usage totals' }).click();
  await expect(page.locator('.inspection-panel')).toContainText('getUsage');
  await page.goto('/diagnostics'); await page.getByRole('button', { name: 'Check readiness' }).click();
  await expect(page.locator('.inspection-panel')).toContainText('getReadiness');
  await page.getByRole('button', { name: 'Load audit events' }).click();
  await expect(page.locator('.inspection-panel')).toContainText('listAuditEvents');
  const auditDownload = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export audit JSONL' }).click();
  expect((await auditDownload).suggestedFilename()).toBe('grok-pool-export.jsonl');
  const diagnosticsDownload = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download redacted diagnostics' }).click();
  expect((await diagnosticsDownload).suggestedFilename()).toMatch(/^grok-pool-diagnostics/);
  await page.goto('/recovery'); const recover = page.getByRole('button', { name: 'Recover safely' });
  if (await recover.count()) { await recover.first().click(); await expect(page.getByRole('status')).toContainText('recoverMigration'); }
});

test('M11-V01 completes, inspects, cancels, reauthorizes, and refreshes real OAuth/account workflows', async ({ page }, testInfo) => {
  await page.goto('/accounts'); await expect(page.getByText('LIVE M10 DATA')).toBeVisible();
  const accountCountBefore = await page.evaluate(async () => ((await (await fetch('/api/management/v1/accounts?limit=50')).json()) as { total: number }).total);
  await page.getByRole('button', { name: 'Add account with OAuth' }).click();
  const oauthPanel = page.getByRole('region', { name: /Authorization pending/ });
  await expect(oauthPanel).toBeVisible(); await oauthPanel.getByRole('button', { name: 'Refresh workflow status' }).click();
  await expect(page.locator('.inspection-panel')).toContainText('getAuthorizationStatus');
  const workflowId = (await oauthPanel.textContent())?.match(/oauth-[0-9a-f]{24}/)?.[0]; expect(workflowId).toBeTruthy();
  const launch = await page.request.get(`/api/management/v1/oauth/authorizations/${workflowId}/launch`, { maxRedirects: 0 });
  expect(launch.status()).toBe(303); const state = new URL(launch.headers().location).searchParams.get('state'); expect(state).toBeTruthy();
  await page.goto(`/oauth/callback?state=${encodeURIComponent(state!)}&code=phase3-browser-code-${testInfo.project.name}`);
  await expect(page.getByText('Authorization completed')).toBeVisible(); await page.getByRole('link', { name: 'Continue to accounts' }).click();
  await expect(page.locator('.record-card')).toHaveCount(accountCountBefore + 1);
  const refreshResponse = page.waitForResponse(response => response.url().endsWith('/refresh') && response.request().method() === 'POST');
  await page.locator('.record-card').filter({ hasText: 'authorized' }).getByRole('button', { name: 'Refresh authorization' }).click();
  const refreshResult = await refreshResponse; expect(refreshResult.status(), await refreshResult.text()).toBe(200);
  await expect(page.getByRole('status')).toContainText('refreshAccountAuthorization');

  await page.getByRole('button', { name: 'Add account with OAuth' }).click(); await page.getByRole('button', { name: 'Cancel authorization' }).click();
  await expect(page.getByRole('region', { name: /Authorization cancelled/ })).toBeVisible();
  await page.getByRole('button', { name: 'Reauthorize' }).first().click();
  await expect(page.getByRole('region', { name: /Authorization pending/ })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel authorization' }).click(); await expect(page.getByRole('region', { name: /Authorization cancelled/ })).toBeVisible();
  const removable = page.locator('.record-card').filter({ hasText: 'authorized' }).last();
  await removable.getByRole('button', { name: 'Disable' }).click(); await expect(page.getByRole('status')).toContainText('updateAccount');
  await removable.getByRole('button', { name: 'Remove' }).click();
  const removeDialog = page.getByRole('alertdialog'); const removePhrase = (await removeDialog.getByRole('strong').textContent())!;
  await removeDialog.getByRole('textbox').fill(removePhrase); await removeDialog.getByRole('button', { name: 'Confirm exact operation' }).click();
  await expect(page.getByRole('status')).toContainText('removeAccount');
});

test('M11-V01 applies complete account controls and traps/restores destructive-dialog focus', async ({ page }) => {
  await page.goto('/accounts'); const candidate = page.locator('.record-card').filter({ hasNot: page.locator('.state-chip--removed') }).first();
  const accountId = await candidate.getAttribute('id'); expect(accountId).toBeTruthy();
  const first = page.locator(`[id="${accountId}"]`);
  const enable = first.getByRole('button', { name: 'Enable' }); if (await enable.count()) { await enable.click(); await expect(page.getByRole('status')).toContainText('updateAccount'); }
  for (const control of ['Set managed label', 'Priority 10', 'Weight 2', 'Drain', 'Enable', 'Disable']) {
    await first.getByRole('button', { name: control }).click(); await expect(page.getByRole('status')).toContainText('updateAccount');
  }
  const trigger = first.getByRole('button', { name: 'Remove' }); await trigger.focus(); await trigger.click();
  const dialog = page.getByRole('alertdialog'); await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Shift+Tab'); await expect(dialog.getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
});

test('M11-V01 confirms a real restore, survives the restart handoff, and reads durable status', async ({ page }) => {
  await page.goto('/backups');
  if (await page.locator('.record-card').count() === 0) { await page.getByRole('button', { name: 'Create validated backup' }).click(); await expect(page.getByRole('status')).toContainText('createBackup'); }
  await page.getByRole('button', { name: 'Restore from selected backup' }).click(); const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('coordinated restart'); const phrase = (await dialog.getByRole('strong').textContent())!;
  const restoreId = await page.evaluate(() => sessionStorage.getItem('grok-pool.restore-id')); expect(restoreId).toBeTruthy();
  await dialog.getByRole('textbox').fill(phrase); const accepted = page.waitForResponse(response => response.url().endsWith('/api/management/v1/restores') && response.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Confirm exact operation' }).click(); const response = await accepted; expect(response.status()).toBe(202);
  await expect.poll(async () => { try { const status = await page.request.get(`/api/management/v1/restores/${restoreId}`); return status.status() === 200 ? ((await status.json()) as { phase?: string }).phase : ''; } catch { return ''; } }, { timeout: 20_000 }).toBe('completed');
  await page.goto('/backups'); await page.getByRole('button', { name: 'Check restore status' }).click();
  await expect(page.locator('.inspection-panel')).toContainText('getRestoreStatus'); await expect(page.locator('.inspection-panel')).toContainText('completed');
});

test('M11-V01 assembled product has no automated WCAG A/AA violations at desktop and narrow widths', async ({ page }, testInfo) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport); await page.goto('/accounts');
    await expect(page.getByText('LIVE M10 DATA')).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations).toEqual([]);
    if (testInfo.project.name === 'chromium-product' && viewport.width === 390) await page.screenshot({ path: 'docs/wiki/modules/M11-web-management-ui/evidence/M11-V01/assembled-accounts-narrow-chromium.png', fullPage: true, animations: 'disabled' });
  }
});

test('M11-V01 preserves keyboard focus, reduced motion, deep links, and 200 percent zoom reflow', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.goto('/requests');
  await expect(page).toHaveTitle(/Requests · Grok Pool Control Room/);
  await page.locator('.skip-link').focus(); await expect(page.locator('.skip-link')).toBeFocused();
  await page.locator('html').evaluate(element => { element.style.zoom = '2'; });
  await expect(page.getByRole('heading', { name: 'Requests', exact: true })).toBeVisible();
  await page.reload(); await expect(page.getByText('LIVE M10 DATA')).toBeVisible();
});

test('M11-V01 assembled cached navigation and initial live delivery remain inside Phase 3 thresholds', async ({ page }, testInfo) => {
  const started = Date.now(); await page.goto('/'); await expect(page.locator('.rail-foot')).toContainText(/event #\d+/);
  const initialLiveMs = Date.now() - started; expect(initialLiveMs).toBeLessThanOrEqual(500);
  const samples: number[] = []; const endToEndSamples: number[] = [];
  const destinations: Array<[string, string, string]> = [['Accounts', 'listAccounts', '/accounts'], ['Requests', 'listRequests', '/requests'], ['Sessions', 'listSessions', '/sessions'], ['Usage', 'getUsageAnalytics', '/usage/analytics'], ['Diagnostics', 'getDiagnostics', '/diagnostics'], ['Accounts', 'listAccounts', '/accounts'], ['Requests', 'listRequests', '/requests'], ['Usage', 'getUsageAnalytics', '/usage/analytics'], ['Accounts', 'listAccounts', '/accounts'], ['Diagnostics', 'getDiagnostics', '/diagnostics']];
  for (const [route, operation, apiPath] of destinations) {
    const before = performance.now();
    const response = page.waitForResponse(candidate => new URL(candidate.url()).pathname === `/api/management/v1${apiPath}` && candidate.request().method() === 'GET');
    await page.getByRole('link', { name: route, exact: true }).click();
    await (await response).finished(); const apiComplete = performance.now();
    await expect(page.locator('[data-domain-operation]')).toHaveAttribute('data-domain-operation', operation);
    samples.push(performance.now() - apiComplete); endToEndSamples.push(performance.now() - before);
  }
  const sorted = [...samples].sort((a, b) => a - b); const navigationP95Ms = sorted[Math.ceil(sorted.length * .95) - 1];
  expect(navigationP95Ms).toBeLessThanOrEqual(150);
  await testInfo.attach('phase3-thresholds.json', { body: Buffer.from(JSON.stringify({ initialLiveMs, navigationP95Ms, samples, endToEndSamples, measurement: 'response body completion to committed route render; API dependency excluded' }, null, 2)), contentType: 'application/json' });
});
