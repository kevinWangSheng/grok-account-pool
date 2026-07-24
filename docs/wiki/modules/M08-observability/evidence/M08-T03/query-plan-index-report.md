# Query-plan and index report

Schema v5 creates and the v4-to-v5 migration backfills two rebuildable projections:
`request_operational_facts` and `session_operational_facts`. The migration creates the production indexes
inside the same transaction:

- `request_operational_received_idx`
- `request_operational_rollup_idx`
- `request_operational_duration_idx`
- `request_operational_failure_idx`
- `session_operational_activity_idx`

The required raw-ledger indexes `requests_received_idx`, `attempts_request_idx`, and `usage_request_idx`
remain present. The real v4 fixture asserts all indexes above and verifies backfilled fact values.

The final F06 `EXPLAIN QUERY PLAN` report confirms:

- request window stats search the covering `request_operational_rollup_idx`;
- top error searches the covering `request_operational_failure_idx` and returns `LIMIT 1` from storage;
- latency rank searches the covering `request_operational_duration_idx`;
- migration/source reconciliation searches `requests_received_idx` and covering `usage_request_idx`.

The intentional 100,000-request negative control runs the same one-day request-fact grouping with and without
the rollup index. Production takes 1.277 ms and uses the covering rollup index; `NOT INDEXED` takes 20.353 ms
and scans `request_operational_facts`. Detection therefore passes by both plan shape and timing. Full raw plan
lines are in `queryPlans` and `negativeControl` in [performance.json](performance.json).
