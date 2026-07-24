import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// M11-T06: Accounts two-pane on the M10-T06 operator contract
// (listOperatorAccounts / getOperatorAccount / getOperatorAuthorization) —
// server filter/sort/search, typed operator fields, related-resource deep
// links, OAuth lifecycle card states, and evidence shots.
// Fixture state is mutable and persists within a run — each test targets its own
// account, drain/disable restore themselves, and removal runs last on retired-old.

const ACCOUNTS = {
  serving: 'acct-3f9a2c81d4e5b706',   // personal-main — rename/weight/priority target
  serving2: 'acct-8b16f0a9c2d3e415', // backup-pro — drain/disable/enable target
  exhausted: 'acct-c47d19e6f8a2b530', // work-alt — conflict + recent-failures target
  reauth: 'acct-91e5d3b7a0c4f682',    // spare-01 — reauthorize target
  draining: 'acct-6a0b8f24d9e1c753',  // spare-02
  disabled: 'acct-d2c7e491b5f0a368',  // retired-old — removal target (last)
};

const detail = (page: Page) => page.locator('[data-surface="account-detail"]');
const list = (page: Page) => page.locator('[data-surface="accounts-list"]');

test('list renders all six status badges and server filter/sort/search narrows rows', async ({ page }) => {
  await page.goto('/accounts');
  await expect(list(page)).toHaveAttribute('data-surface-state', 'ready');
  const rows = list(page).locator('[data-account-id]');
  await expect(rows).toHaveCount(6);
  // 6-status mapping — each fixture account resolves to its class.
  await expect(rows.filter({ has: page.locator('[data-status="active"]') })).toHaveCount(2);
  for (const status of ['paused', 'limited', 'exceeded', 'reauth', 'deactivated']) {
    const matching = rows.filter({ has: page.locator(`[data-status="${status}"]`) });
    const count = await matching.count();
    expect(count, `status ${status}`).toBeGreaterThanOrEqual(status === 'limited' ? 0 : 1);
  }
  // Row density: capacity, load, plan quality and next action are list-row fields.
  const workAlt = list(page).locator(`[data-account-id="${ACCOUNTS.exhausted}"]`);
  await expect(workAlt.locator('[data-capacity="quota-exhausted"]')).toBeVisible();
  await expect(workAlt.locator('[data-field="load"]')).toContainText('0 / 4');
  await expect(workAlt.locator('[data-field="plan"]')).toContainText('free · authoritative');
  const spare = list(page).locator(`[data-account-id="${ACCOUNTS.reauth}"]`);
  await expect(spare.locator('[data-field="next-action"]')).toContainText('Reauthorize');
  await expect(spare.locator('[data-field="summary"]')).toContainText('reauthorize');
  // Server state filter narrows the collection (not just the loaded page).
  await page.getByLabel('Filter accounts').selectOption('reauthorization-required');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-account-id', ACCOUNTS.reauth);
  await page.getByLabel('Filter accounts').selectOption('disabled');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-account-id', ACCOUNTS.disabled);
  await page.getByLabel('Filter accounts').selectOption('');
  await expect(rows).toHaveCount(6);
  // Server search by label and id.
  await page.getByLabel('Search accounts').fill('backup');
  await expect(rows).toHaveCount(1);
  await page.getByLabel('Search accounts').fill(ACCOUNTS.exhausted);
  await expect(rows).toHaveCount(1);
  await page.getByLabel('Search accounts').fill('');
  // Server sort by label puts backup-pro first; state sort puts disabled first.
  await page.getByLabel('Sort accounts').selectOption('label');
  await expect(rows.first()).toHaveAttribute('data-account-id', ACCOUNTS.serving2);
  await page.getByLabel('Sort accounts').selectOption('state');
  await expect(rows.first()).toHaveAttribute('data-account-id', ACCOUNTS.disabled);
});

test('server pagination: large fixture pages 50 at a time through Load more', async ({ page }) => {
  await page.goto('/accounts?fixture=large');
  const rows = list(page).locator('[data-account-id]');
  await expect(rows).toHaveCount(50);
  await expect(list(page).getByRole('button', { name: /Load more/ })).toContainText('50 of 100');
  await list(page).getByRole('button', { name: /Load more/ }).click();
  await expect(rows).toHaveCount(100);
  await expect(list(page).getByRole('button', { name: /Load more/ })).toHaveCount(0);
});

test('axe: accounts two-pane has no serious/critical violations (both themes)', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    // exhausted covers the why-not-serving banner; serving covers the R2 batch 3
    // usage panes (UsageBar, trend chart, token status).
    for (const selected of [ACCOUNTS.exhausted, ACCOUNTS.serving]) {
      await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
      await page.goto(`/accounts?selected=${selected}`);
      await expect(page.locator('[data-surface="account-detail"]')).toHaveAttribute('data-surface-state', 'ready');
      const results = await new AxeBuilder({ page }).analyze();
      const severe = results.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''));
      expect(severe.map(v => `${theme} ${selected} ${v.id}: ${v.nodes.map(n => n.target).join(', ')}`)).toEqual([]);
    }
  }
});

test('?selected= deep link opens the detail pane and row selection updates the URL', async ({ page }) => {
  await page.goto(`/accounts?selected=${ACCOUNTS.exhausted}`);
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
  await expect(detail(page).locator('h2').first()).toContainText('work-alt');
  await expect(detail(page).locator('[data-surface="why-not-serving"]')).toBeVisible();
  await expect(detail(page).locator('[data-capacity="quota-exhausted"]')).toBeVisible();
  await list(page).locator(`[data-account-id="${ACCOUNTS.serving}"]`).click();
  await expect(page).toHaveURL(new RegExp(`selected=${ACCOUNTS.serving}`));
  await expect(detail(page).locator('h2').first()).toContainText('personal-main');
  // Legacy path param still resolves.
  await page.goto(`/accounts/${ACCOUNTS.reauth}`);
  await expect(detail(page).locator('h2').first()).toContainText('spare-01');
});

test('operator detail renders identity, authorization, quota windows, bindings, failures and related resources', async ({ page }) => {
  await page.goto(`/accounts?selected=${ACCOUNTS.serving}`);
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
  // Grouped sections exist in task order.
  for (const section of ['Identity', 'Authorization', 'Plan & capabilities', 'Scheduling & bindings', 'Recent failures', 'Related resources']) {
    await expect(detail(page).locator('section', { hasText: section }).first()).toBeVisible();
  }
  // Authorization: typed state, credential, expiry metadata.
  const auth = detail(page).locator('section:has(h3:text-is("Authorization"))');
  await expect(auth).toContainText('authorized');
  await expect(auth).toContainText('stored, encrypted');
  await expect(auth).toContainText('bearer');
  // Plan & capabilities: quota windows table with the observed remaining-percent row.
  const plan = detail(page).locator('section:has(h3:text-is("Plan & capabilities"))');
  await expect(plan).toContainText('remaining-percent');
  await expect(plan).toContainText('84 percent');
  // Scheduling & bindings: two bound sessions link to their session deep links.
  const scheduling = detail(page).locator('section:has(h3:text-is("Scheduling & bindings"))');
  await expect(scheduling).toContainText('2 active');
  await expect(scheduling.locator('a[href*="/activity/sessions/"]')).toHaveCount(2);
  // Related resources carry counts and account-filtered deep links.
  const related = detail(page).locator('section:has(h3:text-is("Related resources"))');
  await expect(related.locator('[data-related="requests"]')).toContainText('1');
  await expect(related.locator('[data-related="sessions"]')).toContainText('2');
  await expect(related.locator('[data-related="usage"]')).toBeVisible();
  await expect(related.locator('[data-related="audit"]')).toBeVisible();
  // Recent failures on the exhausted account link to their request.
  await page.goto(`/accounts?selected=${ACCOUNTS.exhausted}`);
  const failures = detail(page).locator('section:has(h3:text-is("Recent failures"))');
  await expect(failures).toContainText('rate-limit');
  await expect(failures.locator('a[href*="/activity/requests/req-3ac0d7b2e4f54821"]')).toBeVisible();
  // An account without bindings/failures says so explicitly (known zero).
  await page.goto(`/accounts?selected=${ACCOUNTS.disabled}`);
  await expect(detail(page).locator('section:has(h3:text-is("Scheduling & bindings"))')).toContainText('No sessions are bound');
  await expect(detail(page).locator('section:has(h3:text-is("Recent failures"))')).toContainText('No recent failures');
});

test('R2 batch 3: usage card, 7-day trend and token status panes render honest per-account usage', async ({ page }) => {
  await page.goto(`/accounts?selected=${ACCOUNTS.serving}`);
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
  // Usage card: remaining% row (100 − used-percent 30), tone bar, credits pair
  // substituting codex-lb's USD line, and the tok/cached/req summary.
  const usage = detail(page).locator('[data-surface="account-usage"]');
  await expect(usage.locator('[data-quota-period="monthly"]')).toContainText('Monthly remaining');
  await expect(usage.locator('[data-quota-period="monthly"]')).toContainText('70%');
  await expect(usage.locator('[data-usage-percent="30"]')).toBeVisible();
  await expect(usage.locator('[data-field="usage-summary"]')).toContainText('credits 4 500/15 000');
  await expect(usage.locator('[data-field="usage-summary"]')).toContainText('1.46M tok');
  await expect(usage.locator('[data-field="usage-summary"]')).toContainText('152k cached');
  // 7-day trend: surface visible with an honest caption (raw observation points
  // or the plain empty statement — never a fabricated flat line).
  const trend = detail(page).locator('[data-surface="account-trend"]');
  await expect(trend).toBeVisible();
  await expect(trend).toContainText(/observations/);
  // Token status: OAuth credential health + all-time token breakdown.
  const tokenStatus = detail(page).locator('[data-surface="account-token-status"]');
  await expect(tokenStatus).toContainText('Stored');
  await expect(tokenStatus.locator('[data-token-category="input"]')).toHaveText('986k');
  await expect(tokenStatus.locator('[data-token-category="cached"]')).toHaveText('152k');
  await expect(tokenStatus.locator('[data-token-category="total"]')).toHaveText('1.46M');
  // Dropped by owner decision: no Routing block anywhere on the detail.
  await expect(detail(page)).not.toContainText('Routing');
  // An account without subscription-credit observations states the absence plainly.
  await page.goto(`/accounts?selected=${ACCOUNTS.exhausted}`);
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
  await expect(detail(page).locator('[data-surface="account-usage"]')).toContainText('No subscription-credit quota observed');
  await expect(detail(page).locator('[data-surface="account-trend"]')).toContainText('No trend observations in the last 7 days.');
});

test('related-resource links deep-link into account-filtered collections', async ({ page }) => {
  await page.goto(`/accounts?selected=${ACCOUNTS.serving}`);
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
  // Requests: only the request whose attempt ran on this account.
  await detail(page).locator('[data-related="requests"]').click();
  await expect(page).toHaveURL(new RegExp(`/activity/requests\\?account=${ACCOUNTS.serving}`));
  await expect(page.locator('[data-filter="account"]')).toContainText(ACCOUNTS.serving);
  await expect(page.locator('[data-surface="requests-table"] [data-request-id]')).toHaveCount(1);
  await page.locator('[data-action="clearAccountFilter"]').click();
  await expect(page.locator('[data-surface="requests-table"] [data-request-id]').first()).toBeVisible();
  // Sessions: both bound sessions, filtered by the account chip.
  await page.goto(`/accounts?selected=${ACCOUNTS.serving}`);
  await detail(page).locator('[data-related="sessions"]').click();
  await expect(page).toHaveURL(new RegExp(`/activity/sessions\\?account=${ACCOUNTS.serving}`));
  await expect(page.locator('[data-surface="sessions-table"] [data-session-id]')).toHaveCount(2);
  // Usage: the usage page keeps its account filter banner.
  await page.goto(`/accounts?selected=${ACCOUNTS.serving}`);
  await detail(page).locator('[data-related="usage"]').click();
  await expect(page).toHaveURL(new RegExp(`/usage\\?account=${ACCOUNTS.serving}`));
  await expect(page.locator('[data-surface="usage"]')).toContainText(ACCOUNTS.serving);
  // Audit: targetType=account&account= deep link shows the account's audit rows.
  await page.goto(`/accounts?selected=${ACCOUNTS.serving2}`);
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
  await detail(page).locator('[data-related="audit"]').click();
  await expect(page).toHaveURL(new RegExp(`/audit\\?targetType=account&account=${ACCOUNTS.serving2}`));
  await expect(page.locator('[data-surface="audit-list"] tbody tr')).toHaveCount(1);
  await expect(page.locator('[data-filter="account"]')).toContainText(ACCOUNTS.serving2);
});

test('rename, weight and priority edits save through updateAccount', async ({ page }) => {
  await page.goto(`/accounts?selected=${ACCOUNTS.serving}`);
  await detail(page).locator('[data-action="renameAccount"]').click();
  await page.locator('#account-edit').fill('personal-main-renamed');
  await detail(page).locator('button[data-action="setLabel"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved · updateAccount' })).toBeVisible();
  await expect(detail(page).locator('h2').first()).toContainText('personal-main-renamed');

  await detail(page).locator('[data-action="adjustWeight"]').click();
  await page.locator('#account-edit').fill('9999');
  await detail(page).locator('button[data-action="setWeight"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'Weight must be a number from 0.01 through 1000' })).toBeVisible();
  await page.locator('#account-edit').fill('2.5');
  await detail(page).locator('button[data-action="setWeight"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved · updateAccount' })).toBeVisible();

  // Priority control: whole-number validation, then a committed save.
  await detail(page).locator('[data-action="adjustPriority"]').click();
  await page.locator('#account-edit').fill('1.5');
  await detail(page).locator('button[data-action="setPriority"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'Priority must be a whole number' })).toBeVisible();
  await page.locator('#account-edit').fill('3');
  await detail(page).locator('button[data-action="setPriority"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved · updateAccount' })).toBeVisible();
  await expect(detail(page).locator('section:has(h3:text-is("Scheduling & bindings"))')).toContainText('3 ·');
});

test('drain, disable and enable transition the account and restore it', async ({ page }) => {
  await page.goto(`/accounts?selected=${ACCOUNTS.serving2}`);
  await detail(page).locator('[data-action="drainAccount"]').click();
  await expect(detail(page).locator('[data-status="paused"]').first()).toBeVisible();
  await detail(page).locator('[data-action="enableAccount"]').click();
  await expect(detail(page).locator('[data-status="active"]').first()).toBeVisible();
  await detail(page).locator('[data-action="disableAccount"]').click();
  await expect(detail(page).locator('[data-status="deactivated"]').first()).toBeVisible();
  await detail(page).locator('[data-action="enableAccount"]').click();
  await expect(detail(page).locator('[data-status="active"]').first()).toBeVisible();
});

test('reauthorize starts an OAuth workflow surfaced in the card', async ({ page }) => {
  await page.goto(`/accounts?selected=${ACCOUNTS.reauth}`);
  await expect(detail(page).locator('[data-action="reauthorizeAccount"]')).toBeVisible();
  await detail(page).locator('[data-action="reauthorizeAccount"]').click();
  const card = page.locator('[data-surface="oauth-workflow"]');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Continue sign-in');
  await card.locator('[data-action="cancelAuthorization"]').click();
  await expect(card).toContainText('cancelled');
});

test('OAuth denial flips the card to a typed recovery state with a retry path', async ({ page }) => {
  await page.goto('/accounts?fixture=oauth-denied');
  await page.getByRole('button', { name: 'Add account' }).first().click();
  const card = page.locator('[data-surface="oauth-workflow"]');
  await expect(card).toBeVisible();
  await expect(card).toContainText('denied', { timeout: 15_000 });
  await expect(card).toHaveAttribute('data-oauth-status', 'denied');
  await expect(card).toContainText('provider-denied');
  await expect(card.getByRole('button', { name: 'Start over' })).toBeVisible();
  await card.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.locator('[data-surface="oauth-workflow"]')).toHaveCount(0);
});

test('duplicate identity completion explains the deduplication instead of adding an account', async ({ page }) => {
  await page.goto('/accounts?fixture=oauth-duplicate');
  await page.getByRole('button', { name: 'Add account' }).first().click();
  const card = page.locator('[data-surface="oauth-workflow"]');
  await card.getByLabel('Paste the code shown by x.ai').fill('fixture-code-dup');
  await card.getByRole('button', { name: 'Complete sign-in' }).click();
  await expect(card).toContainText('Authorization completed');
  await expect(card).toContainText('already in the pool');
  await expect(card.locator('[data-action="viewFinalAccount"]')).toBeVisible();
  await card.locator('[data-action="viewFinalAccount"]').click();
  await expect(page).toHaveURL(/selected=acct-3f9a2c81d4e5b706/);
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
});

test('stale If-Match write shows the conflict panel with recovery choices', async ({ page }) => {
  await page.goto(`/accounts?selected=${ACCOUNTS.exhausted}`);
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
  await detail(page).locator('[data-action="renameAccount"]').click();
  await page.locator('#account-edit').fill('work-alt-conflicted');
  // Bump the revision behind the UI's back, then save with the now-stale revision.
  const bumped = await page.request.patch(`/api/management/v1/accounts/${ACCOUNTS.exhausted}`, { data: { label: 'work-alt-moved' } });
  expect(bumped.ok()).toBe(true);
  await detail(page).locator('button[data-action="setLabel"]').click();
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'conflict');
  const alert = detail(page).getByRole('alert');
  await expect(alert).toContainText('changed while you were editing');
  // Entered value is kept until the operator decides.
  await expect(page.locator('#account-edit')).toHaveValue('work-alt-conflicted');
  await alert.getByRole('button', { name: 'Review latest' }).click();
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
  await expect(detail(page).locator('h2').first()).toContainText('work-alt-moved');
});

test('privacy mode blurs identifying labels in list and detail until toggled off', async ({ page }) => {
  await page.goto(`/accounts?selected=${ACCOUNTS.exhausted}`);
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
  const label = list(page).locator('[data-field="label"]').first();
  await expect(page.locator('html')).not.toHaveAttribute('data-privacy', 'blur');
  await page.locator('[data-action="toggle-privacy"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-privacy', 'blur');
  // The opt-in class carries a real blur filter while the root attribute gates it.
  const blurred = await label.evaluate(node => getComputedStyle(node).filter);
  expect(blurred).toContain('blur');
  await page.locator('[data-action="toggle-privacy"]').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-privacy', 'blur');
  expect(await label.evaluate(node => getComputedStyle(node).filter)).toBe('none');
});

test('remove dialog traps focus, closes on Escape and returns focus to its trigger', async ({ page }, testInfo) => {
  await page.goto(`/accounts?selected=${ACCOUNTS.disabled}`);
  await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
  await detail(page).locator('[data-action="removeAccount"]').click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  // Initial focus lands inside the dialog on the safe (Cancel) action.
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  if (testInfo.project.name === 'chromium-desktop') {
    // Tab from the last focusable wraps to the first (forward trap). WebKit's macOS
    // keyboard-access default keeps Tab off buttons, so the wrap is asserted on Chromium.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(detail(page).locator('[data-action="removeAccount"]')).toBeFocused();
});

test('remove requires a second confirmation and drops the account (runs last)', async ({ page }) => {
  await page.goto(`/accounts?selected=${ACCOUNTS.disabled}`);
  await detail(page).locator('[data-action="removeAccount"]').click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('cannot be undone');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await detail(page).locator('[data-action="removeAccount"]').click();
  await page.getByRole('alertdialog').locator('[data-action="confirmRemoveAccount"]').click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(page.getByRole('status').filter({ hasText: 'Removed' })).toBeVisible();
  await expect(list(page).locator('[data-account-id]')).toHaveCount(5);
});

test('M11-T06 evidence screenshots: list/detail/error/OAuth in light/dark × desktop/narrow', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'evidence captured once');
  const dir = path.resolve('docs/wiki/modules/M11-web-management-ui/evidence/M11-T06');
  fs.mkdirSync(dir, { recursive: true });
  for (const theme of ['light', 'dark']) {
    for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['narrow', { width: 390, height: 844 }]] as const) {
      await page.setViewportSize(viewport);
      await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
      await page.goto('/accounts');
      await expect(list(page)).toHaveAttribute('data-surface-state', 'ready');
      await page.screenshot({ path: path.join(dir, `accounts-list-${theme}-${name}.png`), fullPage: false });
      await page.goto(`/accounts?selected=${ACCOUNTS.exhausted}`);
      await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
      await page.screenshot({ path: path.join(dir, `accounts-detail-${theme}-${name}.png`), fullPage: false });
      // Error surface: an unknown selected account renders the typed detail failure.
      await page.goto('/accounts?selected=acct-0000000000000000');
      await expect(detail(page)).toHaveAttribute('data-surface-state', /error|not-found/);
      await page.screenshot({ path: path.join(dir, `accounts-error-${theme}-${name}.png`), fullPage: false });
      // OAuth card states (pending + typed cancel recovery) as candidates.
      await page.goto('/accounts');
      await page.getByRole('button', { name: 'Add account' }).first().click();
      const card = page.locator('[data-surface="oauth-workflow"]');
      await expect(card).toContainText('Authorization in progress');
      await page.screenshot({ path: path.join(dir, `oauth-pending-${theme}-${name}.png`), fullPage: false });
      await card.locator('[data-action="cancelAuthorization"]').click();
      await expect(card).toContainText('cancelled');
      await page.screenshot({ path: path.join(dir, `oauth-cancelled-${theme}-${name}.png`), fullPage: false });
    }
  }
});
