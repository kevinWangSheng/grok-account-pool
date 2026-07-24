# M08-T03 — Dashboard operational analytics

Status: executed
Module: M08
Requirements: M08-R01, M08-R02, M08-R03, M08-R04, M08-R05, M08-R08
Depends on: M08-V01 accepted (covers executed M08-T01/T02); assembled request/attempt/session producers; M09 query snapshot contract
Verified by: M13-V06
Test plan: [DSH-U08/DB](../../../DASHBOARD_TEST_PLAN.md#m08-unitintegration)

## What to build

Provide one domain query for Dashboard request, error, latency and active-session summaries, aligned trends
and previous-window comparison. Replace the current missing `operationalQuery` dependency with an executable
query; do not make the Dashboard derive global values from a paginated recent-request list.

## Fixed metric semantics

- Timeframes: `1d`, `7d`, `30d`, using server UTC and half-open `[from,to)` windows.
- Buckets align to UTC boundaries and return every bucket, including zero-activity buckets.
- Requests count logical request rows once. Attempts are exposed separately and never inflate requests.
- Success/failure uses terminal normalized request state. Error rate is `failed / terminal`; if no terminal
  requests exist it is `null`, not 0%.
- Top error is the normalized error class with greatest failed-request count; ties sort lexically.
- Latency is terminal request duration. Return count, average, p50 and p95; percentile selection uses the
  documented nearest-rank rule. Missing/incomplete durations are excluded and counted.
- Active sessions are conversations with an active/draining binding or an admitted/running turn and not
  older than the declared activity TTL. Return the TTL and state definition in the result.
- Previous comparison covers the immediately preceding equal-length window and includes `canCompare` based
  on earliest retained source data.

## Scope and implementation locations

- Extend `src/observability/management-query.mjs` or add a focused analytics query beside it.
- Extend `src/sessions/management-query.mjs` for the fixed active-session definition.
- Compose the query in `src/management/runtime-services.mjs`; M08 owns formulas, M10 owns serialization.
- Add indexed storage queries only where measurements show current indexes cannot meet the declared bound.
- Do not change request retention semantics, Dashboard UI, quota accounting, or generated API schema here.

## Performance and consistency contract

- One summary call uses one storage snapshot/transaction boundary and returns `snapshotAt`.
- Target dataset: 100 accounts, 100,000 requests, 300,000 attempts, 10,000 sessions, 30 days retained.
- Warm p95 domain-query time must be <=250 ms on the repository's normal local verification environment;
  report hardware/runtime and raw samples. If missed, optimize query/indexes rather than weakening scope.
- Query memory growth must remain bounded by returned bucket/error cardinality, not total row count.

## How to verify

Use fake time, isolated SQLite, deterministic datasets and independent SQL/JS recomputation.

```text
npm run check
npm run test:m08
npm run test:m09
npm test
npm run evidence:check
```

## Verification cases

- Empty, one, two, 100 and 100,000 request datasets.
- Window start/end equality, DST-independent UTC, leap day, clock skew and retention truncation.
- Multiple attempts per request, retries, migration, cancellation, streaming incomplete and late terminal.
- No terminal requests, all success, all failure, tied top errors and missing durations.
- Percentiles on 1/2/even/odd/many values and independently computed expected results.
- Session active/draining/released/migration-pending, active turn, expired TTL and restart.
- Concurrent ingestion during query returns one internally consistent snapshot.
- Search/export/privacy behavior remains unchanged; no prompt/body/tool/credential data enters aggregates.
- Performance threshold and intentional missing-index negative control.

## Required evidence

Metric-definition table, source-to-aggregate reconciliation, boundary/percentile/session matrices,
snapshot-concurrency result, query plan/index report, performance samples, privacy scan, commands and
`evidence/M08-T03/index.md`.

## Cleanup and rollback

Remove isolated stores and generated measurement files. Any new index must be additive/migrated and covered
by backup/restore; rollback removes only task-created isolated data, never user runtime data.

## Result update

Update M08 coverage and accepted analytics contract; provide the exact domain result consumed by M10-T05.

Independent review rejected the initial execution evidence because the declared F06 gate sampled unchanged
aggregate-cache hits instead of forcing a normal write/invalidation before every sample, and because the
v4-to-v5 migration did not yet prove creation of the required analytics indexes. The task returned to
`in-progress` on 2026-07-21.

The repair candidate now forces an admitted-to-running state transition before every F06 warmup and sample,
so every normative query is an aggregate-cache miss against warm SQLite/OS pages. At 100 accounts, 100,000
requests, 300,000 attempts and 10,000 sessions, forced-miss p95 is 12.357 ms (1d), 46.415 ms (7d) and
83.475 ms (30d), all below 250 ms. The v4-to-v5 migration creates and backfills the request/session analytics
facts and production indexes; migration, plan, reconciliation, bounded top-error and missing-index controls
are covered in [evidence/M08-T03](../evidence/M08-T03/index.md). Fresh task-level review independently
recomputed the samples, confirmed every forced invalidation and passed the migration/fact/query checks, so the
task advanced to `executed`. M13-V06 still owns independent verification and acceptance.

## R2 batch 2 result update (2026-07-24)

Bounded extension executed with M10-T05 (decision recorded in the M10-T05 R2 parity addendum):
`aggregateWindow` buckets now expose per-bucket `tokens` (input/output/reasoning/cached/total with
the same known-zero/null semantics as the window totals — an unobserved category is a known 0, a
category observed only with unknown values is null) and `averageLatencyMs`
(`total_ms / eligible`, null when no eligible durations). Both come from the SAME
`operationalRequestWindowStats` source rows already read per bucket — no new formula, no second
pass, no new storage query. Golden and correction-chain coverage extended in
`test/m08-dashboard-analytics.test.mjs` (per-bucket values, bucket-sum == window-total
reconciliation per category, unknown-correction bucket goes null). `npm run test:m08` 56/56.

## Completion condition

All metrics reconcile to independently computed source truth at the same snapshot, meet the performance
bound, preserve privacy, and are accepted by M13-V06.
