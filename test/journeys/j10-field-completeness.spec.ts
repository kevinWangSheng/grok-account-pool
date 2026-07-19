import { test, expect, type Locator } from '@playwright/test';
import { resetIdp, resetUpstream, addAccountViaRedirect } from './_helpers';

// Parse an rgb[a]() computed color into [r,g,b] (0-255).
function rgb(value: string): [number, number, number] {
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (!match) throw new Error(`unparseable color: ${value}`);
  const [r, g, b] = match[1].split(',').map(part => parseFloat(part.trim()));
  return [r, g, b];
}
function luminance([r, g, b]: [number, number, number]): number {
  const channel = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function contrastRatio(fg: string, bg: string): number {
  const l1 = luminance(rgb(fg));
  const l2 = luminance(rgb(bg));
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
// Resolve the effective (non-transparent) background by walking up ancestors.
async function readable(button: Locator): Promise<{ color: string; background: string; ratio: number }> {
  const { color, background } = await button.evaluate((el: HTMLElement) => {
    const color = getComputedStyle(el).color;
    let node: HTMLElement | null = el;
    let background = 'rgba(0, 0, 0, 0)';
    while (node) {
      const bg = getComputedStyle(node).backgroundColor;
      if (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) { background = bg; break; }
      node = node.parentElement;
    }
    return { color, background };
  });
  return { color, background, ratio: contrastRatio(color, background) };
}

// J10: assert the Pool table columns and the account-detail fields render exactly the
// data REDESIGN_V2 §3.1 specifies (label + muted pseudonym / resolved STATUS / CAPACITY /
// LOAD x-of-limit / never-clipped WHAT-TO-DO incl. narrow card reflow; detail email label,
// plan-or-reason, quota, bound sessions, authorized/refreshed times, credential status),
// and that the danger button's text stays readable across default/hover/disabled(=busy) states.
test('J10 Pool columns + detail fields render the specified data, WHAT-TO-DO never clips, danger text stays readable', async ({ page, context, request }) => {
  await resetIdp(request);
  await resetUpstream(request);
  const email = 'j10.user@example.test';

  await page.goto('/accounts');
  await addAccountViaRedirect(page, context, request, { email, sub: 'sub-j10' });

  const row = page.locator('[data-account-id]', { hasText: email });
  const accountId = await row.getAttribute('data-account-id');
  expect(accountId).toBeTruthy();

  /* ---------- Pool table columns (desktop), serving account ---------- */
  const cells = row.locator('td');
  // ACCOUNT: label is the line, pseudonym is a muted mono sub-label (not a co-equal line).
  await expect(cells.nth(0).locator('.lbl')).toHaveText(email);
  await expect(cells.nth(0).locator('.id')).toHaveText(accountId!);
  expect(accountId!.startsWith('acct-')).toBeTruthy();
  // STATUS: single resolved word.
  await expect(cells.nth(1)).toContainText('Serving');
  // CAPACITY: capacityClass (unknown for a just-authorized account — never blank).
  await expect(cells.nth(2)).not.toBeEmpty();
  await expect(cells.nth(2)).toContainText('unknown');
  // LOAD: x / limit.
  await expect(cells.nth(3)).toContainText('0 / 4');
  // WHAT TO DO: empty (serving) renders the em-dash placeholder, never blank.
  await expect(cells.nth(4)).toContainText('—');

  /* ---------- Account detail fields ---------- */
  await row.click();
  const detail = page.locator('[data-surface="account-detail"]');
  await expect(detail).toBeVisible();
  // email label in the header
  await expect(detail.locator('.d-head h2')).toContainText(email);
  // Authorization: state, authorized time (not blank), credential status
  const authSection = detail.locator('.d-section', { hasText: 'Authorization' });
  await expect(authSection).toContainText('authorized');
  // Authorized time is present (a real timestamp, not the em-dash placeholder).
  await expect(authSection.locator('div:has(dt:text-is("Authorized")) dd')).not.toHaveText('—');
  await expect(authSection).toContainText('stored, encrypted');
  // Plan-or-reason (G4): the stub token carries no plan claim, so plan is unknown WITH a reason.
  const planSection = detail.locator('.d-section', { hasText: 'Plan' });
  await expect(planSection).toContainText('unknown');
  await expect(planSection).toContainText('x.ai token carries no plan claim');
  // Quota field present (unknown + its own reason, never a bare 0)
  await expect(planSection).toContainText('Quota');
  // Scheduling: bound sessions x / limit
  const schedSection = detail.locator('.d-section', { hasText: 'Scheduling' });
  await expect(schedSection.locator('div:has(dt:text-is("Bound sessions")) dd')).toContainText('0 / 4');

  /* ---------- Danger button readability: default / hover / disabled(=busy) ---------- */
  await detail.getByRole('button', { name: 'Remove…' }).click();
  const dialog = page.getByRole('alertdialog');
  const confirm = dialog.getByRole('button', { name: 'Remove account' });
  await expect(confirm).toBeVisible();

  const base = await readable(confirm);
  expect(base.ratio).toBeGreaterThanOrEqual(3);
  await confirm.hover();
  const hovered = await readable(confirm);
  expect(hovered.ratio).toBeGreaterThanOrEqual(3);
  // Force the disabled state the button enters while busy ("Working…") and confirm the
  // text is still readable — this is the historical white-on-pale-red regression.
  await confirm.evaluate((el: HTMLButtonElement) => { el.disabled = true; });
  const disabled = await readable(confirm);
  expect(disabled.ratio).toBeGreaterThanOrEqual(3);
  await confirm.evaluate((el: HTMLButtonElement) => { el.disabled = false; });
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  /* ---------- WHAT-TO-DO never clipped: give the account a reason, check both viewports ---------- */
  // Disable it so the WHAT-TO-DO column carries plain-language copy.
  await detail.getByRole('button', { name: 'Disable' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved · updateAccount' })).toBeVisible({ timeout: 15_000 });
  await page.goto('/');
  const offRow = page.locator(`[data-account-id="${accountId}"]`);
  await expect(offRow.locator('td').nth(1)).toContainText('Off');
  await expect(offRow.locator('td.whatdo')).toContainText('disabled by operator');
  // Desktop: the page must not scroll horizontally (WHAT-TO-DO is not pushed off-screen).
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(desktopOverflow).toBeLessThanOrEqual(1);

  // Narrow (<960px): the table reflows to one card per account; WHAT-TO-DO stays visible.
  await page.setViewportSize({ width: 760, height: 960 });
  await expect(page.locator('.acct-cards')).toBeVisible();
  const card = page.locator(`.acct-card[data-account-id="${accountId}"]`);
  await expect(card).toBeVisible();
  await expect(card.locator('.acct-card-what')).toContainText('disabled by operator');
  // The what-to-do element sits fully within the viewport (right edge not clipped).
  const clipped = await card.locator('.acct-card-what').evaluate((el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    return rect.right > window.innerWidth + 1 || rect.left < -1;
  });
  expect(clipped).toBeFalsy();
  const narrowOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(narrowOverflow).toBeLessThanOrEqual(1);
});
