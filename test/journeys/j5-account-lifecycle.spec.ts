import { test, expect, type Locator } from '@playwright/test';
import {
  resetIdp, resetUpstream, addAccountViaRedirect, listAccounts,
  dbAccountByLabel, dbAllAccounts, dbAuditActions, dbAuditRows,
} from './_helpers';

// J5: from the account detail, exercise every protected lifecycle change —
// rename, adjust weight, drain, enable, disable. After each mutation the Pool row
// and the detail agree on the new state, and the audit trail records the mutation.
// Server truth for the audit comes from the read-only sqlite audit_events table; the
// UI truth for the trail is confirmed once on Activity › Log.
test('J5 lifecycle: rename/weight/drain/enable/disable each reconcile row+detail and leave an audit trail', async ({ page, context, request }) => {
  await resetIdp(request);
  await resetUpstream(request);
  const email = 'j5.user@example.test';

  await page.goto('/accounts');
  await addAccountViaRedirect(page, context, request, { email, sub: 'sub-j5' });

  // Stable pseudonymous id for the row (label changes under rename).
  const firstRow = page.locator('[data-account-id]', { hasText: email });
  const accountId = await firstRow.getAttribute('data-account-id');
  expect(accountId).toBeTruthy();
  const row: Locator = page.locator(`[data-account-id="${accountId}"]`);
  const detail = page.locator('[data-surface="account-detail"]');
  const notice = page.getByRole('status');

  await row.click();
  await expect(detail).toBeVisible();

  const auditCountFor = (action: string): number => dbAuditActions().filter(entry => entry === action).length;

  /* --- rename (account.set-label) --- */
  const renamed = 'j5 renamed pool account';
  await detail.getByRole('button', { name: 'Rename' }).click();
  await page.locator('#account-edit').fill(renamed);
  await detail.getByRole('button', { name: 'Save' }).click();
  await expect(notice.filter({ hasText: 'Saved · updateAccount' })).toBeVisible({ timeout: 15_000 });
  await expect(detail.locator('h2').first()).toContainText(renamed);
  await expect(row).toContainText(renamed);
  expect(dbAccountByLabel(renamed)?.label).toBe(renamed);
  expect(auditCountFor('account.set-label')).toBeGreaterThanOrEqual(1);

  /* --- adjust weight (account.set-weight) --- */
  await detail.getByRole('button', { name: 'Adjust weight' }).click();
  await page.locator('#account-edit').fill('3');
  await detail.getByRole('button', { name: 'Save' }).click();
  await expect(notice.filter({ hasText: 'Saved · updateAccount' })).toBeVisible({ timeout: 15_000 });
  await expect(detail.locator('section', { hasText: 'Scheduling' })).toContainText('3.0');
  expect(dbAllAccounts().find(item => item.label === renamed)?.weight).toBe(3);
  expect(auditCountFor('account.set-weight')).toBeGreaterThanOrEqual(1);

  /* --- drain (account.drain) --- */
  await detail.getByRole('button', { name: 'Drain' }).click();
  await expect(notice.filter({ hasText: 'Saved · updateAccount' })).toBeVisible({ timeout: 15_000 });
  await expect(detail.locator('[data-status="paused"]')).toBeVisible();
  await expect(row.locator('[data-status="paused"]')).toBeVisible();
  expect(dbAccountByLabel(renamed)?.administrative_state).toBe('draining');
  expect(auditCountFor('account.drain')).toBeGreaterThanOrEqual(1);

  /* --- enable (account.enable) — from draining --- */
  await detail.getByRole('button', { name: 'Enable' }).click();
  await expect(notice.filter({ hasText: 'Saved · updateAccount' })).toBeVisible({ timeout: 15_000 });
  await expect(detail.locator('[data-status="active"]')).toBeVisible();
  await expect(row.locator('[data-status="active"]')).toBeVisible();
  expect(dbAccountByLabel(renamed)?.administrative_state).toBe('enabled');
  expect(auditCountFor('account.enable')).toBeGreaterThanOrEqual(1);

  /* --- disable (account.disable) --- */
  await detail.getByRole('button', { name: 'Disable' }).click();
  await expect(notice.filter({ hasText: 'Saved · updateAccount' })).toBeVisible({ timeout: 15_000 });
  await expect(detail.locator('[data-status="deactivated"]')).toBeVisible();
  await expect(row.locator('[data-status="deactivated"]')).toBeVisible();
  expect(dbAccountByLabel(renamed)?.administrative_state).toBe('disabled');
  expect(auditCountFor('account.disable')).toBeGreaterThanOrEqual(1);

  // Server truth: every lifecycle action left its own audit row, actor operator.
  const actions = dbAuditActions();
  for (const action of ['account.set-label', 'account.set-weight', 'account.drain', 'account.enable', 'account.disable']) {
    expect(actions).toContain(action);
  }
  // The mutation was attributed to the web operator (the actor the UI sends).
  expect(dbAuditRows('account.disable').every(rowEntry => rowEntry.actor_type === 'web-operator')).toBeTruthy();
  expect((await listAccounts(request)).items.find(item => item.id === accountId)?.state).toBe('disabled');

  // UI truth for the audit trail: the disable shows up on the Audit log filtered by action.
  await page.goto('/audit');
  await page.getByLabel('Filter by action').fill('account.disable');
  const auditTable = page.locator('[data-surface="audit-list"]');
  await expect(auditTable.locator('tbody tr').first()).toContainText('account.disable', { timeout: 15_000 });
  await expect(auditTable.locator('tbody tr').first()).toContainText('operator');
});
