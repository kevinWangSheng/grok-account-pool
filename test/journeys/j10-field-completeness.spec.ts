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
// Resolve the effective rendered background by alpha-compositing every ancestor's
// background-color in paint order (outermost first), ending with the element's own —
// V3's dark-mode destructive button (`dark:bg-destructive/60`) is intentionally
// semi-transparent, so its true on-screen color depends on what shows through it, not
// its raw background-color treated as opaque. Tailwind v4's CSS variables also serialize
// computed colors as oklab()/oklch() in this browser, not rgb() — normalize every color
// through a 1×1 canvas (which always reads back straight sRGBA via getImageData) instead
// of hand-parsing every possible CSS color syntax.
interface Rgba { r: number; g: number; b: number; a: number }
async function readable(button: Locator): Promise<{ color: string; background: string; ratio: number }> {
  const { color, background } = await button.evaluate((el: HTMLElement) => {
    const toRgba = (value: string): Rgba => {
      const canvas = document.createElement('canvas');
      canvas.width = 1; canvas.height = 1;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return { r, g, b, a: a / 255 };
    };
    const over = (top: Rgba, bottom: Rgba): Rgba => {
      const a = top.a + bottom.a * (1 - top.a);
      if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / a,
        g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / a,
        b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / a,
        a,
      };
    };
    const chain: HTMLElement[] = [];
    for (let node: HTMLElement | null = el; node; node = node.parentElement) chain.push(node);
    chain.reverse(); // <html> first, the button itself last
    let acc: Rgba = { r: 255, g: 255, b: 255, a: 1 }; // opaque canvas behind <html>
    for (const node of chain) acc = over(toRgba(getComputedStyle(node).backgroundColor), acc);
    const fg = toRgba(getComputedStyle(el).color);
    const toRgbaString = (c: Rgba) => `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${c.a})`;
    return { color: toRgbaString(fg), background: toRgbaString(acc) };
  });
  return { color, background, ratio: contrastRatio(color, background) };
}

// J10: assert the Accounts list row and the account-detail fields render exactly the
// data REDESIGN_V3 §4/§5 specifies (label + muted mono pseudonym / resolved STATUS badge /
// detail email label, plan-or-reason, quota, capacity, bound sessions, authorized/refreshed
// times, credential status), and that the danger button's text stays readable across
// default/hover/disabled(=busy) states.
//
// V3's Accounts page is a two-pane option-list + detail, not the old Pool table — it has
// no ACCOUNT/STATUS/CAPACITY/LOAD/WHAT-TO-DO columns. CAPACITY and LOAD never appeared on
// the list row in V3 (only in the detail's Plan & capabilities / Scheduling sections, both
// still asserted below); the list row's one-line reason is simply omitted when an account
// is fully eligible instead of rendering an always-present em-dash placeholder cell.
test('J10 Accounts row + detail fields render the specified data, reason text never clips, danger text stays readable', async ({ page, context, request }) => {
  await resetIdp(request);
  await resetUpstream(request);
  const email = 'j10.user@example.test';

  await page.goto('/accounts');
  await addAccountViaRedirect(page, context, request, { email, sub: 'sub-j10' });

  const row = page.locator('[data-account-id]', { hasText: email });
  const accountId = await row.getAttribute('data-account-id');
  expect(accountId).toBeTruthy();

  /* ---------- Accounts list row (desktop), serving account ---------- */
  // ACCOUNT: label is the line, pseudonym is a muted mono sub-label (not a co-equal line).
  await expect(row.locator('[data-field="label"]')).toHaveText(email);
  await expect(row.locator('[data-field="id"]')).toHaveText(accountId!);
  expect(accountId!.startsWith('acct-')).toBeTruthy();
  // STATUS: single resolved badge.
  await expect(row.locator('[data-status="active"]')).toBeVisible();
  // CAPACITY and LOAD are not list-row fields in V3 (dropped columns — see file header);
  // both are covered below via the account detail instead.

  /* ---------- Account detail fields ---------- */
  await row.click();
  const detail = page.locator('[data-surface="account-detail"]');
  await expect(detail).toBeVisible();
  // email label in the header
  await expect(detail.locator('h2').first()).toContainText(email);
  const kv = (section: Locator, label: string) =>
    section.locator('div', { has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) }).locator('span').last();
  // Authorization: state, authorized time (not blank), credential status
  const authSection = detail.locator('section', { hasText: 'Authorization' });
  await expect(authSection).toContainText('authorized');
  // Authorized time is present (a real timestamp, not the em-dash placeholder).
  await expect(kv(authSection, 'Authorized')).not.toHaveText('—');
  await expect(authSection).toContainText('stored, encrypted');
  // Plan-or-reason (G4): the stub token carries no plan claim, so plan is unknown WITH a reason.
  const planSection = detail.locator('section', { hasText: 'Plan' });
  await expect(planSection).toContainText('unknown');
  await expect(planSection).toContainText('x.ai token carries no plan claim');
  // Quota field present (unknown + its own reason, never a bare 0)
  await expect(planSection).toContainText('Quota');
  // Capacity: capacityClass (unknown for a just-authorized account — never blank).
  await expect(planSection.locator('[data-capacity="unknown"]')).toBeVisible();
  await expect(planSection.locator('[data-capacity="unknown"]')).toContainText('unknown');
  // Scheduling: bound sessions x / limit
  const schedSection = detail.locator('section', { hasText: 'Scheduling' });
  await expect(kv(schedSection, 'Bound sessions')).toContainText('0 / 4');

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

  /* ---------- Reason text never clipped: give the account a reason, check both layouts ---------- */
  // Disable it so the row's one-line reason carries plain-language copy.
  await detail.getByRole('button', { name: 'Disable' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved · updateAccount' })).toBeVisible({ timeout: 15_000 });
  await page.goto('/accounts');
  const offRow = page.locator(`[data-account-id="${accountId}"]`);
  await expect(offRow.locator('[data-status="deactivated"]')).toBeVisible();
  await expect(offRow.locator('[data-field="summary"]')).toContainText('disabled by operator');
  // Desktop: the page must not scroll horizontally (the reason line is not pushed off-screen).
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(desktopOverflow).toBeLessThanOrEqual(1);

  // Narrow (<960px): V3 has no table-to-card reflow (.acct-cards/.acct-card don't exist —
  // the two-pane Accounts list collapses to detail-only when an account is selected, per
  // useMediaQuery('(max-width: 960px)') in AccountsV3Page). The equivalent "reason text
  // never clipped" guarantee lives in the detail's why-not-serving block, which wraps
  // instead of truncating — assert that instead of the old card-reflow layout.
  await page.setViewportSize({ width: 760, height: 960 });
  await page.goto(`/accounts?selected=${accountId}`);
  const narrowDetail = page.locator('[data-surface="account-detail"]');
  await expect(narrowDetail).toBeVisible();
  const whyBlock = narrowDetail.locator('[data-surface="why-not-serving"]');
  // The detail's why-copy sentence-cases its lead ("Disabled by operator.") where the list
  // row's one-line summary stays lowercase ("disabled by operator") — same fact, different
  // copy path (reasonCopy() vs exclusionSummary()); match case-insensitively.
  await expect(whyBlock).toContainText(/disabled by operator/i);
  // The why-not-serving block sits fully within the viewport (right edge not clipped).
  const clipped = await whyBlock.evaluate((el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    return rect.right > window.innerWidth + 1 || rect.left < -1;
  });
  expect(clipped).toBeFalsy();
  const narrowOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(narrowOverflow).toBeLessThanOrEqual(1);
});
