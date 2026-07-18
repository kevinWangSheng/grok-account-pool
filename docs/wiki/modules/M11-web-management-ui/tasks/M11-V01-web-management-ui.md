# M11-V01 — Web management UI verification

Status: executed; automated verification passed; human visual/screen-reader acceptance pending
Module: M11
Requirements: M11-R01–R14
Depends on: M11-T01/T02/T03/T04 executed; M11-E01/V02 accepted; M10-V01 accepted or executable accepted API candidate; M13-T04 harness available

## What to verify

Independently verify the complete web management UI over M10 only across every workflow, state, account/data
fixture, browser/input/viewport, accessibility rule, live-event boundary, performance threshold, security
canary, and recovery path.

## Verification procedure

Build/serve from clean state, use separately authored browser fixtures and an executable M10/backend stack,
execute every navigation/workflow and negative state, mutate schemas/events/dependencies/concurrency,
reconcile UI with API/source truth, run automated and human accessibility/keyboard review, compare visual
baselines, measure thresholds, and scan every browser/evidence channel.

## Verification cases

All destinations/deep links; loading/empty/partial/stale/unknown/error/disconnected/conflict; dashboard;
0/1/2/10/100/large accounts; OAuth/controls; request/session/migration/usage; settings/backup/restore;
compatibility/diagnostics/health/audit; live resume/gap/backpressure; keyboard/focus/reduced motion/zoom/
responsive; supported browsers; visual regression; performance; canaries; cleanup.

## Required evidence

Requirement/page/workflow/state coverage, production build, browser matrix, screenshots with synthetic data,
accessibility/manual keyboard report, visual diffs, API/source reconciliation, live/threshold results,
security/privacy scan, defects, commands/environment, cleanup, and `evidence/M11-V01/index.md`.

## Cleanup and rollback

Remove all browser profiles, screenshots/downloads, test accounts/sessions/histories/settings/backups,
servers, ports, stores, keys, and generated transient assets; restore declared real fixtures.

## Result update

Update M11 plan, browser/UI compatibility matrix, M10 consumer coverage, MODULES.md,
PHASE3_READINESS.md, and PROGRESS.md only for accepted results.

## Completion condition

Every M11 requirement and Phase 3 UI exit row passes with no direct backend access, inaccessible critical
workflow, privacy finding, unreconciled state, missing recovery path, or unresolved phase-blocking defect.
