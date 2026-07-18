# M11-T04 — Settings, backup/restore, compatibility, diagnostics, and audit UI

Status: executed; automated verification passed; human M11 gate pending
Module: M11
Requirements: M11-R03, M11-R10, M11-R11, M11-R12, M11-R13, M11-R14
Depends on: M11-T01; M10-T04 executable; accepted settings/backup/diagnostic/live schemas and fault fixtures
Verified by: M11-V01, M13-V05

## What to build

Implement settings, backup history/create, protected restore, compatibility, diagnostics, health/readiness,
dependency/degraded state, audit, redacted downloads, and operational live status views.

## Scope

Included: typed settings/source/default/validation/restart/write-only behavior, concurrent edits,
backup/restore preflight/confirmation/progress/recovery, diagnostics/downloads, compatibility, health/
readiness, dependency details, audit filters/detail, live updates, all error/state/accessibility/privacy cases.
Excluded: M12 CLI, supervisor, upgrade/rollback orchestration.

## Expected behavior

- Secret settings are write-only and cannot be recovered from DOM, state, network responses, logs, URLs, or
  screenshots.
- Invalid/stale edits remain visible and actionable without overwriting committed values.
- Restore/remove workflows require an exact scoped confirmation tied to current preflight; replay, expiry,
  conflict, interruption, and recovery are truthful and audited.
- Health/readiness/degraded/incompatible/blocked states remain distinct and actionable.
- Diagnostic/audit/download views remain redacted, bounded, accessible, and safe-named.

## How to verify

Run component/browser E2E cases through M10-T04 with settings concurrency, secret canaries, every backup/
restore fault boundary, dependency/compatibility faults, live reconnect/gap, diagnostic/export canaries,
keyboard/focus, responsive, visual, accessibility, and cleanup checks.

## Verification cases

Settings valid/invalid/stale/default/source/restart/secret; backup create/list/download/cancel/conflict/fail;
restore select/preflight/expiry/tamper/confirm/replay/progress/interruption/recover; health/degraded/
incompatible; diagnostic/audit filter/detail/download; live gap; keyboard/modal focus; narrow/zoom; canaries.

## Required evidence

Page/workflow/state coverage, settings and backup/restore matrices, compatibility/health/diagnostic/audit
results, destructive-confirmation and recovery proof, accessibility/responsive/visual/browser evidence,
privacy scans, commands, cleanup, and `evidence/M11-T04/index.md`.

## Cleanup and rollback

Remove test settings, backups/uploads/downloads, diagnostic bundles, profiles, screenshots, servers, stores,
and temporary keys; restore exact pre-test state.

## Result update

Update M11/M10 operations contracts, M09/M12 interface findings, browser matrix, Phase 3 coverage/readiness,
and accepted UX decisions.

## Completion condition

M11-V01 accepts every settings/backup/restore/compatibility/diagnostic/health/audit workflow and state with
complete confirmation, recovery, accessibility, and privacy evidence.

## Execution record — 2026-07-17

Implemented settings, backup/restore, compatibility, diagnostics, health/readiness/dependency, and audit
workspaces over generated-client operation IDs. Typed validation preserves committed settings, secret fields
remain write-only, and restore requires an exact preflight-scoped confirmation. Automated Chromium and
WebKit evidence is in `evidence/M11-T04/`. The assembled product suite executes diagnostic/audit downloads
and a real restore handoff through stop, replacement, same-port restart, and durable status. Only M11-V01's
explicit human visual/screen-reader acceptance remains.
