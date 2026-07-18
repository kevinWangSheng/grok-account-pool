# M10-T04 — Settings, backup/restore, diagnostics, and live APIs

Status: executed
Module: M10
Requirements: M10-R02, M10-R03, M10-R04, M10-R10, M10-R11, M10-R12, M10-R13
Depends on: M10-T01; executable M01 lifecycle/health, M02 compatibility, M08 events/diagnostics, and M09 settings/audit/backup/restore contracts
Verified by: M10-V01, M13-V05

## What to build

Implement typed settings and protected backup/restore workflows, compatibility/health/readiness/diagnostic
resources, redacted diagnostic downloads, audit queries, and ordered resumable real-time management events.

## Scope

Included: settings schema/source/default/write-only/restart semantics, concurrent edits, backup metadata and
creation, restore upload/selection/preflight/confirmation/progress/recovery, diagnostics, compatibility,
health/readiness/degraded state, audit, event schemas/cursors/backpressure/gaps/reconciliation. Excluded:
M12 operator CLI/supervision/upgrade orchestration.

## Expected behavior

- Settings reject invalid/stale edits, never read back secrets, and distinguish live versus restart-required
  changes.
- Restore requires current preflight plus scoped confirmation and cannot overlap unsafe writes or backups;
  outcomes are durable, recoverable, and audited through M09.
- Diagnostics expose actionable redacted state without raw paths, credentials, content, or keys.
- Live delivery is ordered within its declared causal contract, bounded for slow clients, resumable by
  cursor, explicit about gaps/overflow, and reconcilable to snapshots.
- Health, readiness, degraded, incompatible, blocked, and unavailable remain distinct.

## How to verify

Exercise settings concurrency and secret canaries, backup/restore failure boundaries, corrupted/wrong
backup inputs, health/compatibility dependency faults, diagnostic export scans, and live event
publish/reconnect/gap/overflow/shutdown/version cases through real HTTP and durable state.

## Verification cases

Valid/invalid/default/source settings; stale edits; write-only secret; restart requirement; backup success,
cancel/conflict/failure; restore preflight expiry/tamper/confirmation/replay/interruption/recovery; degraded
dependencies; incompatible version; event order/duplicate/resume/gap/slow/overflow/reconnect/shutdown;
diagnostic/export filename/content canaries; audit completeness.

## Required evidence

Settings transition matrix, backup/restore state/crash matrix, diagnostic/compatibility/health results,
live-event ordering/backpressure/reconciliation report, audit records, redaction scan, commands, and
`evidence/M10-T04/index.md`.

## Cleanup and rollback

Use temporary stores, keys, settings, backups, uploads, event cursors, processes, and ports; restore the
pre-test state and verify no diagnostic/download artifact or child process remains.

## Result update

Update M10/M11 settings/operations/live contracts, M01/M02/M08/M09 interface findings, Phase 3 readiness,
and coverage.

## Completion condition

M10-V01 accepts every settings, backup/restore, diagnostic, compatibility, health/readiness, audit, and
live-delivery case with complete recovery, protection, and privacy evidence.

## Execution result

Owning-service facades, the shared canonical contract/client, HTTP/SSE transport, diagnostics/downloads,
settings, backup/restore, and the durable runtime restore/restart orchestrator are composed in production.
An assembled regression now proves restore can drain an open SSE connection, replace state, restart on the
same port, and report durable completion. M10-V01 accepted the task evidence in
[`evidence/M10-T04/index.md`](../evidence/M10-T04/index.md).
