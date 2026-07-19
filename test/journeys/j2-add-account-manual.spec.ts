import { test, expect, type Page } from '@playwright/test';
import { resetIdp, configureIdp, listAccounts } from './_helpers';

// Read the out-of-band code the stub IdP displays in the "continue sign-in" popup.
async function readOobCode(page: Page, context: import('@playwright/test').BrowserContext): Promise<string> {
  const card = page.locator('[data-oauth-workflow]');
  const [popup] = await Promise.all([
    context.waitForEvent('page'),
    card.getByRole('link', { name: 'Continue sign-in' }).click(),
  ]);
  await popup.waitForLoadState('load');
  const code = (await popup.locator('#oob-code').innerText()).trim();
  await popup.close();
  return code;
}

// J2: manual paste-code channel. A wrong code gives a clear error and never leaks; a
// mistyped code spends the OAuth transaction (single-use, by design), so the operator
// recovers with Start over + a fresh code and then completes. The code value must never
// reach the URL or browser storage.
test('J2 manual paste-code channel: wrong code errors and never leaks, recover via start over', async ({ page, context, request }) => {
  await resetIdp(request);
  const email = 'j2.user@example.test';
  await configureIdp(request, { mode: 'manual', email, sub: 'sub-j2' });
  const beforeTotal = (await listAccounts(request)).total;

  await page.goto('/accounts');
  await page.getByRole('button', { name: '+ Add account' }).first().click();
  const card = page.locator('[data-oauth-workflow]');
  await expect(card).toBeVisible();

  await readOobCode(page, context); // provider tab shows a code (discarded — we test the wrong-code path first)
  const input = card.getByLabel('Paste the code shown by x.ai');
  const wrong = 'totally-wrong-code';
  await input.fill(wrong);
  await card.getByRole('button', { name: 'Complete sign-in' }).click();

  // Clear error, no account created, and the code never lands in the URL or storage.
  await expect(card.getByRole('alert')).toBeVisible({ timeout: 5_000 });
  expect((await listAccounts(request)).total).toBe(beforeTotal);
  expect(page.url()).not.toContain(wrong);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(wrong);

  // A spent transaction flips the card to a recoverable state; Start over is retryable.
  await expect(card.getByRole('button', { name: 'Start over' })).toBeVisible({ timeout: 10_000 });
  await card.getByRole('button', { name: 'Start over' }).click();

  const card2 = page.locator('[data-oauth-workflow]');
  await expect(card2).toContainText('Authorization in progress');
  const realCode = await readOobCode(page, context);
  expect(realCode).toMatch(/^code-/);
  await card2.getByLabel('Paste the code shown by x.ai').fill(realCode);
  await card2.getByRole('button', { name: 'Complete sign-in' }).click();
  await expect(card2).toContainText('Authorization completed');

  const after = await listAccounts(request);
  expect(after.total).toBe(beforeTotal + 1);
  expect(after.items.some(account => account.label === email)).toBeTruthy();
  // The real code likewise never persists to the URL or storage.
  expect(page.url()).not.toContain(realCode);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(realCode);
});
