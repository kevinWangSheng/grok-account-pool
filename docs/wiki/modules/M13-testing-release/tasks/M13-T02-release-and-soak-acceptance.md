# M13-T02 — Release, soak, upgrade, and rollback acceptance

Status: draft
Module: M13
Phase: Phase 4
Requirements: M13-R07, M13-R08, M13-R09
Depends on: M12-V01/V02/V03 accepted; M13-V05 accepted; immutable assembled M01–M12 release candidate; accepted compatibility and operational contracts; predeclared PHASE4_TEST_PLAN thresholds
Verified by: M13-V03

## What to build

Define and automate the Phase 4 final release gate covering complete requirement evidence, candidate
identity, supported environments, security/privacy, long-running resource behavior, upgrade, schema
migration, rollback, backup, restore, crash/recovery, and complete client/UI/API/CLI flows.

## Scope

Included: acceptance orchestration, thresholds, reports, and release/rollback rehearsal. Excluded: fixing
failures in owning product modules.

## Expected behavior

- The release gate fails on missing requirement evidence or a severity-blocking defect.
- Every artifact and result binds to one immutable candidate manifest; changed release-bearing input creates
  a new candidate and invalidates stale evidence.
- Soak duration, concurrency, account/session load, latency, memory/file growth, error, and recovery
  thresholds are recorded before the run and satisfy PHASE4_TEST_PLAN's 24-hour/resource gates.
- Upgrade, schema migration, rollback, backup, and restore compare data invariants before and after.
- Results name exact versions and distinguish automated checks from human UI/security review.

## How to verify

Run a rehearsal against a non-release fixture with seeded missing evidence and injected operational
failures, then run the accepted packet against the candidate.

## Verification cases

- Missing evidence and failed thresholds block acceptance.
- Resource growth and degraded upstream behavior are observable.
- Upgrade/rollback preserves or truthfully rejects incompatible state.
- Backup/restore recovers accounts, sessions, settings, usage, and audit history according to policy.
- Complete client, management API, UI, install, operator CLI, service-manager, diagnostics, crash/recovery,
  and arbitrary-account journeys pass on supported environments.

## Required evidence

Immutable release manifest and digests, coverage report, soak/resource-growth report, security/privacy
report, compatibility matrix, install/service/crash report, upgrade/rollback and backup/restore reports,
complete client/API/UI/CLI evidence, and `evidence/M13-T02/index.md`.

## Cleanup and rollback

Restore the rehearsal environment snapshot and remove test credentials and generated load data.

## Result update

Record release acceptance or blocking defects without changing failed thresholds after the run.

## Completion condition

The immutable complete release packet passes every predeclared Phase 4 gate and reproducible rollback
evidence is available; otherwise exact blockers are recorded without release acceptance.
