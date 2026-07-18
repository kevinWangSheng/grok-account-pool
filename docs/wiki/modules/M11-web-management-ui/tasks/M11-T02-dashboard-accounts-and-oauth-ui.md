# M11-T02 — Dashboard, pool, accounts, OAuth, and capacity UI

Status: executed; automated verification passed; human M11 gate pending
Module: M11
Requirements: M11-R03, M11-R04, M11-R05, M11-R06, M11-R09, M11-R13, M11-R14
Depends on: M11-T01; M10-T02 executable; accepted dashboard/account/OAuth/capacity schemas and fixtures
Verified by: M11-V01, M13-V05

## What to build

Implement the complete dashboard, pool, account list/detail, OAuth/reauthorization, account controls,
quota/reset, usage, health/eligibility/capacity, binding, and selection-reason experience.

## Scope

Included: all summaries/details, arbitrary-count pagination/filter/sort, controls and confirmations, OAuth
window/callback/cancel/recovery, source-quality/freshness labels, account charts/tables, live updates, and
every declared state. Excluded: request/session detail and settings/backup.

## Expected behavior

- Dashboard totals reconcile to source views and show observation time/freshness/quality.
- Account flows support 0/1/2/10/100/large fixtures without fixed slots or unbounded DOM/data fetches.
- Controls show exact effect/current state, handle stale/conflict/idempotent outcomes, and render committed
  state plus audit identity.
- OAuth success/deny/expiry/replay/cancel/duplicate/reauthorize/failure never exposes protected material.
- Unknown quota and ambiguous rate limits remain unknown/conditional rather than exhausted.

## How to verify

Run component and browser E2E cases through M10-T02 over deterministic and required real OAuth fixtures;
exercise every count/state/mutation/quality/live condition with keyboard, responsive, accessibility, visual,
performance, and canary checks.

## Verification cases

Dashboard empty/normal/partial/stale/degraded; account counts/states; search/filter/page/sort; detail/binding/
usage; enable/disable/drain/remove/priority/weight/reauthorize; OAuth complete negative matrix; concurrent
edit/conflict; live updates/gap; unknown quality; keyboard/focus; narrow/zoom; chart alternative; canaries.

## Required evidence

Page/workflow/state coverage, API reconciliation, account-count/mutation/OAuth matrices, accessibility and
responsive results, visual baselines, threshold measurements, privacy scan, browser commands, cleanup, and
`evidence/M11-T02/index.md`.

## Cleanup and rollback

Remove synthetic accounts, disposable OAuth state, browser profiles, sessions, screenshots/downloads, and
servers; restore declared real-account state.

## Result update

Update M11/M10 dashboard/account contracts, browser matrix, Phase 3 coverage/readiness, and accepted UX
decisions.

## Completion condition

M11-V01 accepts every dashboard/account/OAuth/control/capacity workflow and state across required counts,
browsers, inputs, and source-quality conditions with no privacy or accessibility blocker.

## Execution record — 2026-07-17

Implemented the dashboard/account product workspace over generated-client operation IDs with bounded lists,
server-filter URL state, source quality/freshness, selection reasons, OAuth start/reauthorize, revision-aware
controls, exact remove confirmation, rollback-safe errors, live reconciliation, and arbitrary-count fixture
states. Automated Chromium and WebKit evidence is in `evidence/M11-T02/`. The assembled M10 product suite
also executes OAuth completion/status/cancel/reauthorization/refresh plus legal disable-and-confirmed-remove.
Only M11-V01's explicit human visual/screen-reader acceptance remains.
