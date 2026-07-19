import { test, expect } from '@playwright/test';
import {
  resetIdp, resetUpstream, addAccountViaRedirect, listAccounts,
  sendModelRequest, dbAttemptCountsByLabel, uuid,
} from './_helpers';

// J9: a second account joins the pool with a different weight. Traffic distributes in
// proportion to weight (statistical tolerance, not exact), and per-account usage counts
// diverge on Activity › Usage. Each request uses a fresh conversation so every one is a
// fresh weighted selection (no durable-affinity stickiness — that is J6's concern).
test('J9 two weighted accounts split traffic by weight and diverge on Activity › Usage', async ({ page, context, request }) => {
  await resetIdp(request);
  await resetUpstream(request);
  const heavy = 'j9.heavy@example.test';
  const light = 'j9.light@example.test';

  await page.goto('/accounts');
  await addAccountViaRedirect(page, context, request, { email: heavy, sub: 'sub-j9-heavy' });
  await addAccountViaRedirect(page, context, request, { email: light, sub: 'sub-j9-light' });

  const accounts = (await listAccounts(request)).items;
  const heavyId = accounts.find(item => item.label === heavy)!.id;
  const lightId = accounts.find(item => item.label === light)!.id;

  // Give the heavy account weight 4 (light stays at the default 1) via the detail UI.
  await page.locator(`[data-account-id="${heavyId}"]`).click();
  const detail = page.locator('[data-surface="account-detail"]');
  await detail.getByRole('button', { name: 'Adjust weight' }).click();
  await detail.getByLabel('Weight').fill('4');
  await detail.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved · updateAccount' })).toBeVisible({ timeout: 15_000 });

  // Drive traffic: 50 independent conversations through the model gateway. heavy and light
  // are this journey's own fresh accounts, so their attempt counts are pure J9 traffic even
  // though the shared pool may also hold eligible accounts from earlier journeys (which is
  // why the total is not asserted — those accounts legitimately absorb some requests).
  const clientId = uuid();
  const total = 50;
  for (let i = 0; i < total; i += 1) {
    const result = await sendModelRequest(request, { conversationId: uuid(), clientId, operation: 'new' });
    expect(result.status, `request ${i} status`).toBe(200);
  }

  // Server truth: completed attempts on the heavy account materially exceed the light one,
  // reflecting the 4:1 weighting (statistical tolerance, not an exact split).
  const counts = dbAttemptCountsByLabel();
  const heavyCount = counts[heavy] ?? 0;
  const lightCount = counts[light] ?? 0;
  expect(heavyCount).toBeGreaterThan(0);
  expect(lightCount).toBeGreaterThan(0);
  expect(heavyCount).toBeGreaterThan(lightCount);
  expect(heavyCount).toBeGreaterThanOrEqual(Math.round(lightCount * 1.5));

  // UI truth: Activity › Usage grouped by account shows both accounts with divergent counts.
  await page.goto('/activity/usage');
  await page.getByRole('button', { name: 'By account' }).click();
  const analytics = page.locator('[data-surface="usage-analytics"]');
  await expect(analytics).toBeVisible();
  const heavyObs = await readObservations(page, heavyId);
  const lightObs = await readObservations(page, lightId);
  expect(heavyObs).toBeGreaterThan(0);
  expect(lightObs).toBeGreaterThan(0);
  expect(heavyObs).toBeGreaterThan(lightObs);
});

// Read the "Observations" cell for a given account pseudonym from the usage-by-account table.
async function readObservations(page: import('@playwright/test').Page, pseudonym: string): Promise<number> {
  const row = page.locator('[data-surface="usage-analytics"] tbody tr', { hasText: pseudonym });
  await expect(row).toBeVisible({ timeout: 15_000 });
  const text = (await row.locator('td').nth(1).innerText()).replace(/[^0-9]/g, '');
  return Number(text || '0');
}
