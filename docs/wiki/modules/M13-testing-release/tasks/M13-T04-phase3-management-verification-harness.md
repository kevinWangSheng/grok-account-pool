# M13-T04 — Phase 3 management verification harness

Status: executed; assembled M13-V05 automation passed; human M11 gate pending
Module: M13
Requirements: M13-R01, M13-R02, M13-R03, M13-R04, M13-R05, M13-R07, M13-R08
Depends on: M13-T01 accepted; reviewed PHASE3_TEST_PLAN; reviewed M10 API/event contract baseline; executed M11-E01 architecture fixture
Verified by: M13-V05

## What to build

Extend the evidence harness with generated/negative API clients, schema-drift checks, management protection
fixtures, deterministic domain datasets, concurrent mutation/retention drivers, event cursor/backpressure
controls, browser servers/profiles, supported-browser drivers, accessibility/keyboard/visual checks,
viewport/network/fault controls, download scanners, and assembled M10/M11 coverage/evidence reporting.

## Scope

Included: reusable Phase 3 API/browser/security/accessibility/visual/performance fixtures, faults, evidence,
coverage, cleanup, and independently authored negative cases. Excluded: implementing M10/M11 behavior,
choosing M11 architecture, or claiming mock success as assembled-backend proof.

## Expected behavior

- Fixtures represent every account/data/state/failure/browser/input/viewport/security-canary category.
- Schema, route, origin/protection, cursor, concurrency, retention, live gap/overflow, backup/restore,
  dependency, browser, accessibility, visual, performance, and cleanup faults are deterministic.
- Coverage fails when an endpoint, event, page, workflow, state, requirement, browser, or backend owner lacks
  verification.
- Screenshots/downloads/evidence use synthetic redacted data and canary failures never echo secret values.

## How to verify

Self-test every fixture/control with positive and intentional negative products, replay seeds in clean
profiles/stores, generate and mutate API clients/schemas, force browser/network/event/dependency faults,
introduce accessibility/visual/privacy defects, and verify detection plus cleanup.

## Verification cases

API/schema/version drift; protection/origin/replay; count/large datasets; cursor/concurrency/retention;
mutation/backup faults; live duplicate/resume/gap/overflow; route/deep link; loading/error/conflict states;
keyboard/focus/zoom/reduced motion; visual baseline change; browser/version mismatch; asset/API/live
threshold failures; canaries in every channel; forced cleanup.

## Required evidence

Harness contracts/tests, API/browser fixture and fault catalogs, coverage report, determinism report,
intentional-negative detection, accessibility/visual/security/privacy reports, threshold controls, cleanup
report, sample sanitized bundle, and `evidence/M13-T04/index.md`.

## Cleanup and rollback

Use temporary ports/stores/keys/accounts/browser profiles/downloads/backups/screenshots only; force cleanup
on failed runs and report remaining processes, sockets, profiles, or files.

## Result update

Link accepted harness capabilities from M10-V01, M11-V01/V02, and M13-V05. Update Phase 3 coverage and
readiness only after harness verification cases pass.

## Completion condition

M13-V05 can independently execute the complete PHASE3_TEST_PLAN reproducibly, accessibly, and secret-safely
against the assembled management plane.
