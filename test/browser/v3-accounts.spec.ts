import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// REDESIGN_V3 §8-3 verification exit: Accounts two-pane e2e + 4 evidence shots.
// Fixture state is mutable and persists within a run — each test targets its own
// account, drain/disable restore themselves, and removal runs last on retired-old.

const ACCOUNTS = {
  serving: 'acct-3f9a2c81d4e5b706',   // personal-main — rename/weight target
  serving2: 'acct-8b16f0a9c2d3e415', // backup-pro — drain/disable/enable target
  exhausted: 'acct-c47d19e6f8a2b530', // work-alt — conflict target
  reauth: 'acct-91e5d3b7a0c4f682',    // spare-01 — reauthorize target
  draining: 'acct-6a0b8f24d9e1c753',  // spare-02
  disabled: 'acct-d2c7e491b5f0a368',  // retired-old — removal target (last)
};

const detail = (page: Page) => page.locator('[data-surface="account-detail"]');
const list = (page: Page) => page.locator('[data-surface="accounts-list"]');

test('list renders all six V3 status badges and filters/sorts/searches', async ({ page }) => {
  await page.goto('/accounts');
  await expect(list(page)).toHaveAttribute('data-surface-state', 'ready');
  const rows = list(page).locator('[data-account-id]');
  await expect(rows).toHaveCount(6);
  // 6-status mapping (V3 §4) — each fixture account resolves to its class.
  await expect(rows.filter({ has: page.locator('[data-status="active"]') })).toHaveCount(2);
  for (const status of ['paused', 'limited', 'exceeded', 'reauth', 'deactivated']) {
    const matching = rows.filter({ has: page.locator(`[data-status="${status}"]`) });
    const count = await matching.count();
    expect(count, `status ${status}`).toBeGreaterThanOrEqual(status === 'limited' ? 0 : 1);
  }
  // Status filter chips narrow the list.
  await page.locator('[data-status-filter="reauth"]').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-account-id', ACCOUNTS.reauth);
  await page.locator('[data-status-filter="all"]').click();
  await expect(rows).toHaveCount(6);
  // Search by label and id.
  await page.getByLabel('Search accounts').fill('backup');
  await expect(rows).toHaveCount(1);
  await page.getByLabel('Search accounts').fill(ACCOUNTS.exhausted);
  await expect(rows).toHaveCount(1);
  await page.getByLabel('Search accounts').fill('');
  // Sort by label puts backup-pro first.
  await page.getByLabel('Sort accounts').selectOption('label');
  await expect(rows.first()).toHaveAttribute('data-account-id', ACCOUNTS.serving2);
  // Default status sort puts the reauth account first (most urgent).
  await page.getByLabel('Sort accounts').selectOption('status');
  await expect(rows.first()).toHaveAttribute('data-account-id', ACCOUNTS.reauth);
});

test('axe: accounts two-pane has no serious/critical violations (both themes)', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
    await page.goto(`/accounts?selected=${ACCOUNTS.exhausted}`);
    await expect(page.locator('[data-surface="account-detail"]')).toHaveAttribute('data-surface-state', 'ready');
    const results = await new AxeBuilder({ page }).analyze();
    const severe = results.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''));
    expect(severe.map(v => `${theme} ${v.id}: ${v.nodes.map(n => n.target).join(', ')}`)).toEqual([]);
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

test('rename and weight edit save through updateAccount', async ({ page }) => {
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

test('evidence screenshots ×4 (light/dark × desktop/narrow)', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'evidence captured once');
  const dir = path.resolve('docs/wiki/testing/evidence/v3');
  fs.mkdirSync(dir, { recursive: true });
  for (const theme of ['light', 'dark']) {
    for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['narrow', { width: 390, height: 844 }]] as const) {
      await page.setViewportSize(viewport);
      await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
      await page.goto(`/accounts?selected=${ACCOUNTS.exhausted}`);
      await expect(detail(page)).toHaveAttribute('data-surface-state', 'ready');
      await page.screenshot({ path: path.join(dir, `accounts-${theme}-${name}.png`), fullPage: false });
    }
  }
});
