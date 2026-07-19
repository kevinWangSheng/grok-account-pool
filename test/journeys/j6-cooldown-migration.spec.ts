import { test, expect, type APIRequestContext } from '@playwright/test';
import {
  resetIdp, resetUpstream, addAccountViaRedirect, listAccounts, sendModelRequest,
  upstreamSeen, exhaustUpstream, dbSchedulerHealthByLabel, dbCooledLabels, dbBindingStateByLabel, uuid,
} from './_helpers';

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

  // One request on the bound conversation now hits the exhausted account → 429 → cooldown.
  const r3 = await sendModelRequest(request, { conversationId: convo, clientId, operation: 'resume' });
  expect(r3.status, 'bound account is now exhausted').toBe(429);

  // The just-exhausted account is the one now in cooldown (J6 is the only journey that
  // cools an account, so there is exactly one).
  const cooled = dbCooledLabels();
  expect(cooled.length, 'exactly one account cooled down').toBe(1);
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

  // UI truth: the cooled account's WHAT-TO-DO says it is cooling down, and the detail
  // carries the cooldown-until row.
  // The Pool row keys on the pseudonymous handle — resolve it via the API.
  const cooledId = (await listAccounts(request)).items.find(item => item.label === cooledLabel)!.id;
  await page.goto('/');
  const cooledRow = page.locator(`[data-account-id="${cooledId}"]`);
  await expect(cooledRow.locator('td.whatdo')).toContainText('Cooling down', { timeout: 15_000 });
  await cooledRow.click();
  const detail = page.locator('[data-surface="account-detail"]');
  await expect(detail.locator('.d-section:has(h3:text-is("Scheduling"))')).toContainText('Cooldown until');

  // New conversations avoid the cooled account and are served by the other one.
  const r5 = await sendModelRequest(request, { conversationId: uuid(), clientId, operation: 'new' });
  expect(r5.status).toBe(200);
  expect(r5.servedTail, 'a new conversation is not routed to the cooled account').not.toBe(served);

  // The still-bound original conversation remains bound to the cooled account (documents
  // the current no-migration behaviour asserted against in the fixme case below).
  expect(dbBindingStateByLabel(cooledLabel)).toBe('active');
  expect(convo).toBeTruthy();
});

// J6 (intended behaviour per PRODUCT_TEST_PLAN J6 / REDESIGN_V2 §3.1C) — BLOCKED by
// three product bugs found by this journey (see W3 report):
//   BUG-J6-A: the resolved STATUS shows "Action needed", not "Cooling down". accountGroupReason
//             (web/src/copy.ts ~L86-88) keys on account.health === 'cooldown', but the 429 path
//             (SchedulerService.recordFailure) only writes scheduler_health; account.health_state
//             stays 'healthy', so the amber self-healing status is never shown for a real cooldown.
//   BUG-J6-B: no session migration. On a bound-account 429 the gateway (src/runtime/gateway.mjs)
//             records the failure + emits a recovery.decision event but never releases the binding;
//             SchedulerService.admit() routes a bound conversation to its account regardless of
//             cooldown, so every follow-up request on that conversation 429s (never migrates).
//   BUG-J6-C: no auto-recovery. scheduler_health.state stays 'cooldown' forever
//             (acquireRecoveryProbe/completeRecoveryProbe are never called from any runtime loop;
//             policy.mjs excludes on health_state without consulting cooldown_until expiry), so the
//             account never returns to Serving after the cooldown window elapses.
// Remove `.fixme` once the migration/recovery + status-resolution product fixes land.
test.fixme('J6 intended: Cooling-down STATUS, session migrates to the other account, returns to Serving after cooldown', async ({ page, context, request }) => {
  const { convo, clientId, served, cooledLabel } = await stickAndExhaust(page, context, request);

  const accounts = (await listAccounts(request)).items;
  const cooledId = accounts.find(item => item.label === cooledLabel)!.id;

  // BUG-J6-A — the Pool STATUS should resolve to "Cooling down" (amber self-healing).
  await page.goto('/');
  await expect(page.locator(`[data-account-id="${cooledId}"] td`).nth(1)).toContainText('Cooling down');

  // BUG-J6-B — the bound conversation should migrate off the cooled account and proceed.
  const migrated = await sendModelRequest(request, { conversationId: convo, clientId, operation: 'resume' });
  expect(migrated.status).toBe(200);
  expect(migrated.servedTail).not.toBe(served);
  expect(dbBindingStateByLabel(cooledLabel)).toBe('released');

  // BUG-J6-C — after the cooldown window elapses the account returns to Serving.
  await expect.poll(() => dbSchedulerHealthByLabel(cooledLabel)?.state, { timeout: 10_000 }).toBe('healthy');
  await page.goto('/');
  await expect(page.locator(`[data-account-id="${cooledId}"] td`).nth(1)).toContainText('Serving');
});
