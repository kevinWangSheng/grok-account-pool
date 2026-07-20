# Dashboard 数据、运行时、浏览器与视觉测试计划

Status: designed; no test code written and no test executed (2026-07-19)

Normative inputs:

- [Dashboard execution packet](DASHBOARD_EXECUTION_PACKET.md)
- [Dashboard research report](CODEXLB_GROK_DASHBOARD_RESEARCH_REPORT.md)
- [Phase 3 test plan](PHASE3_TEST_PLAN.md)
- [Product test plan](PRODUCT_TEST_PLAN.md)
- [Real-account test policy](testing/REAL_ACCOUNT_TEST_POLICY.md)
- [M13-T05 harness](modules/M13-testing-release/tasks/M13-T05-dashboard-verification-harness.md)
- [M13-V06 acceptance](modules/M13-testing-release/tasks/M13-V06-dashboard-data-and-ui-acceptance.md)

## 1. Purpose and boundary

This plan defines the executable test IDs, canonical inputs, exact expected results, environment split,
browser actions, visual artifacts, gates and failure ownership for the Dashboard extension. It is normative
for M07-E02/T03, M08-T03, M10-T05, M11-T05 and M13-T05/V06.

This document is planning only. Creating fixtures/tests, invoking Grok, starting services, running commands,
capturing screenshots, or replacing baselines requires the corresponding task to enter `in-progress`.

## 2. Test ID and ownership model

| Prefix | Level | Primary owner | Product proof |
|---|---|---|---|
| `DSH-SRC` | real-source discovery/smoke | M07-E02, M13-V06 | Accepted upstream field shape |
| `DSH-U07` | accounting unit/property | M07-T03 | Normalization, history, reset, projection |
| `DSH-U08` | observability unit/property | M08-T03 | Request/error/latency/session formulas |
| `DSH-DB` | storage/domain integration | M07/M08/M09 | Durable source-to-query equality |
| `DSH-API` | OpenAPI/generated-client/HTTP | M10-T05 | Typed snapshot and degraded behavior |
| `DSH-RT` | assembled production runtime | M13-T05/V06 | Source → store → API behavior |
| `DSH-BR` | browser operation/state | M11-T05 | User-visible workflow and recovery |
| `DSH-A11Y` | accessibility/input/responsive | M11/M13 | Usable semantic interaction |
| `DSH-SEC` | security/privacy/CSP | M10/M11/M13 | No prohibited material or unsafe behavior |
| `DSH-VIS` | screenshot/layout/human visual | M11/M13 | Accepted visual result, not just pixel equality |
| `DSH-PERF` | scale/performance/resilience | M08/M10/M11/M13 | Predeclared thresholds and bounded growth |

Every test result records: test ID, owning requirements/tasks, candidate commit, environment, fixture ID,
seed/time, command, expected, actual, result, evidence path, cleanup result and defect owner.

## 3. Fixed timeframe and numeric rules

### 3.1 Timeframes

All server aggregation uses UTC and half-open `[from,to)` ranges.

| Key | Window | Bucket | Count | Boundary at frozen `T0` |
|---|---:|---:|---:|---|
| `1d` | 24 hours | 1 hour | 24 | `2026-07-19T00:00:00Z` → `2026-07-20T00:00:00Z` |
| `7d` | 168 hours | 6 hours | 28 | `2026-07-13T00:00:00Z` → `2026-07-20T00:00:00Z` |
| `30d` | 30 days | 1 day | 30 | `2026-06-20T00:00:00Z` → `2026-07-20T00:00:00Z` |

`T0 = 2026-07-20T00:00:00.000Z`. A row exactly at `from` is included; a row exactly at `to` is excluded.
Empty buckets are returned with count 0; a rate/percentile with no eligible denominator is `null`.

### 3.2 Operational formulas

- `requests.total`: logical request rows whose observation time is in the window.
- `success`/`failed`: terminal normalized request state; nonterminal rows remain in total but not the
  error-rate denominator.
- `errorRate = failed / (success + failed)`; null when denominator is zero.
- Retries/migrations add attempts, not requests.
- Latency includes only terminal rows with finite nonnegative duration.
- Average is arithmetic mean. p50/p95 use nearest rank: sorted value at `ceil(p*N)`, one-based.
- Top error counts failed logical requests by normalized error class; ties sort lexically ascending.
- Active session TTL is 1,800 seconds. A session is active when it has active/draining binding or an
  admitted/running turn and its latest activity is in `[T0-1800s,T0)`.
- Previous comparison is the immediately preceding equal-length window. `canCompare` is false when retained
  source data does not reach the previous window start.

### 3.3 Quota and projection formulas

- Subscription credit, upstream rate limit and local token usage are never summed or converted between units.
- `usedPercent` is authoritative only when accepted directly or derived from accepted same-unit limit/used.
- `scheduledUsedPercent = elapsedSeconds / periodSeconds * 100` for an accepted linear schedule.
- Consecutive same-period samples yield nonnegative burn rates. Corrections are applied in observation order;
  reset-crossing pairs are excluded.
- The production algorithm declares method/parameters. Its oracle is independently implemented from this
  written formula and golden vectors, not imported from product code.
- Depletion requires at least two valid same-period samples, remaining/usedPercent and resetAt.
- `projectedExhaustionAt = observedAt + remainingPercent / burnRatePercentPerHour` for constant-rate golden
  vectors. If burn is zero, exhaustion is null.
- Pace requires accepted total capacity plus period/reset. When only percent is known, percent pace may be
  returned, but absolute credits, monetary cost and account equivalents remain null.
- Projection at or after reset is ineligible until a new-period observation is recorded.

## 4. Canonical fixture catalog

Fixture manifests are implemented later under `test/fixtures/dashboard/`; this section fixes their content
and expected semantics now.

### `DSH-F00-empty`

- Zero accounts, requests, attempts, sessions, usage and quota observations.
- Expected: known account/request/token totals are 0 when their source query is available; errorRate,
  latency, topError, comparison and projections are null; quota is unavailable with `no-observation`.
- The UI shows an empty-pool action and never displays fake 0% quota.

### `DSH-F01-ops-golden`

Frozen time is `T0`. Five current-window requests:

| Request | Time | State/error | Attempts | Duration ms | input/output/reasoning/cached/total |
|---|---|---|---:|---:|---|
| R1 | 2026-07-19 00:00 | success | 1 | 100 | 100/50/20/25/150 |
| R2 | 2026-07-19 06:00 | success | 2 | 200 | 200/100/40/50/300 |
| R3 | 2026-07-19 12:00 | failed/timeout | 1 | 300 | missing |
| R4 | 2026-07-19 18:00 | failed/authorization | 3 | missing | missing |
| R5 | 2026-07-19 23:30 | success | 1 | 500 | 300/150/60/75/450 |

Exact `1d` expectations:

- requests 5, attempts 8, success 3, failed 2, errorRate `0.4`, lastHour 1;
- topError `authorization` because it ties `timeout` 1:1 and wins lexical ordering;
- latency eligible 4, missing 1, average 275, p50 200, p95 500;
- tokens input 600, output 300, reasoning 120, cached 150, total 900;
- populated request buckets are indexes 0, 6, 12, 18 and 23 with count 1; all others count 0;
- bucket errorRate is 0 at indexes 0/6/23, 1 at 12/18, and null in empty buckets.

Previous `1d` window has four terminal requests at 00:00/06:00/12:00/18:00: three success, one
`upstream-server` failure; durations 80/120/160/240; each successful request has
100/50/20/25/150 tokens. Expected previous values: requests 4, success 3, failed 1, errorRate 0.25,
latency average 150/p50 120/p95 240, total tokens 450, `canCompare=true`.

Session rows:

- S1 active binding, latest activity `T0-5m`;
- S2 running turn, latest activity `T0-10m`;
- S3 released, latest activity `T0-1m`;
- S4 active binding, latest activity `T0-31m`.

Expected sessions: total 4, active 2, TTL 1800, S1/S2 active and S3/S4 excluded.

### `DSH-F02-range-history`

- Add one successful logical request at 12:00 UTC on each prior day from 2026-06-20 through 2026-07-18,
  excluding the separate four-row previous-day golden window when it would duplicate a timestamp.
- Each generated row has one attempt, duration 100 and tokens 10/5/2/2/15.
- The manifest stores independently generated exact 7d/30d totals and every expected bucket. Tests read the
  checked-in expected manifest; they do not calculate expected values with production functions.
- Boundary sentinels exist at each `from`, each `to`, `to-1ms`, leap/day boundary, and a non-UTC local DST
  timestamp normalized to UTC.

### `DSH-F03-quota-golden`

Three accounts use pseudonyms A/B/C.

- A: `subscription-credit`, period `2026-07-19T00:00Z` → `2026-07-26T00:00Z`, accepted total 100 units,
  usedPercent observations 10 at 18:00, 15 at 21:00 and 20 at T0. Constant burn is 1.6666667%/h;
  remaining 80%; scheduled used at T0 is 14.285714%; pace delta +5.714286%; constant-rate exhaustion is
  `2026-07-22T00:00Z`, before reset. Percent throttle-to-schedule is 35.714286%. Absolute recommendations
  are allowed because total is known.
- B: monthly period `2026-07-01T00:00Z` → `2026-08-01T00:00Z`, usedPercent 50 at T0, one sample only.
  Current quota is valid; projection is unavailable with `insufficient-history`.
- C: billing probe status 403 with no accepted quota fields. Quota is unavailable with provider/account-
  class reason; it is not exhausted and does not receive a 0% ring.
- Weekly and monthly rows are not combined. Aggregate returns groups per period kind/unit plus eligible and
  excluded counts.

### `DSH-F04-partial-stale-conflict`

- Operational snapshot is fresh and known.
- Account A quota weekly succeeds while monthly times out; response is partial, weekly remains visible.
- Account B quota observation is beyond its freshness boundary.
- One response carries invalid reversed period times; it is rejected and represented unavailable.
- One correction supersedes a prior usedPercent; aggregate includes only the active corrected leaf.
- M10 optional quota failure must not erase M08 operational metrics.

### `DSH-F05-schema-negatives`

Independently mutate one valid snapshot per case: missing required property, extra stable-object property,
wrong timeframe enum, wrong bucket count/order, negative count, NaN-equivalent string, known value with
unknown quality, null without unavailable reason, invalid timestamp, raw email/account ID and schema version
mismatch. Generated client/contract/UI gate must reject each mutation.

### `DSH-F06-scale`

- 100 accounts, 100,000 requests, 300,000 attempts, 10,000 sessions and 30 days of usage/quota history.
- Fixed seed `dashboard-scale-20260719-v1`; state/error/model/account distributions are recorded in the
  manifest and expected aggregates are generated independently before product execution.
- Browser scale also retains existing 1,000-account/10,000-request fixture coverage; neither fixture defines
  a production maximum.

## 5. Source and domain test cases

### Real-source discovery/smoke

- `DSH-SRC-001`: dry run proves zero upstream calls and zero credential output.
- `DSH-SRC-002`: authorized weekly/monthly/user GET request budget and sanitized field/type matrix.
- `DSH-SRC-003`: expired-token refresh permits at most one retry per GET.
- `DSH-SRC-004`: 200/empty/401/403/404/429/5xx/timeout/malformed classification.
- `DSH-SRC-005`: allowlisted response header/usage structure from existing traffic or one minimal response.
- `DSH-SRC-006`: post-implementation smoke matches the accepted field contract without persisting values.

SRC tests remain blocked until their task-specific user authorization. Simulated results cannot pass them.

### M07 unit/integration

- `DSH-U07-001`: accepted billing shapes normalize losslessly by provider/domain/window.
- `DSH-U07-002`: missing/invalid/negative/nonfinite values stay unavailable and never become zero.
- `DSH-U07-003`: weekly/monthly partial success, unsupported account and retry classifications.
- `DSH-U07-004`: duplicate/concurrent refresh deduplication and observation idempotency.
- `DSH-U07-005`: correction, stale transition, reset rollover and restart history.
- `DSH-U07-006`: F03 exact quota/pace/depletion golden vector.
- `DSH-U07-007`: 0/1 sample, zero burn, elapsed reset, missing total, mixed units and confidence downgrade.
- `DSH-DB-001`: M07 source rows equal current/history/aggregate query results after restart.
- `DSH-DB-002`: schema migration, backup/restore and pre-migration rollback if storage changes.

### M08 unit/integration

- `DSH-U08-001`: F01 exact request/attempt/state/error/token results.
- `DSH-U08-002`: F01 exact latency nearest-rank and missing-duration count.
- `DSH-U08-003`: F01 exact session TTL/state result.
- `DSH-U08-004`: F02 1d/7d/30d half-open buckets and previous windows.
- `DSH-U08-005`: nonterminal, cancellation, retry, migration, late terminal and retention boundary.
- `DSH-U08-006`: concurrent ingestion returns one snapshot without mixed totals.
- `DSH-DB-003`: independent SQL/manifest reconciliation for all M08 values after restart.

Implementation filenames are fixed as `test/m07-dashboard-quota.test.mjs`,
`test/m08-dashboard-analytics.test.mjs`, and focused persistence tests in the existing M09 suite. Test code
may be split only when the IDs and evidence mapping remain intact.

## 6. API and assembled-runtime test cases

### Contract/generated client

- `DSH-API-001`: default timeframe is 1d; explicit 1d/7d/30d accepted; invalid value is typed 4xx.
- `DSH-API-002`: F00 known-zero/null/unavailable semantics.
- `DSH-API-003`: F01 exact full snapshot and generated-client decoding.
- `DSH-API-004`: F03 quota groups/projection prerequisites without mixed units.
- `DSH-API-005`: F04 partial/stale behavior preserves operational sections.
- `DSH-API-006`: all F05 schema mutations fail contract/client validation.
- `DSH-API-007`: concurrent write has one declared snapshot/bounded observation boundary.
- `DSH-API-008`: endpoint registry and M11 consumer coverage; no undocumented endpoint.
- `DSH-API-009`: response/error/log scan contains no prohibited data.

### Production runtime

- `DSH-RT-001`: production server from empty isolated store returns F00 semantics.
- `DSH-RT-002`: deterministic upstream traffic produces F01 source → store → API equality.
- `DSH-RT-003`: service restart preserves F01/F03 history and snapshot quality.
- `DSH-RT-004`: optional quota dependency timeout yields F04 partial response, not total Dashboard failure.
- `DSH-RT-005`: disconnect/reconnect and concurrent ingestion recover to the newest coherent snapshot.
- `DSH-RT-006`: generated-client output equals browser network payload and source manifest.

Expected test locations: `test/m10-dashboard-snapshot.test.mjs` and
`test/journeys/j11-dashboard-observability.spec.ts`. The journey uses `scripts/production-server.mjs`,
the existing deterministic IdP/upstream pattern and isolated per-browser stores.

## 7. Browser operation and state plan

Stable selectors use `data-surface`, `data-action`, `data-metric`, `data-state`, `data-quality` and
`data-window`; tests do not select by Tailwind/class names. User-facing copy may be asserted as output.

### Core operation journey

- `DSH-BR-001`: open `/`; wait for snapshot; assert four operational KPIs, observed time and no page/console
  error.
- `DSH-BR-002`: select 1d → 7d → 30d; assert URL/control state, one request per selection, timeframe,
  bucket count, chart/table and comparison change atomically.
- `DSH-BR-003`: refresh while old data is visible; assert stale marker during load and one atomic new
  snapshot commit, without mixed cards.
- `DSH-BR-004`: inspect chart text/table alternatives and exact F01 token/error/latency values.
- `DSH-BR-005`: switch account card/list view, open account detail, return and retain timeframe/view state.
- `DSH-BR-006`: open recent-request detail; verify attempts/timeline; close by Escape and focus restoration.
- `DSH-BR-007`: simulate live disconnect/gap; show state; reconnect and reconcile snapshot.

### State matrix

- `DSH-BR-010`: loading skeleton contains no fake numeric value.
- `DSH-BR-011`: F00 empty state and add-account action.
- `DSH-BR-012`: known zero renders 0, not Unknown.
- `DSH-BR-013`: quota unavailable renders evidence reason and no quota ring.
- `DSH-BR-014`: F04 partial renders operational data, partial badge and available weekly window.
- `DSH-BR-015`: stale source displays last observation and stale state.
- `DSH-BR-016`: typed API error offers retry; successful retry removes error and restores focus/state.
- `DSH-BR-017`: schema/version mismatch enters compatibility gate and renders no unvalidated values.
- `DSH-BR-018`: projection eligible/ineligible; recommendations appear only for eligible prerequisites.
- `DSH-BR-019`: 0/1/2/10/100 accounts and large history do not change product semantics.

Fixture-level cases extend `test/browser/v3-dashboard.spec.ts` and may add
`test/browser/v3-dashboard-states.spec.ts`. Assembled behavior belongs in J11; fixture results alone cannot
pass DSH-RT or final acceptance.

## 8. Accessibility, responsive, security and visual plan

### Accessibility/input/responsive

- `DSH-A11Y-001`: axe serious/critical zero for ready, empty, quota-unavailable, partial and error in both
  themes.
- `DSH-A11Y-002`: keyboard-only path through timeframe, refresh, chart alternative, account controls and
  request dialog; visible focus and correct dialog containment/restoration.
- `DSH-A11Y-003`: charts have programmatic names and exact text/table alternatives; status is not color-only.
- `DSH-A11Y-004`: reduced motion disables nonessential transitions without hiding state changes.
- `DSH-A11Y-005`: 390x844 and 200% zoom have no page horizontal overflow, clipped meaning or unreachable
  action. Dense charts may scroll inside a named region, but the page itself may not overflow.
- `DSH-A11Y-006`: Chromium and WebKit complete BR-001/002/003/005/006/007 and all critical states.

### Security/privacy

- `DSH-SEC-001`: credential/OAuth/content/email/path canaries absent from API, event, log and error output.
- `DSH-SEC-002`: canaries absent from URL/history, DOM, browser storage, console, network metadata,
  screenshots and reports.
- `DSH-SEC-003`: privacy blur covers new account identifiers and remains effective after refresh/theme/
  timeframe changes.
- `DSH-SEC-004`: CSP violations and unexpected page/console errors are zero across interactions/tooltips.
- `DSH-SEC-005`: Dashboard remains GET/read-only; no hidden billing request is initiated by browser render.

### Visual matrix and artifact names

Capture only Chromium for pixel baselines; run layout/semantic assertions in Chromium and WebKit.

Scenes: `ready`, `quota-unavailable`, `partial-stale`. Themes: `light`, `dark`. Viewports:
`1280x900`, `390x844`. This yields 12 candidates named:

```text
dashboard-<scene>-<theme>-1280.png
dashboard-<scene>-<theme>-390.png
```

Candidates are written first to `docs/wiki/modules/M13-testing-release/evidence/M13-V06/visual-candidates/`.
Accepted V3 baselines under `docs/wiki/testing/evidence/v3/baselines/` are not overwritten during capture.

- `DSH-VIS-001`: deterministic font/time/animation/network readiness and screenshot dimensions.
- `DSH-VIS-002`: old/candidate hash, changed pixels/ratio and threshold result for every image.
- `DSH-VIS-003`: structural assertions for no overlap, clipping, offscreen controls or chart legend collision.
- `DSH-VIS-004`: human review records approve/reject for hierarchy, density, contrast, legibility, theme
  consistency, narrow reflow and truthful emphasis per scene.
- `DSH-VIS-005`: only after VIS-004 approval may candidate files replace/add accepted baselines; rejected
  images remain evidence and cannot be marked accepted by updating expected screenshots.

Pixel result, accessibility result and human result remain separate fields. All three must pass.

## 9. Performance and resilience plan

- `DSH-PERF-001`: F06 M08 domain query, 20 warm samples after 5 warmups; p95 <=250 ms, raw samples retained.
- `DSH-PERF-002`: F06 Dashboard HTTP, same sampling; p95 <=400 ms, response bytes recorded.
- `DSH-PERF-003`: local deterministic product initial usable Dashboard <=2 s from navigation start.
- `DSH-PERF-004`: timeframe/refresh visible commit <=1 s after response completion.
- `DSH-PERF-005`: 100 sequential refreshes; record process RSS/heap, browser heap/DOM nodes and open handles
  before/after. No monotonic unbounded growth; final deltas and trend are reviewed rather than hidden by GC.
- `DSH-PERF-006`: one delayed/failed dependency and live gap recover within the product's declared state
  transition without duplicate polling or request storm.

Run on the recorded local machine with Node/browser versions and no unrelated load. A threshold change
requires planning review; an execution failure cannot rewrite this section.

## 10. Gate sequence and command ownership

The gate namespace in this plan is `DSH-G0`–`DSH-G7`. Headings retain the compact `G*` labels below, but
they must never be interpreted as the `FP-G*` gates in `FULL_PRODUCT_TEST_PLAN.md`.

### G0 — Planning readiness

- This plan, all seven tasks and requirement links exist; fixtures/expected values are unambiguous.
- No implementation or external call is part of G0.

### G1 — Harness trust

- M13-T05 implements fixtures/oracles and proves every intentional negative is detected.
- Product results are ignored until negative controls pass.

### G2 — Domain implementation evidence

- M07/M08 focused unit/property/storage cases and full Node regression pass.
- Required commands: `npm run check`, `npm run test:m07`, `npm run test:m08`, relevant M09 tests,
  `npm test`, `npm run evidence:check`.

### G3 — Contract and assembled runtime

- Contract generation/validation, M10 suite, production-server J11 and source/API reconciliation pass.
- Commands include `npm run management:generate`, `npm run management:contract`, `npm run test:m10`,
  `npm run phase3:harness`, `npm run web:test:e2e`.

### G4 — Browser, state, accessibility and security

- `web:typecheck`, `web:build`, `web:csp-check`, focused fixture, product and e2e browser suites pass in the
  assigned engines. Fixture-only success cannot pass G4.

### G5 — Visual and human review

- Twelve candidates/diffs exist; automated layout/pixel controls pass; human visual and keyboard/screen-
  reader reports explicitly approve. This is a hard human gate.

### G6 — Real-source shape confirmation

- Only after explicit authorization, DSH-SRC-006 confirms the implementation against one accepted account
  class without storing values/identity. Unavailable upstream is inconclusive, not pass.

### G7 — M13-V06 acceptance

- Full command set, coverage, thresholds, evidence and cleanup pass against one immutable candidate.
- Any missing gate, fabricated field, privacy finding, unreconciled value or unapproved visual is rejection.

## 11. Evidence and result schema

M13-T05 evidence proves the harness. M13-V06 evidence proves the product. Each test ID appears exactly once
in `requirement-coverage.json` with result `pass|fail|blocked|inconclusive|not-run`.

Required M13-V06 artifacts are those declared by its task plus:

- `fixture-manifest-hashes.json`;
- `test-id-results.json`;
- `bucket-golden-results.json`;
- `quota-projection-golden-results.json`;
- `browser-operation-log.json`;
- `visual-candidates/` and human `visual-review.md`.

`pass` requires expected equals actual and required evidence exists. `blocked` names an unmet dependency;
`inconclusive` is reserved for external evidence that ran but could not answer the question. Not running a
required case is `not-run`, never pass.

## 12. Defect routing

| Failure class | Return to |
|---|---|
| Source shape/authorization/field meaning | M07-E02 |
| Billing normalization/history/reset/projection | M07-T03 |
| Request/error/latency/session/buckets | M08-T03 |
| Schema/generated client/snapshot/degraded composition | M10-T05 |
| Rendering/interaction/state/accessibility/responsive | M11-T05 |
| Fixture/oracle/negative detection/evidence cleanup | M13-T05 |
| Cross-layer reconciliation/visual human decision | M13-V06 records rejection and routes to owning task |

A defect fix adds or preserves a reproducing test ID before changing product code. A design contradiction
returns the affected task/plan to review; tests are not weakened to fit current behavior.

## 13. Cleanup contract

Every executable group owns cleanup in `finally`: child processes, ports, isolated data/key directories,
browser profiles, downloads, raw captures and temporary screenshots. Final verification checks process,
socket and filesystem inventories and writes `cleanup-report.json`. It never resets the user worktree,
deletes accepted evidence, or touches retained real-account state outside the authorized probe.
