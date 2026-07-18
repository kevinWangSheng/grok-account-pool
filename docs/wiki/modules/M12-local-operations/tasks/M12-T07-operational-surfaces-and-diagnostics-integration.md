# M12-T07 — Operational surfaces and diagnostics integration

Status: draft
Module: M12
Requirements: M12-R04, M12-R05, M12-R06, M12-R07, M12-R12, M12-R13, M12-R14, M12-R15, M12-R16
Depends on: M12-T02/T03/T05/T06 executed; M10-T04 executed and M10-V01 accepted for settings/backup/restore/compatibility/health/diagnostics/audit/live behavior; M11-T04 executed and M11-V01 accepted for packaged UI journeys
Verified by: M12-V02, M12-V03

## What to build

Integrate M12 commands and state with the canonical M10 operational API/audit model and packaged M11
settings, backup/restore, compatibility, diagnostics, health, and audit journeys so every surface reports
the same operation identity, versions, state, progress, failure, recovery, and redacted evidence.

## Scope

Included: shared operation/status schemas, CLI/API/UI reconciliation, online versus safely quiesced offline
paths, mutation protection/audit identity, progress/live updates, packaged asset/version diagnostics,
configuration/backup/restore/upgrade state, and redacted bundle download. Excluded: changing M10/M11 product
requirements and accepting Phase 3 or release quality.

## Expected behavior

- CLI, API, and UI name the same operation/candidate/config/schema/backup identity and converge after
  reconnect, restart, or event gap.
- Online work uses M10 protection, policy, service orchestration, and audit; offline recovery is available
  only through the accepted quiesced M09 maintenance boundary and is labelled as such.
- Destructive restore and rollback preserve scoped confirmation, exact impact, current preflight, progress,
  result, recovery, and audit across all surfaces.
- Diagnostics report installed payload/UI/API/schema/config compatibility and operational dependencies while
  excluding secrets, protected paths, content, raw identifiers, and browser/process protection material.
- A packaged UI cannot silently operate against a mismatched API/event/config/schema version.

## How to verify

Drive each operational workflow from CLI, M10 HTTP/events, and M11 browser against the same isolated service;
disconnect/restart clients and service at each transition, reconcile to M09/audit source state, inject
version/protection/event-gap/failure cases, and scan every surface/download/artifact for canaries.

## Verification cases

Config dry-run/apply/restart; import/export; status/doctor; backup/create/cancel/fail; restore preflight/
confirm/progress/fail/recover; upgrade preflight/progress/fail/rollback; concurrent/conflicting operations;
stale confirmation; API/UI version mismatch; packaged asset mismatch; event resume/gap; offline recovery;
audit linkage; browser refresh; machine output; downloadable diagnostics; privacy and cleanup.

## Required evidence

CLI/API/UI operation and state mapping, source-state reconciliation, audit correlation, event/reconnect/gap
report, packaged version/compatibility matrix, browser workflow evidence, diagnostic bundle inventory,
security/privacy scans, exact environment/commands, defects, and `evidence/M12-T07/index.md`.

## Cleanup and rollback

Restore the isolated pre-test package/config/data/service state, remove browser profiles/downloads/backups/
diagnostics and test credentials, stop services, release ports/locks, and verify no optimistic or partial
operation remains.

## Result update

Update M12/M10/M11 operational contracts, compatibility/browser matrices, M12-V02/V03 and M13-T02 readiness,
Phase 4 readiness, defects, and coverage only for accepted results.

## Completion condition

M12-V02 accepts complete data/diagnostic cross-surface consistency and M12-V03 accepts packaged operational
journeys, with no state divergence, protection bypass, stale success, version ambiguity, or privacy finding.
