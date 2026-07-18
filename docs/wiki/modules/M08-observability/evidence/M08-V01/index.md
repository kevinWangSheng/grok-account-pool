# M08-V01 independent observability and retention verification

- Task: [M08-V01](../../tasks/M08-V01-observability-and-retention.md)
- Date: 2026-07-17
- Result: accepted M08-T01 and M08-T02

## Independent procedure and result

Four separately authored verifier cases challenged the implementation with independent expected models:

1. A 200-event JavaScript array oracle filtered and sorted `(observedAt,eventId)` while a later database
   write occurred; every paginated snapshot event ID matched and the later row was absent.
2. A retention oracle with runtime, audit, and accounting events reproduced active-snapshot protection and
   later deletion of only the runtime row.
3. A direct database bypass inserted a prompt canary; export rejected the corrupted row and did not echo
   or partially return the canary.
4. An independent live sequence reproduced backlog overflow, exact duplicate suppression, retained resume,
   stale resume gap, and post-restart gap.

Command: `npm run test:m08` — 23 passed, 0 failed (10 T01 + 9 T02 + 4 independent V01).

## Decision

Accept M08-T01/T02 and M08-V01 for M08-R01–R09. Producer schemas and storage/query/live behavior are
accepted; actual downstream producer integration and complete assembled timelines remain M13-V04 work.
