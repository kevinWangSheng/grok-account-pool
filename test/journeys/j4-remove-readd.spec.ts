import { test, expect } from '@playwright/test';
import { resetIdp, configureIdp, listAccounts, dbAccountByLabel, readDb, completeViaRedirect } from './_helpers';

// J4: one-click remove an ENABLED account (no Disable pre-step, no typed phrase) → the
// service orchestrates disable → unbind → remove internally, so it leaves the list → re-add
// the SAME identity → it is resurrected enabled with the same account id and its label
// intact. Regression for the real-walkthrough bug (removed account re-added, authorized,
// but invisible forever) plus the REDESIGN_V2 one-click removal decision.
test('J4 one-click remove of an enabled account then re-add the same identity resurrects it enabled with the same id', async ({ page, context, request }) => {
  await resetIdp(request);
  const email = 'j4.user@example.test';
  await configureIdp(request, { mode: 'redirect', email, sub: 'sub-j4' });

  // Add.
  await page.goto('/accounts');
  await page.getByRole('button', { name: '+ Add account' }).first().click();
  await completeViaRedirect(page, context);
  const row = page.locator('[data-account-id]', { hasText: email });
  await expect(row).toBeVisible({ timeout: 15_000 });
  const originalId = dbAccountByLabel(email)?.id;
  expect(originalId).toBeTruthy();
  // Account is enabled — remove must succeed directly, without a manual Disable first.
  expect(dbAccountByLabel(email)?.administrative_state).toBe('enabled');

  // Remove is one-click (no typed phrase) and works straight from the enabled state.
  await row.click();
  const detail = page.locator('[data-surface="account-detail"]');
  await detail.getByRole('button', { name: 'Remove…' }).click();
  const dialog = page.getByRole('alertdialog');
  const confirm = dialog.getByRole('button', { name: 'Remove account' });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'Removed' })).toBeVisible({ timeout: 15_000 });

  // Gone from the default list (both UI and API).
  await expect(page.locator('[data-account-id]', { hasText: email })).toHaveCount(0, { timeout: 15_000 });
  expect((await listAccounts(request)).items.some(account => account.label === email)).toBeFalsy();

  // The removal was orchestrated: the audit trail records the pre-disable sub-step the
  // service performed on the operator's behalf before the terminal removal.
  const preDisable = readDb(db => db.prepare(
    "SELECT count(*) AS n FROM audit_events WHERE action = 'account.disable' AND payload_json LIKE '%management.account.remove-pre-disable%'",
  ).get()) as { n: number };
  expect(preDisable.n).toBeGreaterThanOrEqual(1);

  // Re-add the SAME identity.
  await configureIdp(request, { mode: 'redirect', email, sub: 'sub-j4' });
  await page.getByRole('button', { name: '+ Add account' }).first().click();
  await completeViaRedirect(page, context);
  await expect(page.locator('[data-account-id]', { hasText: email })).toBeVisible({ timeout: 15_000 });

  // Resurrected: same id, enabled, label intact, authorized.
  const resurrected = dbAccountByLabel(email);
  expect(resurrected?.id).toBe(originalId);
  expect(resurrected?.administrative_state).toBe('enabled');
  expect(resurrected?.authorization_state).toBe('authorized');
  expect((await listAccounts(request)).items.find(account => account.label === email)?.authorization).toBe('authorized');
});
