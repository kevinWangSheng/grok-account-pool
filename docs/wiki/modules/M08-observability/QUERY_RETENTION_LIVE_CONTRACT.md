# M08 query, retention, export, and live contract

Contract ID: `grok-pool-observability-query/v1`
Status: reviewed before M08-T02 execution

## Predeclared limits

| Limit | Value | Required behavior |
|---|---:|---|
| default/max page | 100 / 1,000 events | larger or non-positive rejected |
| query cursor lifetime | 15 minutes | expired/tampered/filter-mismatched cursor rejected |
| retention batch | 1,000 events | bounded repeatable deletion |
| live global ring | 256 persisted event notices | older resume position produces explicit gap |
| live subscriber queue | 64 notices | slow consumer gets one gap and must reconcile from snapshot |
| sanitized export | 10,000 events and 25 MiB | larger export rejected before unbounded accumulation |
| 10,000-row local query p99 | 50 ms | measured on the declared execution machine |

## Snapshot and cursor semantics

The first page records a database-row snapshot high-water mark and signed opaque cursor. Later inserts are
excluded from that snapshot. Active, unexpired snapshots temporarily protect their visible events from
retention. Ordering is `(observed_at, event_id)` so identical timestamps remain stable.

## Retention

Retention never deletes immutable audit records, accounting/usage source events, causal parents, or rows
visible to active query snapshots. Each bounded run records cutoff, considered/deleted/protected counts.
Expired snapshots are removed before eligibility is calculated.

## Export and live delivery

Export uses the same snapshot query and emits only the already validated content-free envelope as JSONL.
Live delivery is an optimization over persisted events, not the source of truth. Resume beyond the retained
ring, restart without ring history, or subscriber overflow emits a typed gap with the latest persisted
cursor; the consumer reconciles through a snapshot query.
