# M08-T02 query, retention, export, and live evidence

- Task: [M08-T02](../../tasks/M08-T02-query-retention-export-and-live-events.md)
- Date: 2026-07-17
- Result: executed and accepted by M08-V01

## Predeclared contract and implementation

- [query/retention/live contract](../../QUERY_RETENTION_LIVE_CONTRACT.md) fixed all numeric bounds before
  the run.
- `src/observability/query.mjs`: signed snapshot cursors, filters, pagination, JSONL export, diagnostics,
  bounded live ring/subscribers, resume, and explicit gaps.
- `src/storage/store.mjs` / `src/storage/schema.mjs`: persistent query snapshots, stable high-water marks,
  indexed filters, bounded retention records, and protected references.
- `test/m08-query-live.test.mjs`: nine implementation cases.
- [measurement report](measurement-report.json): 10,000-row performance run.

## Verified implementation cases

- identical timestamps order by event ID; later inserts do not enter an existing snapshot;
- tampered, expired, filter-mismatched, and oversized cursors/queries fail;
- correlation, producer, pseudonym, reason, outcome, status, and time filters pass;
- active snapshots protect visible rows; after expiry retention deletes only a bounded eligible batch while
  preserving audit, accounting/usage, and causal parents;
- JSONL export is sanitized and event/byte bounded;
- live resume replays retained notices; stale resume, overflow, and restart emit explicit gap;
- duplicate persistence emits no second live notice;
- diagnostics match persisted/live counts and declared bounds;
- 10,000-row, 100-query p99 is below the predeclared 50 ms bound.

Measured query p99 was 0.828167 ms; ingestion was 10,000 rows in 306.150291 ms (32,663.70 rows/s), and the
database was 8,491,008 bytes.

## Conclusion

M08-T02 implements M08-R05–R08 stable bounded query, cursor, retention, export, metrics, and live delivery.
Live delivery is explicitly secondary to the persisted snapshot source of truth.
