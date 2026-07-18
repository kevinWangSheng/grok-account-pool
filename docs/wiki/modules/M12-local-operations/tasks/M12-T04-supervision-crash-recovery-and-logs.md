# M12-T04 — Service supervision, crash recovery, and log lifecycle

Status: draft
Module: M12
Requirements: M12-R09, M12-R10, M12-R11
Depends on: M12-T03 executed; accepted M01-T01/T02/M01-V01 lifecycle/drain/recovery interface; executable M08-T01/T02/M08-V01 logging and redaction contracts
Verified by: M12-V01

## What to build

Implement the supported service-manager integration and operational log lifecycle: definition generation,
install/load/enable, unload/disable, boot/login behavior, clean-stop suppression, bounded crash restart and
backoff, crash-loop recovery, structured log capture, rotation, retention, and actionable disk/path faults.

## Scope

Included: environment and path capture, service identity, working-directory independence, restart policy,
crash classification, recovery/reset, lifecycle/status integration, stdout/stderr/structured logs,
permissions, rotation/retention, and cleanup. Excluded: changing M01/M09 crash semantics and claiming an OS
support row not exercised by V01.

## Expected behavior

- Generated definitions are deterministic, validated, version-attributed, and contain no embedded secret.
- Clean operator stop/unload does not restart; unexpected exit restarts within the declared bound with
  bounded backoff; repeated failure reaches a truthful crash-loop state rather than spinning indefinitely.
- Recovery completes M01/M09 checks before readiness and never bypasses the writer lease or duplicates
  durable operations.
- Log rotation bounds retained files/bytes, preserves correlation and required audit records, tolerates
  concurrent writes/restart, and reports unwritable/full destinations without secret/content exposure.
- Disable/uninstall removes only the owned service definition and leaves unrelated services and preserved
  user data untouched.

## How to verify

Install the service under an isolated identity, exercise boot/login/load/unload and working-directory
changes, inject clean exits, signals, repeated crashes, partial startup and declared M01/M09 crash points,
drive log rotation/retention, deny/full the log destination, and reconcile service-manager/process/runtime/
store/log state.

## Verification cases

Definition generation/validation/version drift; enable/disable; boot/login; clean stop; unexpected exit;
restart/backoff; crash loop/reset; crash during startup/request/transaction/shutdown; stale definition;
wrong environment/path/owner; rotate by size/time; concurrent rotation; retention deletion; restart during
rotation; unwritable/full disk; canaries; audit preservation; uninstall and unrelated-service safety.

## Required evidence

Service definitions and redacted environment manifest, lifecycle/restart timeline, crash-point matrix,
crash-loop/backoff measurements, process/store reconciliation, log/rotation/retention inventory, disk/path
failure report, secret scan, cleanup proof, and `evidence/M12-T04/index.md`.

## Cleanup and rollback

Unload and remove only the isolated test service, stop descendants, restore prior installed definition if
testing repair, remove test logs/stores, release locks/ports, and inventory unrelated services before/after.

## Result update

Update M12 service-manager support candidates, restart/log decisions, compatibility matrix inputs,
M12-V01 readiness, Phase 4 readiness, and coverage.

## Completion condition

M12-V01 accepts every claimed service-manager, clean/crash/recovery, crash-loop, log lifecycle, privacy,
and cleanup row with no false readiness, unbounded restart, unbounded retained log, or affected unrelated service.

