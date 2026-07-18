# M12-T03 — Lifecycle, status, and doctor CLI

Status: draft
Module: M12
Requirements: M12-R06, M12-R07, M12-R08, M12-R16
Depends on: M12-T01/T02 executed; accepted M01-T01/T02/M01-V01 lifecycle, health, readiness, drain, single-writer, schema-preflight, and diagnostics interfaces
Verified by: M12-V01, M12-V02

## What to build

Implement stable operator commands for start, foreground start, stop, restart, status, health, readiness,
and doctor, with human and schema-versioned machine output, deterministic exit codes, timeouts, and
reconciliation across process, service-manager, M01, schema, compatibility, writer, and dependency state.

## Scope

Included: command parsing/help/version, non-interactive use, process identity, admission/drain/forced-stop
coordination, stale metadata cleanup, layered offline/deep doctor checks, typed remediation, and diagnostic
handoff. Excluded: supervisor installation/restart policy (T04) and M10/M11 integrated diagnostics (T07).

## Expected behavior

- Start refuses invalid config, incompatible schema, writer conflict, port conflict, missing key/dependency,
  or partially initialized state without falsely reporting running.
- Stop disables admission, observes M01 drain/cancellation bounds, identifies forced termination, and does
  not make an intentional clean stop look like a crash.
- Status distinguishes stopped, starting, healthy, ready, degraded, draining, incompatible, failed, stale,
  and unreachable; a PID alone is never sufficient.
- Doctor checks artifact/runtime, config, paths/space/permissions, writer/schema/key/integrity, ports,
  service definition/state, dependencies, compatibility, logs, and backup metadata, labelling skipped,
  offline, timeout, warning, and failure results.
- Human and machine output carry the same facts and safe remediation without secret/path/content leakage.

## How to verify

Run commands against real isolated child processes and stores, inject startup/shutdown/dependency/lease/
port/schema/key/path faults, compare CLI state to M01 and OS observations, validate output schemas and exit
codes, and scan terminal/log/diagnostic output for security canaries.

## Verification cases

Help/version; foreground/background; duplicate start; stale/wrong PID; writer/port conflict; invalid config;
missing/wrong key; old/new/corrupt schema; healthy/ready/degraded; graceful/timeout/forced stop; concurrent
commands; crash during start/stop; doctor offline/deep/skipped/timeout; machine schema compatibility;
non-interactive behavior; remediation; CWD independence; privacy and cleanup.

## Required evidence

Command/exit-code/output-schema matrix, lifecycle timeline, state reconciliation, drain/forced-stop report,
doctor check catalog and injected-failure results, exact environment/commands, canary scan, defects, and
`evidence/M12-T03/index.md`.

## Cleanup and rollback

Stop every isolated process, release ports/locks, remove stale metadata and test diagnostics, restore
configuration/store state, and prove no unrelated process was signalled or service changed.

## Result update

Update the M12 command/state contract, T04/T07 inputs, Phase 4 readiness, diagnostics catalog, and coverage.

## Completion condition

M12-V01 accepts lifecycle/state behavior and M12-V02 accepts diagnostic/privacy behavior with stable
outputs, truthful reconciliation, complete cleanup, and no unresolved unsafe command result.

