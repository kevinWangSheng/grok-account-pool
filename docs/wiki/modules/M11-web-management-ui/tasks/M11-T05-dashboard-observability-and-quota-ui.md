# M11-T05 — Dashboard observability and quota UI

Status: executed (2026-07-24, R2 batch 2 — see "R2 batch 2 result update" below). Owner visual
walkthrough passed 2026-07-24 on both the fixture candidates and the restarted real pool; the four
dashboard baseline images were promoted from `evidence/M11-T05/candidates/`. M13-V06's remaining
non-visual verification stays open.
Module: M11
Requirements: M11-R01, M11-R02, M11-R03, M11-R04, M11-R07, M11-R09, M11-R13, M11-R14
Depends on: M10-T05 executed with generated client; accepted Dashboard product decisions in DASHBOARD_EXECUTION_PACKET; M13-T05 browser fixtures available
Verified by: M13-V06
Test plan: [DSH-BR/A11Y/SEC/VIS](../../../DASHBOARD_TEST_PLAN.md#7-browser-operation-and-state-plan)

## What to build

Complete the Dashboard as a truthful operations surface using only the generated M10 client. Render
timeframe-aware operational KPI/trends, account capacity windows and eligible projections, while preserving
recent request/event operations and every explicit unknown/partial/stale state.

## Fixed information hierarchy

1. Header: title, timeframe (`1d`, `7d`, `30d`), last observation, refresh.
2. Operational KPI row: Requests, Tokens, Error rate, Active sessions. Serving/attention remains visible in
   pool summary/account section rather than consuming a data KPI slot.
3. Trend row: request and token trend; error-rate/latency visibility must remain accessible through chart
   series or adjacent summary without hiding exact values from screen readers.
4. Capacity row: one panel per observed quota period plus aggregate; unavailable quota has a plain-language
   evidence reason instead of a 0% chart.
5. Projection/pace: rendered only when `prerequisites.satisfied`; otherwise a compact reason, not speculative
   recommendation.
6. Accounts: current card/list behavior, real plan/quota/reset where available, source quality, deep link.
7. Recent requests and event stream: retain existing detail/navigation behavior.

## Presentation rules

- All visible values come from M10. No arithmetic beyond formatting and chart coordinate transformation.
- Known zero renders `0`; unknown renders `Unknown`/`Unavailable` with reason.
- Labels use observed period type; never hardcode 5-hour, weekly, monthly, cost or account-equivalent claims.
- Token detail includes input/output/reasoning/cached/total when present.
- Charts have textual summaries/tables, stable colors in light/dark, keyboard-reachable controls and no
  color-only status encoding.
- Loading preserves layout without fake numbers. Partial sections render independently. A refresh keeps the
  previous snapshot visibly stale until the new snapshot commits atomically.
- Responsive widths: desktop 1280x900 and narrow 390x844 are baseline targets; 200% zoom at 1280 CSS width
  must not hide controls or cause horizontal page overflow.
- Respect reduced motion. Existing privacy blur covers account labels and identifiers in new components.

## Scope and implementation locations

- Update `web/src/pages/DashboardV3.tsx`, generated-client consumers, focused components and V3 styles/tokens.
- Reuse the existing shadcn primitives, Lucide icons and Recharts already accepted by the V3 spike.
- Add/update `test/browser/v3-dashboard.spec.ts`; add assembled journey coverage under `test/journeys/`.
- Extend the visual-baseline target list only for approved Dashboard states. Candidate images go to the
  M13-V06 evidence directory before human acceptance.
- Do not change M07/M08 formulas, access backend modules directly, add dependencies, or redesign unrelated
  pages.

## Browser interaction contract

The automated journey must perform, in order:

1. open `/`, wait for typed snapshot and confirm no console/page error;
2. switch 1d → 7d → 30d and assert request query, label, bucket count and values update together;
3. refresh and assert atomic snapshot replacement/last-observed update;
4. keyboard traverse timeframe, chart summary, account view controls and recent-request dialog;
5. open account detail from Dashboard and return with selection/state preserved;
6. open/close request detail with mouse and Escape;
7. simulate quota unavailable, partial source, stale source, API error and reconnect/recovery;
8. confirm no horizontal overflow at narrow width and 200% zoom.

## How to verify

```text
npm run web:typecheck
npm run web:build
npm run web:csp-check
npm run web:test -- test/browser/v3-dashboard.spec.ts
npm run web:test:e2e
npm run web:test:product
npm test
npm run evidence:check
```

These commands are execution-time requirements, not performed while drafting this task.

## Verification cases

- Loading, empty, ready with zeros, ready with data, partial, stale, unknown, API error, disconnected and
  recovered.
- All timeframes, exact bucket ordering, previous comparison unavailable/available and refresh race.
- Quota supported/conditional/unavailable, multiple period kinds, expired reset, projection eligible/
  ineligible and mixed-account eligibility.
- 0/1/2/10/100 accounts; cards/list persistence and deep links.
- Long labels/reasons/numbers, localization-safe wrapping, narrow/desktop/zoom.
- Chromium and WebKit operations; keyboard/focus/Escape; reduced motion; axe serious/critical zero.
- CSP zero violations, no unexpected console errors, no credential/PII in DOM/network/screenshots/downloads.
- Candidate visual matrix: Dashboard light/dark × 1280/390 for ready, quota-unavailable and partial states.

## Required evidence

Component/build output, browser-operation matrix, assembled-runtime journey result, API/DOM reconciliation,
state matrix, axe/keyboard/zoom/reduced-motion/CSP/console/privacy reports, candidate screenshots and visual
diffs, browser versions, commands and `evidence/M11-T05/index.md`.

## Cleanup and rollback

Remove test profiles, screenshots outside evidence, downloads, ports, stores and servers. Preserve previous
accepted baselines until M13-V06 human review; rejected candidate images are removed without modifying the
accepted baseline set.

## Result update

Update M11 product design, requirement coverage, browser matrix and screenshot inventory. Do not mark the
task accepted until M13-V06 completes human visual review.

## R2 parity addendum (2026-07-24) — supersedes §Fixed information hierarchy where different

Target layout is codex-lb's Dashboard, block by block (field-level audit of the local checkout),
with Grok data-boundary substitutions:

1. **KPI card row (5 cards, each with sparkline)** — Requests (avg/hr-or-day sub-line), Tokens
   (sub-line `Cached: <compact> (<pct>%)`), **Credits** (replaces codex-lb "Est. API Cost";
   observed subscription-credit used/limit in provider-raw units, `--` when unobserved),
   Burn projection (`--` until projection prerequisites are satisfied), Error rate (sub-line
   `Top: <class>`). Δ badges vs previous window on Requests/Tokens (and Error rate) only when
   `canCompare`; **unlike codex-lb, "bad-up" metrics (error rate) color ▲ red, not green** —
   deliberate correction, recorded here so parity review doesn't flag it. Sparklines read the
   snapshot `trends` (no cost trend).
2. **Credits donuts + pace card** — one donut per **observed** period kind (currently monthly on the
   real pool; title from `periodKind`, never hardcoded "5-Hour"/"Weekly"), per-account segments
   colored by stable account index, center remaining/capacity, legend rows (blurred label + value +
   trailing "Used"), footer `Total X · Y% used`; donut renders only for windows with observed data,
   otherwise the plain-language unavailable reason. Pace/depletion card renders only when
   `projections.prerequisites.satisfied`; recommendations show required additional credits (no "Pro
   account equivalents").
3. **ACCOUNTS section** — header counts (`N registered · N active · N unavailable`), cards/list
   toggle persisted; card = blurred label + plan badge (+"—" when no plan claim) + status badge,
   per-observed-window usage bar with % tone (≥70 emerald/≥30 amber/else red) + reset countdown,
   credits value where observed, Details deep-link. codex-lb warm-up block and Reset-credits action
   are excluded (parity exclusions). List view columns mirror cards; client-side sort persisted.
4. **Request logs** — the R2 batch-1 table stays as delivered (already codex-lb parity).
5. **Status bar** — extend the existing StatusBar with last-observation time and active
   pool-policy/routing summary + app version (codex-lb bottom bar equivalents already partially
   present).
6. The old "Event stream" block stays removed (batch 1); §Fixed hierarchy item 7's "event stream"
   wording is superseded.
7. Refresh semantics: manual refresh + the existing 5s account poll (cooldown self-heal — must stay)
   plus snapshot refetch every 30s; atomic snapshot swap per the original task rules.

## R2 batch 2 result update (2026-07-24)

Executed per the addendum block-by-block; evidence and the exact command results are in
[evidence/M11-T05](../evidence/M11-T05/index.md). Highlights: 5-KPI row with sparklines and
`canCompare`-gated Δ badges (error-rate bad-up = red, the recorded deliberate codex-lb deviation);
Credits card + per-observed-periodKind donuts + prerequisites-gated pace/depletion card (never a
0% chart or hardcoded period names); accounts grid/list with plan badges, remaining-tone usage
bars, reset countdowns, observed credits and persisted sort; batch-1 request logs unchanged;
StatusBar carries last observation + product version; 5s account poll (cooldown self-heal)
retained alongside 30s snapshot refetch and manual refresh with atomic swap. Browser contract
items 1–6 and 8 automated (`v3-dashboard.spec.ts` fixture matrix + new
`test/journeys/j11-dashboard-snapshot.spec.ts` on the real backend, Chromium+WebKit, axe
serious/critical 0 both themes, 390px no overflow); item 7's simulated failure states remain
covered by the fixture failure matrix (error/conflict/forbidden/terminal/disconnected/retrying).
Gates: typecheck/build/CSP clean; fixture 104 passed (only the 6 pre-existing m12-operations
failures remain); product 19/20 + known webkit toast flake (passes solo); e2e 24/24;
`npm test` 404/404. Candidate screenshots for the M13-V06 visual gate are in
`evidence/M11-T05/candidates/`; accepted baselines were left untouched.

## Completion condition

The Dashboard exposes every accepted capability without fabricated data, passes the complete browser/state/
accessibility/security/visual contract, and is accepted by M13-V06.
