# M11-T06 — Accounts and OAuth product completion

Status: executed
Module: M11
Requirements: M11-R01–R06, M11-R09, M11-R13, M11-R14
Depends on: M10-T06 executed; Dashboard quota contract as available; accepted full-product IA or current-route fallback
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Complete the Accounts list/detail and OAuth journeys at codex-lb's information density using Grok semantics
and only the generated M10 client.

## Scope

- Include complete account list/detail, supported controls, OAuth/reauthorization and related-resource links.
- Preserve current direct routes while adopting the accepted full-product IA.
- Exclude direct backend/storage access and codex-only auth export/import/reset-credit/proxy behavior.

## Fixed page behavior

- Search, status/attention filters and sort; selected account remains URL-addressable.
- List row exposes recognizable label/pseudonym, resolved state, capacity, load, plan quality and next action.
- Detail groups Identity, Authorization, Capacity/usage, Scheduling/bindings, Recent failures and Related
  resources. Unknown fields include a reason.
- Controls cover label, priority, weight, enable/disable/drain/remove, refresh and reauthorize with committed
  state, conflicts, audit identity and consequences for bindings.
- OAuth covers launch/manual supported flow, pending countdown, expiry, denial, retry, cancel, duplicate
  identity and reauthorization without exposing secret material.
- No codex-only auth export/import/reset-credit/proxy controls.

## Verification cases

Empty → add; add two accounts; duplicate identity; authorization expiry/start-over; refresh and invalid grant;
state/control sequence; remove/re-add; conflict; account → request/session/usage/audit deep links; narrow
list/detail; keyboard/dialog/focus; privacy blur; disconnected/recovery.

## Expected behavior

- URL-addressable list/detail and OAuth state survives refresh/back/forward without exposing protected data.
- Mutations retain pending/committed/rejected/conflict consequences and reconcile to server state.
- Every unavailable value and failed lifecycle step explains the reason and recovery action.

## How to verify

```text
npm run check
npm run web:typecheck
npm run web:build
npm run web:test
npm run web:test:product
npm run web:test:e2e
npm run web:csp-check
npm run evidence:check
```

Run component/fixture state coverage first, then the production-server OAuth/account journeys in Chromium and
WebKit with isolated IdP, account store and browser profiles. Fixture-only success cannot prove acceptance.

## Required evidence

Field/state/workflow coverage, production-server journeys, API/DOM reconciliation, Chromium/WebKit,
accessibility/privacy/CSP, visual candidates for list/detail/OAuth/error in light/dark desktop/narrow,
commands and `evidence/M11-T06/index.md`.

## Cleanup and rollback

Remove isolated accounts/OAuth state/browser profiles. Real OAuth is separately authorized. Candidate
visuals do not overwrite accepted baselines before human review.

## Result update

Update M11 design/coverage and complete-product visual inventory.

## Completion condition

An operator can complete every account/OAuth lifecycle and explain why an account is or is not serving
without raw APIs/logs; M13-V07 records automated and human acceptance.

## Execution record 2026-07-24

Accounts list/detail and OAuth journeys are complete on the M10-T06 operator contract through
the generated client only (regenerated, 49 operations; no codex-only controls, no direct
backend access). Fixture tier 31/31 (adds privacy-blur computed-filter and dialog
focus-trap/Escape/focus-return assertions; Tab-wrap asserted on Chromium — WebKit's macOS
keyboard-access default keeps Tab off buttons). Production-server journeys 22/22 in
Chromium + WebKit after two corrections: (1) a quota-wiring `Proxy` around the OAuth service
broke the private-field brand check and 500'd every callback — rebound methods to the real
instance in `src/runtime/application.mjs`; (2) J6's detail selector updated to the renamed
"Scheduling & bindings" heading. Full fixture suite 98 passed, product 20/20, tsc/build/CSP
green. 20 visual candidates (list/detail/error/OAuth × light/dark × desktop/narrow)
regenerated against the current UI. Evidence: [evidence/M11-T06/index.md](../evidence/M11-T06/index.md).
Task-level `executed` only; M13-V07 automated+human acceptance and the M11-V01 visual/
screen-reader gate remain open. Known thin spots for M13-V07: duplicate-identity/conflict/
deep-links are fixture-proven only; no dedicated disconnected→recovery accounts case.

## R2 batch 1 result update (2026-07-24)

Owner walkthrough R2 (handoff §2 item 1–3) — request-surface defect pass, executed with the M10-T06
DTO extension:

- Shared `web/src/components/request-logs.tsx` table (codex-lb Request Logs parity) now renders on
  both the Activity requests page and the Dashboard: Time (stacked time/date), Account
  (privacy-blurred label with `+N` multi-account marker, "Unassigned" fallback), Model (`+N`),
  Route, State (+failure class), Tries, Tokens (compact total, `≈` when incomplete, "N cached"
  sub-line only when observed > 0), Duration, Request id. Missing values render "—", never 0.
- Dashboard: the internal event-catalog "Event stream" block is removed and replaced by the
  Request Logs table (codex-lb's corresponding section); "Recent requests" was folded into it.
  The newest-first defect was this caller omitting `sort=-receivedAt` — fixed. The 5s account/
  request polling loop is retained (cooldown self-heal dependency).
- Request detail dialog gains an Account/Model/Duration/Tokens facts panel.
- Evidence (2026-07-24 gates): Node 400/400; web tsc/vite build clean; fixture suite 98 passed
  (m12-operations' 6 failures reproduce identically on the pre-change baseline — pre-existing,
  out of batch scope); product 20/20 (one webkit settings-toast flake reproduces on baseline too;
  isolated re-run passes); real-backend journeys 22/22 (Chromium+WebKit); CSP scan and
  evidence:check clean. Scrollable table region carries `role="region"`+`tabIndex` (axe
  scrollable-region-focusable clean in both themes).
- Visual candidates regenerated for the affected surfaces only (dashboard, requests baselines and
  assembled-dashboard shots); unrelated screenshot churn from full-suite runs was restored.
  Human visual review remains open (M11-V01/M13-V05), M13-V07 owns acceptance.
- Addendum (owner batch-1 review): a Plan badge column (codex-lb tier tones, "—" when the provider
  carried no plan claim) was added between Account and Model; affected specs re-passed (27) and
  journeys 22/22.

## R2 batch 3 addendum (2026-07-24) — account detail usage panes (EXECUTED same day)

Source: owner request after batch-2 acceptance ("account 详情要有图形化用量视图,不能只是纯数据") +
fresh field-level audit of the codex-lb Account Detail pane (local checkout: `account-detail.tsx`,
`account-usage-panel.tsx`, `account-token-info.tsx`, `account-actions.tsx`, trends
`service.py`/`mappers.py`). Key audit facts that shape this plan:

- codex-lb's detail is a master-detail right pane composing list + `/trends` + reset-credits calls.
- Its **7-day trend chart plots quota REMAINING-PERCENT** (Y fixed 0–100, 168×1h UTC buckets,
  area per window kind + dashed scheduled line), NOT request/token counts.
- "Token Status" is **OAuth credential health** (Access expiry / Refresh stored / ID token parsed),
  not token usage.
- The only USD field on the surface is the request-logs-total line (`total_cost_usd`).

Data availability audited on our side: quota trend → `getQuotaHistory` (per-account observations
every ~15 min since 2026-07-24, metrics incl. `subscription-credit.monthly.used-percent`);
usage counts/token breakdown → existing `getOperatorAccount` (`tokens` totals incl.
input/output/reasoning/cached, `requests`, `related.*.count`) and `getUsageAnalytics`
(`groupBy=account`, all categories); OAuth health → operator detail `authorization`
(accessTokenExpiresAt/credentialPresent/lastErrorClass). **No new M10 contract or storage query is
required**; the one genuine backend gap (per-account request time-series) is NOT needed because
codex-lb's chart is quota-based.

Planned blocks (merged into the existing AccountsV3 detail surface, reusing dashboard-cards
primitives):

1. **Usage card**: per observed-periodKind quota rows — "<PeriodKind> remaining" with
   `100−usedPercent` tone bars (≥70 emerald/≥30 amber/else red, same semantics as the dashboard
   accounts grid) + "Reset in …" countdown from `resetAt`; plus a request-logs-total line
   `<tokens> tok · <cached> cached · <req> req · credits <used>/<limit>` — the credits pair
   substitutes codex-lb's `total_cost_usd` (no USD source; same substitution as the dashboard).
2. **7-day trend chart**: remaining-percent line/area from `getQuotaHistory`
   (`subscription-credit.<periodKind>.used-percent` leaves, `observedFrom = now−7d`), plotted at
   observation timestamps (no client-side bucketing/averaging — M07 owns formulas). **Deliberate
   deviations from codex-lb, recorded here**: no carry-forward gap-fill and no default-100 before
   the first sample (fabricated values are prohibited — gaps render as gaps with the observation
   count stated); no "scheduled" dashed projection line (that is a codex-lb plan-table construct;
   our projections stay in the M07 prerequisites-gated pace card).
3. **Token status**: two sub-blocks — (a) OAuth credential health rows mapped from operator detail
   (`Access: Valid (…)/Expired/Missing`, `Refresh: Stored/Missing`, plan claim source), (b) token
   usage breakdown input/output/reasoning/cached/total from `tokens.totals` (all-time, labeled as
   such; null = Unknown, never 0).
4. **Controls**: the existing M11-T06 action set stays the layout's bottom bar. codex-lb's Routing
   dropdown maps to the existing priority/weight/state controls (no new routing-policy concept —
   M04 owns policy); codex-lb "Force probe" maps to the existing M07-T03 quota refresh trigger.
5. **Exclusions** (parity exclusions + privacy): proxy-pool binding, Trusted Access, warm-up
   toggle, upstream reset credits, and **auth export** (credential egress violates the M09
   boundary — never port).

Decisions needing owner confirmation before execution: (a) credits-pair substitution for the USD
line; (b) honest-gap trend rendering instead of codex-lb's carry-forward fill; (c) the
routing→existing-controls mapping (no new backend); (d) the exclusion list above.

Verification plan: extend `test/browser/v3-accounts.spec.ts` (fixture: usage card values, trend
presence/empty-state, token status rows, axe both themes) + a real-backend journey extension
(detail shows real monthly quota rows and the 7-day trend once ≥1 observation exists); gates per
§How to verify plus `npm run web:test:e2e`. Evidence to `evidence/M11-T06/` with new candidates
for the detail surface only.

### R2 batch 3 result update (2026-07-24)

Owner resolved the four decisions same-day: (a) credits-pair substitution confirmed (the summary
line IS the account's usage: tokens/cached/requests + credits used/limit); (b) honest-gap trend
rendering explained and applied (fabrication is a hard product rule, not a preference); (c) the
routing block is DROPPED entirely (not even mapped); (d) exclusions confirmed — the codex-lb auth
export is deleted from parity scope for good (credential egress).

Shipped: `web/src/components/account-usage.tsx` (AccountUsageCard / AccountTrendChart /
AccountTokenStatus) wired into the AccountsV3 detail pane in codex-lb order (Usage → 7-day trend →
Token status → existing sections/controls). Trend fetch pages `getQuotaHistory` at the contract
cap (limit 200, cursor-follow ≤10 pages) over `observedFrom = now−7d`; plotted as raw
remaining-percent points per periodKind, Y fixed 0–100, gaps stay gaps. Contract note: the
`getQuotaHistory` operation now DECLARES the already-implemented `Cursor`/`Limit` parameters
(x-m11-consumer + M11-T06) — the real transport rejects undeclared params, which the fixture had
masked; registry/client regenerated (49 ops, in sync). Fixture server gained a deterministic
7-day used-percent series + latest used/limit/used-percent windows and honors
account/observedFrom/observedTo/limit on `/quota/history`.

Also in this batch on owner feedback after the live walkthrough: dashboard/global density polish
(KPI cards p-5 / text-3xl / h-14 sparklines with leading-trailing null trimming so the observed
segment spans the card, donut h-48, request-logs table text-sm rows — shared with ActivityV3) and
an M10-T05 composer fix: quota windows with valid boundaries but a null provider periodKind (the
real billing route carries no period label) now aggregate instead of being excluded — the live
pool's Credits card/donut had been empty because of it (new regression test in
`test/m10-t05-dashboard-snapshot.test.mjs`).

Follow-up (same day, owner feedback "charts feel static/stiff"): motion + chart-softening pass —
Recharts entrance animations (700-800ms ease-out) on sparklines/donut/account trend, all gated by a
reactive `usePrefersReducedMotion()` hook (`web/src/lib/motion.ts`) plus `motion-reduce:` CSS
guards (the M11 reduced-motion rule holds); sparkline and account-trend fills became
fade-to-transparent gradients with rounded 2px strokes, the donut gained rounded segment ends and
a muted background track ring, the trend frame lightened (dashed grid, no axis lines). Animation
is presentation-only — no interpolated values, no layout motion. Affected specs re-passed 50/50.

Gates 2026-07-24 (all green): Node 405/405; tsc/vite/CSP/evidence/contract clean; fixture 106
passed (only the 6 pre-existing m12-operations failures); product 20/20; journeys e2e 24/24.
Verified live on the real pool after restart: monthly remaining rows, 16-observation 7-day trend,
credits 8/15 000 summary, populated donut 19 963/20 000. Evidence images refreshed for the
affected surfaces only (accounts detail/list, dashboard, requests); human visual gates M11-V01/
M13-V05/M13-V07 keep their remaining scope.
