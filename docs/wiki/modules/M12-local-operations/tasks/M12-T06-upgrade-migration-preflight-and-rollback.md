# M12-T06 — Upgrade, schema migration, compatibility preflight, and rollback

Status: draft
Module: M12
Requirements: M12-R01, M12-R06, M12-R10, M12-R14, M12-R15
Depends on: M12-T01/T02/T05 executed; accepted M01-T01/M01-V01 lifecycle, drain, version/schema preflight; accepted M09-T03/M09-V01/V02 migration, backup, restore, corruption, and interruption interfaces; named version fixtures
Verified by: M12-V03

## What to build

Implement the operational upgrade state machine: candidate/current integrity and compatibility preflight,
space/permission and active-work checks, safety backup, staged package switch, config/schema migration,
restart/health/doctor validation, commit, interrupted-upgrade recovery, compatible package rollback, and
restore-assisted rollback when downgrade cannot read migrated data.

## Scope

Included: manifest/version comparison, prerequisite and compatibility decisions, dry-run, drain, staging,
atomic switch, M09 migrations, journals, recovery, old/new artifact retention, smoke validation, rollback,
machine output, and audit. Excluded: inventing downgrade support absent from M09 and final complete-payload/
release acceptance (V03/M13).

## Expected behavior

- Missing/corrupt/unsupported/mismatched targets, insufficient space/permission, active unsafe work,
  unavailable backup, or incompatible schema/config/runtime/client fail before destructive change.
- Each state is durable and idempotently recoverable; restarting the command never applies a migration or
  switch twice and never confuses staged, active, committed, rolling-back, restored, failed, or manual state.
- Commit requires target version, schema/config versions, M01 readiness, doctor, and declared smoke journeys.
- Rollback selects package-only or restore-assisted recovery from explicit compatibility evidence; an
  unsupported downgrade is rejected with the retained recovery path, not attempted optimistically.
- Old/new payloads, safety backup, journal, and cleanup retention remain sufficient until acceptance.

## How to verify

Build deterministic predecessor/current/target fixtures and inject process death or filesystem faults before
and after every preflight, backup, stage, drain, switch, migration, restart, validate, commit, rollback, and
cleanup boundary. Compare version/config/schema/data/key/audit invariants and rerun/resume behavior.

## Verification cases

Dry-run; same version; every supported predecessor; too-old/new; corrupt/mismatched payload; runtime/OS/
client/browser incompatibility; low space; wrong permission; active request; backup failure; config/schema
migration success/failure/interruption; restart/doctor/smoke failure; command rerun; package-only rollback;
restore-assisted rollback; incompatible downgrade; rollback failure/manual recovery; audit/privacy/cleanup.

## Required evidence

Version/candidate manifests, compatibility decisions, state-transition and injected-crash matrix, exact
commands/environment, before/after invariant reports, migration/journal output, health/doctor/smoke results,
rollback selection and recovery reports, retained-artifact inventory, redaction scan, and
`evidence/M12-T06/index.md`.

## Cleanup and rollback

Return isolated fixtures to their declared baseline version/state, retain only sanitized reports and the
artifacts required by the test case, remove test payloads/backups/journals after comparison, and prove no
user install or unrelated service changed.

## Result update

Update M12 supported upgrade/rollback paths, version fixtures and compatibility matrix, T07/V03/M13-T02
inputs, Phase 4 readiness, defects, and requirement coverage.

## Completion condition

M12-V03 independently accepts every claimed upgrade/migration/interruption/rollback path against the exact
candidate artifacts, with no unverified downgrade claim, lost invariant, duplicate transition, or stale evidence.

