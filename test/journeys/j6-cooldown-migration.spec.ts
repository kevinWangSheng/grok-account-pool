import { test, expect, type APIRequestContext } from '@playwright/test';
import {
  resetIdp, resetUpstream, addAccountViaRedirect, listAccounts, sendModelRequest,
  upstreamSeen, exhaustUpstream, dbSchedulerHealthByLabel, dbCooledLabels, dbBindingState, uuid,
} from './_helpers';

const isJ6Label = (label: string) => ['j6a@example.test', 'j6b@example.test'].includes(label);

// Drive two accounts into the pool and establish a sticky session on `convo`, then
// exhaust (429 free-usage-exhausted) whichever account is serving it. The pool may hold
// accounts from earlier journeys (one data dir per project for the whole run), so the
// served account is identified by which one enters cooldown — never assumed to be a/b.
async function stickAndExhaust(page: import('@playwright/test').Page, context: import('@playwright/test').BrowserContext, request: APIRequestContext) {
  await resetIdp(request);
  await resetUpstream(request);
  await page.goto('/accounts');
  await addAccountViaRedirect(page, context, request, { email: 'j6a@example.test', sub: 'sub-j6a' });
  await addAccountViaRedirect(page, context, request, { email: 'j6b@example.test', sub: 'sub-j6b' });
  // Both tests reuse these two identities and the cooldown window outlives the gap between
  // them; re-authorization clears a lingering cooldown, but asynchronously — wait for the
  // clean slate before exhausting, or the "exactly one cooled" checks below see residue.
  await expect.poll(() => dbCooledLabels().filter(isJ6Label).length, { timeout: 10_000 }).toBe(0);

  const clientId = uuid();
  const convo = uuid();
  const r1 = await sendModelRequest(request, { conversationId: convo, clientId, operation: 'new' });
  const r2 = await sendModelRequest(request, { conversationId: convo, clientId, operation: 'resume' });
  expect(r1.status, 'first request served').toBe(200);
  expect(r2.status, 'second request served').toBe(200);
  // Session stickiness: the same conversation lands on the same account both times.
  expect(r2.servedTail, 'sticky session → same account').toBe(r1.servedTail);
  const served = r1.servedTail!;

  const seen = await upstreamSeen(request);
  const servingBearer = Object.keys(seen).find(bearer => bearer.slice(-6) === served);
  expect(servingBearer, 'serving bearer identified').toBeTruthy();
  await exhaustUpstream(request, [servingBearer!]);

  // The sticky conversation may be served by ANY pooled account (incl. ones from earlier
  // journeys), and earlier journeys can leave their own cooldowns behind — so identify the
  // exhausted account as the DELTA: the one account that newly enters cooldown after r3.
  const cooledBefore = new Set(dbCooledLabels());

  // One request on the bound conversation now hits the exhausted account → 429 → cooldown.
  const r3 = await sendModelRequest(request, { conversationId: convo, clientId, operation: 'resume' });
  expect(r3.status, 'bound account is now exhausted').toBe(429);

  // The gateway records the cooldown just after it streams the 429 — poll for the write.
  await expect.poll(() => dbCooledLabels().filter(label => !cooledBefore.has(label)).length, { timeout: 5_000 }).toBe(1);
  const cooled = dbCooledLabels().filter(label => !cooledBefore.has(label));
  return { clientId, convo, served, cooledLabel: cooled[0] };
}

// J6 (what the product does today): session stickiness holds; a 429
// free-usage-exhausted puts the serving account into scheduler cooldown with a
// cooldown-until, the Pool surfaces "Cooling down…" in WHAT-TO-DO and the detail shows
// the cooldown-until; and NEW conversations correctly avoid the cooled account.
test('J6 sticky session, 429 → cooldown recorded + surfaced, new traffic avoids the cooled account', async ({ page, context, request }) => {
  const { convo, clientId, served, cooledLabel } = await stickAndExhaust(page, context, request);

  // Server truth: the serving account is cooling down, with a cooldown-until.
  const cooled = dbSchedulerHealthByLabel(cooledLabel)!;
  expect(cooled.state).toBe('cooldown');
  expect(cooled.cooldown_until).toBeTruthy();
  expect(cooled.consecutive_failures).toBeGreaterThanOrEqual(1);

  // UI truth: the cooled account's resolved STATUS is "limited" (cooling down), and the
  // detail carries the cooldown-until row.
  // The Accounts row keys on the pseudonymous handle — resolve it via the API.
  const cooledId = (await listAccounts(request)).items.find(item => item.label === cooledLabel)!.id;
  await page.goto('/accounts');
  const cooledRow = page.locator(`[data-account-id="${cooledId}"]`);
  await expect(cooledRow.locator('[data-status="limited"]')).toBeVisible({ timeout: 15_000 });
  await cooledRow.click();
  const detail = page.locator('[data-surface="account-detail"]');
  await expect(detail.locator('section:has(h3:text-is("Scheduling & bindings"))')).toContainText('Cooldown until');

  // New conversations avoid the cooled account and are served by the other one.
  const r5 = await sendModelRequest(request, { conversationId: uuid(), clientId, operation: 'new' });
  expect(r5.status).toBe(200);
  expect(r5.servedTail, 'a new conversation is not routed to the cooled account').not.toBe(served);

  // The still-bound original conversation remains bound to the cooled account (documents
  // the current no-migration behaviour asserted against in the fixme case below).
  expect(dbBindingState(convo, cooledLabel)).toBe('active');
  expect(convo).toBeTruthy();
});

// J6 (intended behaviour per PRODUCT_TEST_PLAN J6 / REDESIGN_V2 §3.1C). The three product
// bugs this journey found (BUG-J6-A/B/C) are fixed by W4 — see commit 03a4372.
test('J6 intended: Cooling-down STATUS, session migrates to the other account, returns to Serving after cooldown', async ({ page, context, request }) => {
  const { convo, clientId, served, cooledLabel } = await stickAndExhaust(page, context, request);

  const accounts = (await listAccounts(request)).items;
  const cooledId = accounts.find(item => item.label === cooledLabel)!.id;

  // BUG-J6-A — the resolved STATUS should be "limited" (cooling down, amber self-healing).
  await page.goto('/accounts');
  await expect(page.locator(`[data-account-id="${cooledId}"] [data-status="limited"]`)).toBeVisible();

  // BUG-J6-B — the bound conversation should migrate off the cooled account and proceed.
  const migrated = await sendModelRequest(request, { conversationId: convo, clientId, operation: 'resume' });
  expect(migrated.status).toBe(200);
  expect(migrated.servedTail).not.toBe(served);
  // The release commits just after the migrated response streams — poll, don't race it.
  await expect.poll(() => dbBindingState(convo, cooledLabel), { timeout: 5_000 }).toBe('released');

  // BUG-J6-C — after the cooldown window elapses the account returns to Serving.
  // The e2e config sets a 15s cooldown (see playwright.e2e.config.ts) so the intermediate
  // assertions above can't lose the race; the recovery poll must outlast that window.
  await expect.poll(() => dbSchedulerHealthByLabel(cooledLabel)?.state, { timeout: 25_000 }).toBe('healthy');
  await page.goto('/accounts');
  await expect(page.locator(`[data-account-id="${cooledId}"] [data-status="active"]`)).toBeVisible();
});
