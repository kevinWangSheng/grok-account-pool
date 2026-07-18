# M13-V05 — Phase 3 management-plane acceptance

Status: in-progress; automated acceptance passed; human M11 gate pending
Module: M13
Requirements: M13-R01–R05, M13-R07, M13-R08; all included Phase 3 M10/M11 requirements
Depends on: M13-T04; M10-V01 and M11-V01 accepted; assembled accepted Phase 2 backend; all Phase 3 implementation tasks executed/verified

## What to verify

Independently execute PHASE3_TEST_PLAN against the assembled M01–M11 system and decide whether the complete
management API and browser UI meet every Phase 3 exit criterion.

## Verification procedure

Run the accepted M13-T04 harness from clean state, regenerate/validate the API client/schema, execute all
M10/M11 verifiers and assembled browser workflows, audit endpoint/page/backend/evidence coverage, inject
security/concurrency/live/backup/browser/accessibility/performance failures, challenge alternative
explanations, repeat threshold-sensitive cases, and verify cleanup.

## Verification cases

- Every M10 endpoint/event and M11 destination/workflow/state over executable M01–M09 services.
- Account/data counts, concurrent mutations, stable cursors, retention/export, OAuth/controls, requests,
  sessions, migrations, usage, settings, backup/restore, compatibility, diagnostics, health, audit, and live
  delivery.
- Supported browser/viewport/input, keyboard/focus, accessibility, visual, asset/API/live performance,
  security/privacy canaries, evidence coverage, real/mock labels, and cleanup.
- Backend/API/UI reconciliation under degraded dependencies, schema/version mismatch, rejected optimistic
  updates, event gaps, interruption, restart, and recovery.

## Required evidence

M10/M11 verifier reports, assembled commands/output, requirement/endpoint/page/backend coverage,
schema/client results, workflow/state/browser matrices, accessibility/visual/security/privacy reports,
threshold measurements, backend reconciliation, defects/inconclusive cells, cleanup, and
`evidence/M13-V05/index.md`.

## Cleanup and rollback

Remove all isolated services, stores, keys, accounts, sessions, histories, settings, backups, downloads,
browser profiles, screenshots, ports, and processes; restore declared real fixtures. Failed acceptance does
not narrow requirements or relabel unsupported behavior as success.

## Result update

Update M10/M11/M13 plans, API/browser compatibility matrices, MODULES.md, PHASE3_READINESS.md, and
PROGRESS.md. Mark Phase 3 accepted only when every exit criterion passes; otherwise record exact blockers.

## Completion condition

Every Phase 3 exit criterion passes with complete accepted evidence and no unresolved phase-blocking defect,
or the task records rejection/blockers without marking the phase accepted.
