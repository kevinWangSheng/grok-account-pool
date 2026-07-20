# M13-V06 — Dashboard data and UI acceptance

Status: draft
Module: M13
Requirements: M13-R01–R08; M07-R01–R08; M08-R01–R05, R08; M10-R01, R02, R04, R05, R09, R12, R13; M11-R01–R04, R07, R09, R13, R14
Depends on: M13-T05 verified; M07-E02 accepted; M07-T03, M08-T03, M10-T05 and M11-T05 executed; one immutable candidate commit recorded
Test plan: [Dashboard test plan](../../../DASHBOARD_TEST_PLAN.md)

## What to verify

Independently decide whether the assembled Dashboard candidate truthfully exposes accepted Grok operational,
usage and quota capabilities from source through storage/domain/API/browser, including runtime operations,
accessibility, security, visual quality and recovery.

## Acceptance procedure

1. Record candidate commit, dependency lock hash, Node/browser/Grok CLI versions and clean isolated paths.
2. Run M13-T05 from clean state and verify intentional-negative controls before product checks.
3. Run focused unit/integration suites and full regression.
4. Start the production management/model servers with deterministic IdP/upstream and isolated SQLite; use the
   generated M10 client over loopback HTTP.
5. Ingest deterministic source activity/quota histories and reconcile source rows → M07/M08 query → M10
   response → rendered DOM/text/chart summary.
6. Execute the browser-operation and state matrices in Chromium and WebKit.
7. Capture candidate visuals in Chromium; generate pixel/layout diffs; perform human visual review for
   hierarchy, density, clipping, contrast, chart readability and consistency with the accepted V3 direction.
8. Perform human keyboard/screen-reader spot checks on timeframe, charts, quota panels, account navigation
   and request dialog.
9. Run the explicitly authorized post-implementation read-only real-account smoke using only M07-E02-
   accepted fields; compare shape/quality without storing values or identity.
10. Audit evidence, cleanup and requirement coverage; accept or record exact blockers.

## Automated command set

```text
npm ci
npm run management:generate
npm run management:contract
npm run check
npm test
npm run phase3:harness
npm run web:typecheck
npm run web:build
npm run web:csp-check
npm run web:test
npm run web:test:product
npm run web:test:e2e
npm run web:test:scale
npm run evidence:check
```

If `npm ci` would overwrite unrelated local dependency work, verification runs from an isolated worktree or
records the blocker; it must not alter the user's dirty tree.

## Acceptance matrix

### Data and contract

- Exact request/error/latency/session/token aggregates for every timeframe and boundary.
- Attempt/request distinction, correction, retry, migration, reset, restart and concurrent snapshot.
- Known zero versus unknown; quality/freshness/unavailable reasons; partial dependency behavior.
- Supported/conditional quota fields only; separate subscription/rate-limit/local-token domains.
- Projection prerequisites/confidence; no speculative pace/cost/account-equivalent output.
- Generated OpenAPI client and negative schema/version/privacy cases.

### Runtime and browser operations

- Production-server startup, health/readiness, refresh and restart persistence.
- Timeframe changes, atomic refresh, account deep link/back, request dialog mouse/keyboard, reconnect recovery.
- Loading/empty/ready/zero/partial/stale/unknown/error/disconnected states.
- 0/1/2/10/100 accounts, large history and declared API/UI thresholds.
- Chromium and WebKit, desktop/narrow, 200% zoom, reduced motion, keyboard/focus/Escape.

### Accessibility, security and visual

- Axe serious/critical zero on all new Dashboard states in light/dark.
- Exact chart data available through accessible text/table and not color-only.
- CSP violations, unexpected console errors and failed uncaught requests are zero.
- Credential/personal-data canaries absent from API, logs, events, DOM, screenshots and reports.
- Candidate visuals: ready, quota-unavailable and partial × light/dark × 1280x900/390x844.
- Automated diff is within recorded thresholds and human review explicitly approves or rejects each changed
  baseline. Pixel pass cannot substitute for human/accessibility review.

## Performance thresholds

- M08 warm p95 domain query <=250 ms on the recorded local environment and target dataset.
- Dashboard HTTP warm p95 <=400 ms for 100 accounts/100k requests with response size reported.
- Initial same-origin Dashboard usable state <=2 s under the deterministic local product fixture.
- Timeframe switch/refresh visible commit <=1 s after response arrival.
- No unbounded process/browser/query memory growth across 100 refreshes; measurement method and deltas recorded.

Threshold misses fail verification unless the owning requirement is explicitly revised before rerun.

## Required evidence

`evidence/M13-V06/` must contain:

- `index.md`, `environment.json`, `commands.txt`, `candidate.json`;
- `requirement-coverage.json`, `source-api-dom-reconciliation.json`, `state-browser-matrix.json`;
- `performance-report.json`, `accessibility-report.json`, `security-privacy-report.json`;
- `visual-diff-report.json`, candidate screenshots, human visual and keyboard/screen-reader review;
- real-source sanitized shape comparison, defects/inconclusive cells and `cleanup-report.json`.

## Rejection rules

Reject rather than narrow the claim when any accepted field is fabricated, source totals do not reconcile,
zero/unknown is conflated, the UI reads outside M10, a critical workflow is inaccessible, secret material is
exposed, a visual change lacks human review, cleanup is incomplete, or a required matrix cell is missing.

## Cleanup and rollback

Remove isolated services, ports, stores, keys, browser profiles, downloads and raw captures; restore the
authorized real account to its prior local scheduling state. Do not rewrite history, reset the user worktree,
or replace accepted visual baselines after rejection.

## Result update

On pass, mark owning tasks verified, record human acceptance separately, update M07/M08/M10/M11/M13 plans,
MODULES, PROGRESS, API/browser compatibility and accepted baseline inventory. On failure, return affected
tasks to `in-progress` or `blocked` with exact defects and preserve the failed evidence.

## Completion condition

Every matrix cell and threshold passes against the immutable assembled candidate, the real-source shape
remains within M07-E02's accepted contract, human visual/accessibility review is recorded, and cleanup is
verified; otherwise the task records rejection and blockers without claiming completion.
