import { test, expect } from '@playwright/test';

// J11 (M11-T05): the typed dashboard snapshot on the real assembled backend —
// timeframe switching, atomic refresh, keyboard reach, and dashboard→account deep link.
// Runs after the earlier journeys so the pool already has accounts and requests.
test('J11 dashboard snapshot: timeframe switch, refresh, keyboard reach and deep link on the real backend', async ({ page }) => {
  await page.goto('/');
  const header = page.locator('[data-surface="dashboard-header"]');
  await expect(header.locator('[data-action="timeframe-7d"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-surface="dashboard-kpis"] [data-metric="requests"]')).not.toContainText('—');

  // Switch 7d → 1d → 30d: each drives a real snapshot query and the pressed state follows.
  for (const key of ['1d', '30d'] as const) {
    const query = page.waitForResponse(response => response.url().includes('/dashboard') && response.url().includes(`timeframe=${key}`) && response.ok());
    await header.locator(`[data-action="timeframe-${key}"]`).click();
    const response = await query;
    const body = await response.json();
    expect(body.timeframe.key).toBe(key);
    expect(body.trends.requests.length).toBe(body.timeframe.bucketCount);
    await expect(header.locator(`[data-action="timeframe-${key}"]`)).toHaveAttribute('aria-pressed', 'true');
  }

  // Manual refresh replaces the snapshot atomically: a fresh snapshotId arrives and the
  // last-observed stamp stays populated (no blank flash into fake numbers).
  const refetch = page.waitForResponse(response => response.url().includes('/dashboard') && response.ok());
  await page.locator('[data-action="dashboard-refresh"]').click();
  const refreshed = await refetch;
  expect((await refreshed.json()).snapshotId).toMatch(/^dashboard-30d-\d+$/);
  await expect(header.locator('[data-metric="last-observed"]')).not.toHaveText('—');

  // Keyboard reach: the timeframe control is focusable and operable without a pointer.
  await header.locator('[data-action="timeframe-1d"]').focus();
  await page.keyboard.press('Enter');
  await expect(header.locator('[data-action="timeframe-1d"]')).toHaveAttribute('aria-pressed', 'true');

  // Quota is honestly unavailable on this pool (no provider quota collection in e2e):
  // the credits card explains itself instead of charting 0%.
  await expect(page.locator('[data-surface="dashboard-kpis"] [data-metric="credits"]')).toContainText('--');
  await expect(page.locator('[data-surface="dashboard-credits"]')).toContainText('no-quota-observations');

  // Dashboard → account detail deep link and back preserves the dashboard route.
  const card = page.locator('[data-surface="dashboard-accounts"] [data-account-id]').first();
  const id = await card.getAttribute('data-account-id');
  await card.click();
  await expect(page).toHaveURL(new RegExp(`/accounts\\?selected=${id}`));
  await page.goBack();
  await expect(page.locator('[data-surface="dashboard-kpis"]')).toBeVisible();
});
