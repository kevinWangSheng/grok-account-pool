# M12-T05 — Backup and restore CLI

Status: draft
Module: M12
Requirements: M12-R06, M12-R12, M12-R13
Depends on: M12-T02 executed; accepted M09-T03/M09-V01/M09-V02 backup, restore, journal, schema, integrity, key, and recovery interfaces; accepted M01 lifecycle/drain interface
Verified by: M12-V02, M12-V03

## What to build

Expose M09 consistent backup and restore through complete operator CLI workflows with destination/source
preflight, metadata and verification, service quiescence where required, safety backup, scoped confirmation,
progress, cancellation, interruption recovery, audit identity, and post-restore validation.

## Scope

Included: live/stopped backup, destination/free-space/permission checks, version/integrity/key metadata,
retention and partial cleanup, restore dry-run/preflight/confirmation, drain/stop/restart, safety snapshot,
journal recovery, failure rollback, and machine output. Excluded: duplicating M09 snapshot/migration logic and
M10/M11 surface integration (T07).

## Expected behavior

- Backup names exact data/schema/config/key-envelope/application versions and proves consistent integrity.
- Failure, cancellation, or interruption never presents a partial backup as usable and removes or marks it.
- Restore rejects wrong/corrupt/incompatible/missing-key inputs before replacement, requires a fresh scoped
  confirmation, and prevents unsafe concurrent writes/backups/restores.
- Restore interruption resumes or rolls back from the M09 journal; post-start validation compares declared
  accounts, sessions, settings, usage, requests, migrations, audit, and credential-decryptability invariants.
- Terminal/API/audit evidence never contains plaintext credentials, content, or unsafe raw identifiers.

## How to verify

Use isolated stores for every supported schema fixture and populated account/session/request state. Run
live/stopped backups, corruption/key/version/free-space/path negatives, restore preflight and replay,
concurrent-operation conflicts, and process kills at every M09 journal point; compare before/after invariants.

## Verification cases

Empty/populated; live/stopped; destination exists/full/unwritable/symlink; cancel/interrupt; retention;
integrity verify; wrong/missing key; corrupt/partial archive; old/new schema/config; dry-run; expired/tampered/
replayed confirmation; active requests; concurrent backup/restore; safety-backup failure; journal crash points;
restart/doctor failure; rollback; audit, output schema, privacy, and cleanup.

## Required evidence

Backup/restore command and state matrices, manifest/integrity reports, before/after invariant comparison,
journal interruption/recovery report, confirmation/audit evidence, version/key negatives, performance and
space measurements, redaction scan, cleanup proof, and `evidence/M12-T05/index.md`.

## Cleanup and rollback

Restore the declared pre-test snapshot, stop isolated services, remove partial/test backups and confirmation
artifacts, release locks/ports, and verify retained evidence is sanitized and test keys/credentials removed.

## Result update

Update M12 backup/restore decisions, supported backup/schema fixtures, M10/M11 integration inputs, T06/T07
and V02/V03 readiness, Phase 4 readiness, and coverage.

## Completion condition

M12-V02 accepts operator and cross-surface data/diagnostic invariants and M12-V03 accepts backup/restore as
part of release upgrade/rollback, with complete interruption recovery and no data or secret-integrity defect.

