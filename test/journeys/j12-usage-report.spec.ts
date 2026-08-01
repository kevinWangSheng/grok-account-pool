import { test, expect } from '@playwright/test';

// J12 (M10-T07 / M11-T07): the historical Usage Report against the real assembled backend.
// The fixture suite proves the page renders; this proves the transport actually serves it.
// That distinction matters here: the real transport validates query parameters against the
// OpenAPI contract and validates every response body against the declared schema, failing
// closed on drift — neither check exists in the fixture server, and an endpoint whose params
// are not declared in the contract 400s only against the real backend.
test('J12 usage report: presets, custom UTC range and CSV export on the real backend', async ({ page }) => {
  const reportResponse = (predicate: (url: string) => boolean) =>
    page.waitForResponse(response => response.url().includes('/usage/report') && predicate(response.url()));

  const initial = reportResponse(url => url.includes('preset=7d'));
  await page.goto('/usage/report');
  const first = await initial;
  expect(first.ok(), `preset query rejected by the real transport: ${await first.text()}`).toBe(true);

  const body = await first.json();
  expect(body.contractVersion).toBe('grok-pool-historical-report/v1');
  expect(body.preset).toBe('7d');
  expect(body.timezone).toBe('UTC');
  // The series is exactly the declared bucket count — the page never pads or trims it.
  expect(body.series.length).toBe(body.bucket.count);
  // Grok exposes no accepted cost source; the contract pins cost to null.
  expect(body.cost).toBeNull();

  await expect(page.locator('[data-surface="report"]')).toHaveAttribute('data-surface-state', /ready|stale/);
  await expect(page.locator('[data-kpi="requests"]')).not.toContainText('—');
  await expect(page.locator('[data-surface="report-breakdown"] tbody tr').first()).toBeVisible();

  // Every preset must be accepted by the contract's declared enum.
  for (const preset of ['1d', '30d'] as const) {
    const query = reportResponse(url => url.includes(`preset=${preset}`));
    await page.locator(`[data-action="preset-${preset}"]`).click();
    const response = await query;
    expect(response.ok(), `${preset} rejected: ${await response.text()}`).toBe(true);
    expect((await response.json()).preset).toBe(preset);
  }

  // A custom range sends from/to/bucket — the exact parameter shape a contract omission breaks.
  const custom = reportResponse(url => url.includes('from=') && url.includes('to=') && url.includes('bucket='));
  await page.locator('[data-action="range-from"]').fill('2026-01-01');
  const customResponse = await custom;
  expect(customResponse.ok(), `custom range rejected: ${await customResponse.text()}`).toBe(true);
  const customBody = await customResponse.json();
  expect(customBody.preset).toBeNull();
  expect(customBody.range.from).toBe('2026-01-01T00:00:00.000Z');

  // The export carries the rows the operator is looking at, not a second query.
  const download = page.waitForEvent('download');
  await page.locator('[data-action="export-csv"]').click();
  const csv = await download;
  expect(csv.suggestedFilename()).toMatch(/^grok-pool-usage-report-.*\.csv$/);

  // Sub-nav round-trip keeps both Usage surfaces reachable on the real backend.
  await page.locator('[data-nav-subview="analytics"]').click();
  await expect(page).toHaveURL(/\/usage$/);
  await expect(page.locator('[data-surface="usage"]')).toBeVisible();
});
