# M11-T10 — Dashboard information hierarchy and instrument redesign

Status: ready
Module: M11
Requirements: M11-R02–R04, M11-R07, M11-R09, M11-R13, M11-R14
Depends on: M11-T05 accepted; M11-T08 Activity requests surface; M08 operational-analytics bucket contract (see P1)
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## Why this task exists

The current Dashboard is laid out as a BI dashboard (five KPI cards, a credits donut, an account card
grid, a request table) for a surface whose real job is a single-operator instrument panel over ~5
accounts. The consequences are measurable, not stylistic:

- **The credits donut renders a false value.** `CreditsSection` builds slices only from observed `used`
  (`web/src/pages/DashboardV3.tsx:181-185`) and never appends a remaining-capacity slice; the
  `DonutSlice.track` field (`web/src/components/dashboard-cards.tsx:152`) is dead code. A window at
  8/15 000 used (0.05%) paints a fully filled ring while its centre label reads `14 992 remaining`.
- **Three surfaces express the same five accounts** — donut, account card grid, and the cards/list
  toggle — while none of them answers "which account needs me now".
- **No attention hierarchy.** An `exceeded` account at 12.5% error rate carries the same visual weight
  as everything else, so the one-second question cannot be answered.
- **Motion exists only at mount.** Recharts entrance plus a one-shot `DeltaBadge` fade; the 5s/30s polls
  then hard-swap values, so a live pool reads as a static image that is replaced every few seconds.
- **Layout is content-driven where it must be fixed.** `main { max-width: 1280px }`
  (`web/src/styles.css:105`) caps every page while `RequestLogsTable` carries `min-w-[1040px]`
  (`web/src/components/request-logs.tsx:71`), so the table sits permanently at its minimum; fixed `ch`
  columns hand all surplus width to the request-id column while Model/Route stay truncated; and rows
  vary between 56px and 84px because the Tokens and State cells append a second line.

## What to build

Replace the Dashboard's card-grid composition with an instrument layout carrying three explicit tiers:
an attention band that exists only when something needs the operator, one large primary value with one
full-width 24-hour chart, and one dense accounts table that absorbs the donut, the card grid and the
view toggle. Rebuild the request log as a fixed-row-height grid whose column widths are governed by
column role, with pagination as the primary control on Activity and a quiet secondary control on the
Dashboard. Add data-driven motion at three layers so that change is visible without layout movement.

Design reference: [`evidence/M11-T10/design/`](../evidence/M11-T10/index.md) — a self-contained spike
page plus light/dark and paged screenshots, reviewed with the owner on 2026-07-24. **Its behaviour is
normative for this task; its fixture values are not.** The evidence index also records the reference's
own known defects and the two layout traps found while building it.

## Preconditions

### P1 — Trend bucket granularity — RESOLVED 2026-07-28

`trends` granularity is owned by M08 operational-analytics; the Dashboard only forwards
`bucketSeconds` / `bucketCount` (`src/management/domains/t02-dashboard.mjs:205`).

`getDashboard({ timeframe: '1d' })` was called against both phase3 servers; both return
`bucketSeconds: 3600`, `bucketCount: 24`, with all four `trends` series 24 entries long.
Record: [`evidence/M11-T10/p1-bucket-observation.md`](../evidence/M11-T10/p1-bucket-observation.md).

**The chart renders 24 hourly buckets.** Three constraints follow:

- The client reads `snapshot.timeframe.bucketSeconds` — the snapshot flattens M08's `window.*`
  onto `timeframe.*` (`t02-dashboard.mjs:198-205`). `data-bucket-seconds` is fed from there.
- The window end is floored to the last complete UTC hour
  (`src/observability/operational-analytics.mjs:169`), so the rightmost bucket trails wall-clock
  by 0–59 minutes and does not change on a 5s poll. The axis is UTC hours and is never labelled
  "now"; L3 sliding-series motion has an hourly cadence on this chart.
- Bucket `value: null` is unknown and leaves a gap; `value: 0` is an observation and draws a
  baseline. The product server returns 24 zero request buckets with 24 null errorRate/latency
  buckets, so both renderings are exercised by the existing servers.

**This task does not change M08.** A backend bucket change requires its own accepted requirement.

### P2 — Selector contract is fixed in batch 1

Every batch below rewrites parts of `test/browser/v3-dashboard.spec.ts`. To avoid rewriting it five
times, the following contract is introduced in batch 1 and is append-only afterwards:

| Selector | Surface |
| --- | --- |
| `[data-surface="dashboard-attention"]` | attention band; **absent** when nothing needs attention |
| `[data-surface="dashboard-overview"]` | primary value + chart panel |
| `[data-metric="requests-24h"]` | the primary value |
| `[data-chart="requests-by-hour"]` | the full-width chart, with `data-bucket-seconds` |
| `[data-surface="dashboard-accounts"]` | retained name, new dense-table contents |
| `[data-account-id]` | retained per-account row handle |
| `[data-surface="request-logs"]` | log grid, with `data-page` / `data-page-size` / `data-live` |
| `[role="row"][data-request-id]` | log row handle, replacing `tbody tr` |

Retired by this task: `[data-surface="dashboard-kpis"]`, `[data-metric="credits-donut"]`,
`[data-surface="dashboard-credits"]`, `[data-metric="pace"]`, `[data-action="viewCards"]`,
`[data-action="viewList"]`, `[data-action="sort-label"]`, `[data-action="sort-state"]`.

`dashboard-kpis` is used as a readiness selector in `test/browser/v3-baselines.spec.ts` and
`test/journeys/j11-dashboard-snapshot.spec.ts`; both switch to `dashboard-overview` in batch 2.

## Accepted decisions

- **D1 — Log table DOM: CSS Grid with ARIA roles.** `<colgroup>` cannot express `fr`, so a `<table>`
  cannot deliver the column-role split (identity columns fixed in `ch`, content columns elastic in
  `fr`, identifier column fixed and no longer absorbing surplus). Cost: ~11 `tbody tr` assertions
  become role selectors, and `m13-v05-scale` must re-confirm 50/100-row performance.
- **D2 — The Dashboard drops the cards/list toggle and the name/state sort.** They belong to the
  Accounts workspace. The `grok-pool.dashboard-view` and `grok-pool.dashboard-accounts-sort`
  localStorage keys are removed with them.
- **D3 — 390px degrades to card lists.** One card per account (name+status / quota bar / credits+reset
  / note) and one card per request (time+account+state on the first line, tokens+duration on the
  second); pagination is retained; the chart drops to 90px without y-axis labels. Same data, different
  arrangement — no column hiding and no horizontal scrolling.

## Scope

- Include the Dashboard composition, the shared request-log component, the Activity requests surface
  that consumes it, the design tokens, the number formatting, and the motion primitives.
- Exclude any M08/M10 contract change, any backend bucket change, and any new metric that the
  current snapshot does not already carry.
- Exclude the Accounts, Usage and System pages except where they consume changed shared components
  (`web/src/components/account-usage.tsx`).

## Fixed UX

- The attention band renders only when at least one account needs the operator, names the account and
  its consequence, and distinguishes self-healing states from states requiring action. It is the only
  element permitted to wrap to a second line.
- Exactly one value on the page is set at display scale; every other value is ≤12px. Narrative strings
  never occupy a value slot — they belong to the sub-line.
- The credits donut is replaced by a per-account bullet bar carrying a pace marker. An account without
  an observed quota window renders a hatched track, never an empty bar: unknown is not zero.
- Row height is constant. No cell may grow the row: multi-line content is either joined on one line or
  moved to a tooltip or a detail affordance.
- Column widths follow column role — identity fixed, content elastic, numeric fixed and right aligned,
  identifier fixed. Surplus width never lands on the identifier column.
- Page size fits the available height by default, so a page neither clips its last row nor leaves a
  partial row of dead space; density and viewport changes recompute it.
- Page 1 is live. Any other page suspends the live stream, states that it is suspended and how to
  resume, and accumulates arrivals as a count rather than inserting them under the reader.
- Motion is layered: value transitions, change highlight and new-row entry, and continuous liveness
  (breathing sync indicator, sliding series, visible poll cycle). All motion animates `opacity`,
  `transform` and `color` only — never layout — so a 5s poll cannot make the page tremble.
  `prefers-reduced-motion` collapses every layer to an immediate swap.
- Grouped thousands render compactly at display scale and with commas in tables; the space-grouped
  form is retired because `8/15 000` reads as two numbers.
- Categorical colours are perceptually lightness-matched across themes and are held separate from the
  ok/warn/bad semantic set.

## Batches

Each batch is independently committed and independently verified.

| Batch | Content | Test impact (measured) |
| --- | --- | --- |
| 1 · Foundation | Density variables and lightness-matched `--c1`–`--c5` in `styles.css`; grouped-number change in `format.ts`; `useCountUp` / `useChangeFlash` / `SlidingSeries` primitives; P2 selector contract recorded. No visual change. | `v3-dashboard.spec.ts:15` (`8/15 000`) follows the format change |
| 2 · Overview | Attention band, primary value, full-width chart; `KpiCard` removed. P1 resolved first. | `v3-dashboard.spec.ts:10-20` rewritten; `dashboard-kpis` readiness selector replaced in `v3-baselines.spec.ts` and `j11-dashboard-snapshot.spec.ts` |
| 3 · Accounts table | `CreditsSection` / `CreditsDonut` removed; account card grid, view toggle and sort removed with their localStorage keys; dense accounts table added. | `v3-dashboard.spec.ts:43-75`; `v3-product.spec.ts`; `j7-invalid-grant-reauth.spec.ts`; `j11-dashboard-snapshot.spec.ts` |
| 4 · Request logs | Grid rewrite per D1, primary/secondary column tiering, Dashboard fixed window, Activity primary pagination. | `v3-activity.spec.ts` ~7 assertions; `m13-v05-scale.spec.ts` 3; `v3-dashboard.spec.ts:66` |
| 5 · Narrow and acceptance | 390px card degradation per D3; 24 baselines recaptured. | 8 Dashboard/requests baselines are human-gated |

## Verification cases

Attention band present/absent/self-healing-only; 0/1/2/5/50 accounts; observed, partial, unknown and
stale quota windows; pace marker ahead of, at and behind schedule; chart with hourly, coarser and
absent buckets; long account labels and long failure classes at every column width; constant row
height across every cell-content combination; page-size fit at 900/800/700 viewport heights and at
both densities; page 1 live versus suspended pages with buffered arrivals; reduced motion; light and
dark; 1600/1280/390; Chromium and WebKit; keyboard, axe, zoom, CSP and privacy; the 50/100-row scale
gate; visual baseline matrix.

## Expected behavior

- An operator can answer "is anything wrong, and with which account" within one second, and the answer
  is carried by visual weight rather than by reading small text.
- No surface renders an unknown or partial quota observation as zero or as a full ring.
- Live updates are visible as change without any layout movement, and are suppressible by
  `prefers-reduced-motion`.
- Column widths, row heights and page height stay constant while data changes underneath them.
- The Dashboard exposes no account management control that the Accounts page does not own.

## How to verify

```text
npm run check
npm run web:typecheck
npm run web:build
npm run web:test
npm run web:test:product
npm run web:test:e2e
npm run web:test:scale
npm run web:csp-check
npm run evidence:check
```

Reconcile the rendered attention band, primary value, chart buckets, per-account quota rows and log
rows against one independent dashboard-snapshot manifest in Chromium and WebKit. Candidate images stay
human-gated.

## Required evidence

P1 bucket observation from both servers; per-batch command output; state matrices for
attention/quota/bucket/pagination; row-height and column-width invariance measurements; reduced-motion
and layout-stability evidence; scale-gate output before and after the D1 rewrite; light/dark
desktop/narrow candidates; human review; `evidence/M11-T10/index.md`.

## Risks

- **R1 — Batch 4 spans two pages.** The Grid rewrite lands on the Dashboard and Activity at once, and
  `m13-v05-scale` is a 50/100-row gate. If Grid regresses at scale, D1 falls back to percentage `<col>`
  and the column-role split is reduced accordingly.
- **R2 — retired.** P1 confirmed hourly buckets on both servers; the degradation path is not taken.
  The standing rule survives: a missing bucket is never compensated for by client-side interpolation.
- **R3 — Baseline acceptance is the only non-automatable gate** and is therefore scheduled last; the
  previous baselines are retained until it passes.

## Cleanup and rollback

Remove the retired components (`CreditsDonut`, `KpiCard`, `SparklinePlaceholder`), the retired
`data-action` handles, and the two retired localStorage keys. Keep the accepted route set unchanged.
Retain the previous 24 baselines until batch 5 is accepted; each batch is revertible on its own commit.

## Result update

Update M11 `PLAN.md` coverage, `PROGRESS.md`, the Dashboard entry in the management surface matrix, and
the visual inventory. Record the P1 outcome as a decision in the module plan.

## Completion condition

The Dashboard answers "is the pool safe, and what needs me now" in one glance without misrepresenting
any observation; layout stays still while data moves; and M13-V07 accepts the browser evidence and the
human visual review.
