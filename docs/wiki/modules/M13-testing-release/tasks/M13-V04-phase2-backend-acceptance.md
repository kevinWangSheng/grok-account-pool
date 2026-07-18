# M13-V04 — Phase 2 backend acceptance

Status: accepted
Module: M13
Requirements: M13-R01–R06, M13-R08; all included M01–M09 requirements
Depends on: M13-T03 and all Phase 2 implementation/module-verification tasks executed or verified as required

## What to verify

Independently execute the complete `PHASE2_TEST_PLAN.md` against the assembled M01–M09 backend, verify
cross-module invariants and evidence coverage, and decide whether Phase 2 meets its exit criteria.

## Verification procedure

Run the accepted M13-T03 harness from clean state, independently execute every module verifier and assembled
suite, audit requirement/evidence coverage, challenge failures and alternative explanations, repeat flaky
or threshold-sensitive cases, and verify cleanup.

## Verification cases

- Complete supported CLI flows through real HTTP, mock upstream, durable state, and required real fixtures.
- Account-count, scheduling, affinity, concurrency, quota, failure, migration, observability, security,
  backup/restore, schema, crash/restart, performance, resource-growth, and bounded soak suites.
- Requirement-to-task-to-evidence coverage, accepted Phase 1 conclusion traceability, real/mock labels,
  secret/content scans, cleanup, and alternative explanations.

## Required evidence

Module verifier reports, assembled commands/output, coverage matrix, threshold results, wire/state/event
comparisons, security scans, defects/inconclusive cells, cleanup report, and `evidence/M13-V04/index.md`.

## Cleanup and rollback

Remove isolated services/state/keys and restore declared real-account fixtures. A failed acceptance run does
not mutate accepted planning into a narrower success claim.

## Result update

Update every affected module plan, `DISCOVERY.md`, `MODULES.md`, and `PROGRESS.md`. Complete only when every
Phase 2 exit criterion passes, or record rejection/blockers without marking the phase accepted.

## Completion condition

Every Phase 2 exit criterion passes with complete accepted evidence, or the task records rejection/blockers
without marking the phase accepted.
