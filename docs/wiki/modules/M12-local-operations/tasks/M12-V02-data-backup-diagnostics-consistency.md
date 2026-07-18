# M12-V02 — Configuration, data, backup/restore, and diagnostics consistency verification

Status: draft
Module: M12
Requirements: M12-R03, M12-R04, M12-R05, M12-R06, M12-R07, M12-R12, M12-R13, M12-R14, M12-R15, M12-R16
Depends on: M12-T02/T03/T05/T07 executed; M10-T04 and M10-V01 accepted; M11-T04 executed for UI rows; accepted M09-T02/T03/V02 security/backup/restore evidence

## What to verify

Independently verify configuration/data ownership and relocation, import/export, backup/restore, diagnostics,
protection/privacy, audit identity, and CLI/API/UI state consistency against durable source state.

## Verification procedure

Author independent settings/data/backup/version/security fixtures, drive every workflow through CLI and the
accepted M10/M11 surfaces, inject permission/space/key/integrity/version/concurrency/interruption/event-gap
failures, compare results to M09 and audit records, round-trip supported configuration, unpack diagnostics,
and scan all channels for canaries.

## Verification cases

Configuration sources/conflicts/deprecation/restart; path ownership/relocation; import dry-run/merge/replace/
version/redaction; live/stopped backup; restore preflight/confirmation/replay/conflict/journal recovery;
wrong/corrupt/newer/older/key inputs; state invariant comparison; CLI/API/UI convergence after reconnect;
offline boundary; audit; diagnostics check coverage and redaction; downloadable filenames/content; cleanup.

## Required evidence

Independent config/path/permission and round-trip reports, backup/restore invariant and crash matrices,
CLI/API/UI/source reconciliation, audit/event linkage, diagnostic check/bundle inventory, security/privacy
scan, exact environment/commands, defects, cleanup proof, and `evidence/M12-V02/index.md`.

## Cleanup and rollback

Restore the baseline config/data/package/service snapshot, delete test exports/backups/diagnostics/browser
profiles and synthetic credentials, stop services, release resources, and verify no partial operation or
secret-bearing artifact remains.

## Result update

Accept or reject requirement/surface rows; update M12/M10/M11 plans, Phase 4 readiness, compatibility
matrices, MODULES.md, and PROGRESS.md only when evidence is current and candidate-matched.

## Completion condition

Every claimed M12-R03–R07 and R12–R16 data/operational-surface row reconciles independently with no lost
state, protection bypass, stale success, secret/content leak, or unrecovered operation; otherwise record blockers.

