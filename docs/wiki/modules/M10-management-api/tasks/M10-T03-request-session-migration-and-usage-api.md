# M10-T03 — Request, session, migration, usage, and analytics APIs

Status: executed
Module: M10
Requirements: M10-R04, M10-R07, M10-R08, M10-R09
Depends on: M10-T01; executable M05 session, M06 migration/recovery, M07 accounting, M08 query/export, and M09 persistence contracts
Verified by: M10-V01, M13-V05

## What to build

Implement privacy-safe query/detail/timeline/export APIs for requests, attempts, sessions, bindings,
migrations, recovery, usage, quota history, analytics, and audit correlation.

## Scope

Included: stable cursors, filters/search/sort/ranges, detail, causal timelines, session/fork lineage,
binding/current-turn/context/ownership quality, migration/recovery/manual action, usage aggregations/trends,
retention interaction, export, and live correlation. Excluded: owning retry/migration/accounting decisions.

## Expected behavior

- Collections remain stable and explain their snapshot/cursor semantics during concurrent writes/retention.
- Timelines preserve causal order and request/attempt/session/migration/usage/audit links without storing or
  emitting prompt/response/tool content.
- Unknown context, ownership, usage, quota, and recovery state remain explicit.
- Exports apply the same authorization/redaction/filter semantics as queries and stream large results.
- M10 never recomputes backend accounting, retry, or migration policy independently.

## How to verify

Seed deterministic empty, multi-page, concurrent, retained/deleted, retry, partial/tool, migration,
recovery, restart, duplicate/late usage, and corrupt/orphan fixtures; query through real HTTP while writing
and retaining data, then reconcile API/timeline/export results to backend source events.

## Verification cases

Cursor traversal and tampering; concurrent insert/update/delete; filters/search/sort/range; empty/detail/not
found; retries/cancel/partial/tool; migration success/failure/interruption; fork/source; restart; unknown
quality; duplicate/late usage; retention gaps; streamed export cancel/failure; secret/content canaries.

## Required evidence

Endpoint/schema coverage, pagination consistency report, timeline/state reconciliation, analytics/accounting
reconciliation, export/redaction results, concurrent/retention matrix, commands/environment, and
`evidence/M10-T03/index.md`.

## Cleanup and rollback

Remove isolated stores, seeded histories, exports, downloads, processes, and temporary ports; verify no
content-bearing artifact remains.

## Result update

Update M10/M11 query/timeline/analytics contracts, M05–M09 interface findings, and Phase 3 coverage.

## Completion condition

M10-V01 accepts every collection/detail/timeline/export/analytics row with stable concurrency semantics,
source reconciliation, and no privacy finding.

## Execution result

The request, session, migration, usage, quota, timeline, recovery, pagination, and bounded export handlers
are composed through the production management runtime and generated contract. Focused, assembled HTTP,
privacy, stable-cursor, and regression verification passed; M10-V01 accepted the task evidence.
