import { expect, test, type APIRequestContext } from '@playwright/test';

type PageResult = { items: unknown[]; nextCursor: string | null; total?: number };

async function readPage(request: APIRequestContext, path: string): Promise<{ value: PageResult; elapsedMs: number; bytes: number }> {
  const started = performance.now();
  const response = await request.get(path);
  const elapsedMs = performance.now() - started;
  expect(response.status(), await response.text()).toBe(200);
  const body = await response.body();
  expect(body.byteLength).toBeLessThanOrEqual(1024 * 1024);
  return { value: JSON.parse(body.toString()) as PageResult, elapsedMs, bytes: body.byteLength };
}

async function countCollection(request: APIRequestContext, route: string): Promise<number> {
  let cursor: string | null = null; let count = 0;
  do {
    const separator = route.includes('?') ? '&' : '?';
    const page = await readPage(request, `${route}${separator}limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    count += page.value.items.length; cursor = page.value.nextCursor;
  } while (cursor);
  return count;
}

test('M13-V05 assembled large fixture preserves exact counts, bounded pages, cursors, DOM, and latency', async ({ page, request }, testInfo) => {
  const account = await readPage(request, '/api/management/v1/accounts?limit=50');
  expect(account.value.total).toBe(1_000);
  expect(account.value.items).toHaveLength(50);
  expect(account.value.nextCursor).toBeTruthy();

  const requestFirst = await readPage(request, '/api/management/v1/requests?limit=50');
  expect(requestFirst.value.items).toHaveLength(50);
  expect(requestFirst.value.nextCursor).toBeTruthy();
  const requestSecond = await readPage(request, `/api/management/v1/requests?limit=50&cursor=${encodeURIComponent(requestFirst.value.nextCursor!)}`);
  expect(requestSecond.value.items).toHaveLength(50);
  expect(new Set([...requestFirst.value.items, ...requestSecond.value.items].map(item => (item as { id: string }).id)).size).toBe(100);

  const session = await readPage(request, '/api/management/v1/sessions?limit=50');
  expect(session.value.items).toHaveLength(50);
  expect(session.value.nextCursor).toBeTruthy();

  const diagnosticsResponse = await request.get('/api/management/v1/diagnostics');
  expect(diagnosticsResponse.status(), await diagnosticsResponse.text()).toBe(200);
  const diagnostics = await diagnosticsResponse.json() as { observability: { eventCount: number; live: { backlogSize?: number } } };
  expect(diagnostics.observability.eventCount).toBe(10_000);
  expect(diagnostics.observability.live.backlogSize ?? 0).toBeLessThanOrEqual(10_000);
  expect(await countCollection(request, '/api/management/v1/requests')).toBe(10_000);
  expect(await countCollection(request, '/api/management/v1/sessions')).toBe(1_000);

  // V3 IA: /requests redirects into Activity › Requests; rows default to 20,
  // scale check uses the 50-row page size.
  await page.goto('/requests');
  await expect(page).toHaveURL(/\/activity\/requests$/);
  await expect(page.locator('[data-surface="activity-requests"]')).toHaveAttribute('data-data-source', 'live');
  await expect(page.locator('[data-live-state]')).toHaveAttribute('data-live-state', 'connected', { timeout: 2_000 });
  await page.locator('[data-action="rowsPerPage"]').selectOption('50');
  await expect(page.locator('[data-surface="requests-table"] tbody tr')).toHaveCount(50);
  await page.locator('[data-action="loadMoreRequests"]').click();
  await expect(page.locator('[data-surface="requests-table"] tbody tr')).toHaveCount(100);
  await expect(page.locator('[data-surface="requests-table"]')).toContainText('100 of');
  expect(await page.locator('*').count()).toBeLessThan(5_000);

  const latencySamples: number[] = [];
  for (let index = 0; index < 20; index += 1) latencySamples.push((await readPage(request, `/api/management/v1/requests?limit=50&search=${index.toString(16).padStart(2, '0')}`)).elapsedMs);
  const sorted = [...latencySamples].sort((a, b) => a - b);
  const apiP95Ms = sorted[Math.ceil(sorted.length * 0.95) - 1];
  expect(apiP95Ms).toBeLessThanOrEqual(250);
  await testInfo.attach('assembled-scale-thresholds.json', {
    body: JSON.stringify({ fixture: { accounts: 1_000, requests: 10_000, sessions: 1_000, events: 10_000 }, apiP95Ms, latencySamples, pageBytes: { accounts: account.bytes, requests: requestFirst.bytes, sessions: session.bytes }, renderedRequestRows: 100, domNodes: await page.locator('*').count() }, null, 2),
    contentType: 'application/json',
  });
});
