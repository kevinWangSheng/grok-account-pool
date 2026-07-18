# M12-V01 — Installation, lifecycle, supervision, crash recovery, and logs verification

Status: draft
Module: M12
Requirements: M12-R01, M12-R02, M12-R03, M12-R06, M12-R07, M12-R08, M12-R09, M12-R10, M12-R11
Depends on: M12-T01/T02/T03/T04 executed; independent claimed-environment fixture; accepted M01/M08/M09 contracts

## What to verify

Independently challenge the distribution/install/layout, operator lifecycle CLI, service-manager behavior,
crash recovery, log rotation/retention, permissions, and cleanup without reusing implementation-owned
success fixtures as the only oracle.

## Verification procedure

Create fresh isolated environment rows, independently inventory the artifact and filesystem, install without
the checkout, run lifecycle/service commands, inject wrong ownership/paths/ports/leases/schema/keys, kill at
selected M01/M09 boundaries, drive crash loops and log faults, reconcile OS/service/runtime/store/log state,
scan canaries, uninstall, and compare before/after machine/service inventories.

## Verification cases

Fresh/repeat/repair/interrupted install; corrupt/incompatible artifact; path/symlink/permission/CWD; preserved
uninstall and scoped purge; command schemas/exit codes; duplicate/stale process; drain/forced stop; service
enable/disable/boot/login; clean/crash/restart/backoff/crash-loop/reset; durable recovery/false readiness;
rotation/retention/full/unwritable logs; privacy; unrelated service/file safety; complete cleanup.

## Required evidence

Independent artifact/path/service inventories, commands/environment, command-state matrix, service/restart/
crash timeline, M01/M09 reconciliation, log bounds and fault report, security scan, uninstall/cleanup diff,
defects, and `evidence/M12-V01/index.md`.

## Cleanup and rollback

Unload/stop the isolated service, remove only manifest-owned test artifacts, restore the baseline payload and
retained data, release ports/locks, and prove no unrelated process, service, file, credential, or user data changed.

## Result update

Accept or reject individual environment/requirement rows; update M12 plan, Phase 4 readiness, MODULES.md,
PROGRESS.md, and compatibility matrices only for supported evidence.

## Completion condition

Every claimed M12-R01–R03 and R06–R11 row passes independently with reproducible evidence and no unresolved
false-state, unbounded-resource, privacy, recovery, or cleanup defect; otherwise record exact blockers.

