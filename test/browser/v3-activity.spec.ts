import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// REDESIGN_V3 §8-5 verification exit: Activity (Requests wide table + Sessions) e2e.

const REQUESTS = {
  completed: 'req-8f21c4a9b6e34d01',
  failed: 'req-3ac0d7b2e4f54821',
  running: 'req-7d02e8c3f5a65932',
  cancelled: 'req-1be4f9d4a6b77043',
};

const SESSIONS = {
  active1: 'b2c4d6e8-1a2b-4c5d-8e9f-0a1b2c3d4e01',
  active2: 'c3d5e7f9-2b3c-4d5e-9f0a-1b2c3d4e5f02',
};

const MIGRATIONS = {
  committed: 'mig-40ab12cd34ef5601',
  manual: 'mig-12de34ab56cd7802',
};

test('requests table filters by state, route class and time window', async ({ page }) => {
  await page.goto('/activity/requests');
  const table = page.locator('[data-surface="requests-table"]');
  await expect(table.locator('tbody tr')).toHaveCount(4);

  // R2 batch 1 operator columns: account label (privacy-blurred), model, tokens, duration.
  await expect(table).toContainText('Account');
  await expect(table).toContainText('Model');
  await expect(table).toContainText('Tokens');
  await expect(table).toContainText('Duration');
  await expect(table.locator(`[data-request-id="${REQUESTS.completed}"] .privacy-blur`)).toHaveText('personal-main');

  await page.getByLabel('Filter by state').selectOption('failed');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table.locator(`[data-request-id="${REQUESTS.failed}"]`)).toBeVisible();
  // Multi-account retry rows show the final attempt's label plus a +N marker.
  await expect(table.locator(`[data-request-id="${REQUESTS.failed}"]`)).toContainText('spare-01');
  await expect(table.locator(`[data-request-id="${REQUESTS.failed}"]`)).toContainText('+1');
  await page.getByLabel('Filter by state').selectOption('');

  await page.getByLabel('Filter by route class').selectOption('model');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await page.getByLabel('Filter by route class').selectOption('');
  await expect(table.locator('tbody tr')).toHaveCount(4);

  // Time window is a display filter (contract-level observedFrom); selecting it
  // must not break the surface even though the fixture doesn't bucket by date.
  await page.getByLabel('Filter by time window').selectOption('24h');
  await expect(table.locator('tbody tr')).toHaveCount(4);
  await expect(page.getByLabel('Filter by time window')).toHaveValue('24h');
});

test('rows-per-page selection and load-more paginate a large result set', async ({ page }) => {
  await page.goto('/activity/requests?fixture=large');
  const table = page.locator('[data-surface="requests-table"]');
  await page.getByLabel('Rows per page').selectOption('10');
  await expect(table.locator('tbody tr')).toHaveCount(10);
  await page.locator('[data-action="loadMoreRequests"]').click();
  await expect(table.locator('tbody tr')).toHaveCount(20);
});

test('request row opens the detail dialog with attempts and timeline, and a deep link opens it directly', async ({ page }) => {
  await page.goto('/activity/requests');
  await page.locator(`[data-request-id="${REQUESTS.failed}"]`).click();
  const dialog = page.locator('[data-surface="request-dialog"]');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Attempts');
  await expect(dialog).toContainText('Timeline');
  await expect(dialog).toContainText('rate-limit');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(page).toHaveURL(/\/activity\/requests$/);

  await page.goto(`/activity/requests/${REQUESTS.running}`);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('retention gap');
});

test('export JSONL downloads a content-free ndjson attachment', async ({ page }) => {
  await page.goto('/activity/requests');
  const [response] = await Promise.all([
    page.waitForResponse(resp => resp.url().includes('/requests/export')),
    page.locator('[data-action="exportRequests"]').click(),
  ]);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('ndjson');
  await expect(page.getByRole('status').filter({ hasText: 'Exported content-free JSONL' })).toBeVisible();
});

test('sessions/migrations subview switches via pill and deep link', async ({ page }) => {
  await page.goto('/activity/sessions');
  await expect(page.locator('[data-surface="sessions-table"] tbody tr')).toHaveCount(3);
  await expect(page.locator('[data-action="subviewSessions"]')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('[data-action="subviewMigrations"]').click();
  await expect(page).toHaveURL(/\/activity\/sessions\/migrations$/);
  await expect(page.locator('[data-surface="migrations-table"] tbody tr')).toHaveCount(2);
  await expect(page.locator('[data-action="subviewMigrations"]')).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/activity/sessions/migrations');
  await expect(page.locator('[data-surface="migrations-table"] tbody tr')).toHaveCount(2);
});

test('session detail dialog shows binding and links to its migrations', async ({ page }) => {
  await page.goto(`/activity/sessions/${SESSIONS.active1}`);
  const dialog = page.locator('[data-surface="session-dialog"]');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Binding');
  await expect(dialog.locator('a', { hasText: 'acct-3f9a2c81d4e5b706' })).toBeVisible();
  await dialog.getByRole('link', { name: /Migrations \(1\)/ }).click();
  await expect(page).toHaveURL(/\/activity\/sessions\/migrations$/);
});

test('migration detail dialog links to accounts and its session, and recovers a manual-action migration', async ({ page }) => {
  await page.goto('/activity/sessions/migrations');
  await page.locator(`[data-migration-id="${MIGRATIONS.committed}"]`).click();
  const dialog = page.locator('[data-surface="migration-dialog"]');
  await expect(dialog).toBeVisible();
  await dialog.locator('a', { hasText: 'acct-3f9a2c81d4e5b706' }).click();
  await expect(page).toHaveURL(new RegExp(`/accounts\\?selected=acct-3f9a2c81d4e5b706`));

  await page.goto('/activity/sessions/migrations');
  await page.locator(`[data-migration-id="${MIGRATIONS.manual}"]`).click();
  const manualDialog = page.locator('[data-surface="migration-dialog"]');
  await expect(manualDialog).toContainText('Needs a manual step');
  await manualDialog.getByRole('button', { name: 'Recover now' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'recoverMigration' })).toBeVisible();
});

test('axe: activity requests and sessions have no serious/critical violations (both themes)', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.addInitScript(t => localStorage.setItem('grok-pool.theme', t), theme);
    await page.goto('/activity/requests');
    await expect(page.locator('[data-surface="requests-table"]')).toBeVisible();
    const requestsResults = await new AxeBuilder({ page }).analyze();
    const severeRequests = requestsResults.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''));
    expect(severeRequests.map(v => `${theme} requests ${v.id}: ${v.nodes.map(n => n.target).join(', ')}`)).toEqual([]);

    await page.goto('/activity/sessions');
    await expect(page.locator('[data-surface="sessions-table"]')).toBeVisible();
    const sessionsResults = await new AxeBuilder({ page }).analyze();
    const severeSessions = sessionsResults.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''));
    expect(severeSessions.map(v => `${theme} sessions ${v.id}: ${v.nodes.map(n => n.target).join(', ')}`)).toEqual([]);
  }
});
