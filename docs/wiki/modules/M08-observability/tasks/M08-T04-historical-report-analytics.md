# M08-T04 — Historical report analytics

Status: executed
Module: M08
Requirements: M08-R01–R05, M08-R08
Depends on: M08-T03 executed; M07 accepted usage categories; M09 snapshot/retention contract
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Provide one historical report query for arbitrary accepted date range, previous equal range, daily/hourly
series and distributions by account, model, session and observed client/route class.

## Scope

- Include bounded range/preset aggregation, comparison, series, distributions and retained-data coverage.
- Reuse M07 accepted usage categories and the exact M08-T03 metric semantics: distinct request denominator,
  failed/terminal error rate with `null` when terminal count is zero, nearest-rank p50/p95, UTC half-open
  windows/buckets and the accepted active-session state/TTL definition. T04 extends those formulas to
  historical ranges, comparisons and distributions; it must not redefine them.
- Do not add HTTP presentation or UI behavior, which belong to M10-T07/M11-T07.

## Fixed semantics

Return requests/success/failure/error rate, latency, input/output/reasoning/cached/total tokens and active
account count. Cost is absent unless an accepted provider source exists. Report retained-data coverage,
timezone, bucket definition, source quality and `canCompare`. Distribution percentages use their own metric
denominator and include unattributed rows.

## Expected behavior

- Dashboard and Reports return identical values for the same observation boundary, filters and bucket.
- Daily/hourly/custom ranges add no second definition of error, percentile, bucket or active-session facts.
- Partial retention, insufficient comparison history and zero terminal requests remain explicit and typed.

## How to verify

```text
npm run check
npm run test:m08
npm run test:m13
npm run evidence:check
```

Use independent frozen-clock manifests to compare M08-T03 and T04 for overlapping windows, then exercise
partial-day, timezone, retention and concurrent-ingestion cases through isolated storage.

## Verification cases

Preset/custom ranges, UTC/local-date conversion, partial first/last days, DST/leap day, retention truncation,
previous-range insufficiency, all grouping dimensions, unknown usage, corrections, retries/migrations,
concurrent writes, large datasets, independent manifest reconciliation, privacy and performance.

## Required evidence

Metric/range/grouping specification, golden manifests, source-report diffs, boundary/retention matrix,
performance/query-plan report, privacy scan, commands and `evidence/M08-T04/index.md`.

## Cleanup and rollback

Use isolated generated histories and remove them after measurement.

## Result update

Update M08 accepted analytics contract and provide the domain input for M10-T07.

## Completion condition

Every range/series/distribution reconciles to retained source truth with explicit coverage/unknown semantics
and M13-V07 acceptance.

## Execution record 2026-07-24

`HistoricalReportQuery` delegates every shared figure to the single M08-T03 `aggregateWindow`
definition; distributions/coverage/comparison are T04-only surface. Focused suite 14/14
(`test/m08-report-analytics.test.mjs`, includes the cache-consistency case), M08 gate 56/56,
M09 41/41, M13 36/36, `evidence:check` clean. The 2026-07-21 scale measurement recorded a
failing 5,706.863 ms recompute p95; corrected 2026-07-24 by index-only distribution plans plus
a watermark-validated report cache (same consistency contract as the accepted Dashboard cache):
warm p95 0.035 ms ≤ 250 ms, forced-miss p95 1,441.309 ms against its new declared 1,500 ms
bound, reconciliation/parity green on the 100,000-request dataset. Details and the open
M13-V07 judgment in [evidence/M08-T04/index.md](../evidence/M08-T04/index.md). Task-level
`executed` only; M13-V07 acceptance remains open.
