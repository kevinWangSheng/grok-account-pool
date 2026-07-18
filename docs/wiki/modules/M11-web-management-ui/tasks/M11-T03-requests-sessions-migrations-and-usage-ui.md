# M11-T03 — Requests, sessions, migrations, recovery, and usage UI

Status: executed; automated verification passed; human M11 gate pending
Module: M11
Requirements: M11-R03, M11-R07, M11-R08, M11-R09, M11-R13, M11-R14
Depends on: M11-T01; M10-T03 executable; accepted query/timeline/usage schemas and large datasets
Verified by: M11-V01, M13-V05

## What to build

Implement privacy-safe request/attempt timelines, session/binding/fork views, migration/recovery history,
usage/quota analytics, server-backed filtering/pagination, accessible visualizations, export, and live
correlation.

## Scope

Included: list/detail/search/filter/sort/range/cursor, causal timelines, request/attempt/selection/stream/
error/retry/migration/usage events, sessions/forks/bindings/current turn/context/ownership, recovery/manual
action, usage by account/model/session/time, tables/charts, export, retention/gap/live states. Excluded:
backend decisions and retained prompt/response/tool content.

## Expected behavior

- Query state is URL-addressable where safe and stable; cursors handle concurrent writes/retention without
  misleading duplicates or missing-page claims.
- Timelines display causal order and output/recovery boundaries without rendering excluded content.
- Unknown context/ownership/usage/recovery and manual-action requirements are explicit.
- Charts have equivalent accessible tables/summaries and preserve quality/freshness/unit.
- Large datasets use bounded pages/rendering/exports and meet Phase 3 thresholds.

## How to verify

Use deterministic multi-page/concurrent/retained/retry/partial/tool/migration/restart/usage datasets through
M10-T03; compare UI to API/source events and exercise keyboard, viewport, zoom, live gaps, exports,
accessibility, visual, performance, and canary cases.

## Verification cases

Empty/large lists; filters/search/sort/range/cursor/deep link; concurrent/retention change; request success/
cancel/partial/tool/error/retry; session fork/resume/restart/conflict; migration success/failure/interrupted/
manual; unknown quality; chart/table; streamed export/cancel/failure; live duplicate/gap; canaries.

## Required evidence

Page/state/workflow coverage, API/source reconciliation, cursor/timeline/migration matrices, analytics/chart
accessibility, export/redaction, visual/responsive/browser results, performance measurements, commands,
cleanup, and `evidence/M11-T03/index.md`.

## Cleanup and rollback

Remove seeded histories, exports/downloads, profiles, screenshots, processes, and temporary stores; verify no
content-bearing artifact remains.

## Result update

Update M11/M10 query/timeline/analytics contracts, browser matrix, Phase 3 coverage/readiness, and accepted
UX decisions.

## Completion condition

M11-V01 accepts every request/session/migration/recovery/usage workflow, state, large-dataset threshold,
accessible alternative, and privacy rule.

## Execution record — 2026-07-17

Implemented request/session/migration/recovery/usage workspaces over generated-client operation IDs with safe
URL filters, bounded cursors, content-free timeline boundaries, recovery actions, explicit retention/unknown
states, content-free export, and an accessible chart with equivalent table. Automated Chromium and WebKit
evidence is in `evidence/M11-T03/`. Assembled owner-detail, timeline, recovery, export, analytics, and
threshold paths passed. Only M11-V01's explicit human visual/screen-reader acceptance remains.
