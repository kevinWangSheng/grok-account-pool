# Source-to-aggregate reconciliation

## Canonical F01 result

At frozen `T0=2026-07-20T00:00:00.000Z`, five current-window requests produce exactly 5 logical requests,
8 attempts, 3 successes, 2 failures, error rate 0.4, lexical-tie winner `authorization`, latency
`count=4/missing=1/average=275/p50=200/p95=500`, and tokens `600/300/120/150/900`. Twenty-four buckets are
returned and only indexes 0, 6, 12, 18 and 23 contain requests. Four previous-window rows produce 4 requests,
4 attempts, error rate 0.25 and latency average/p50/p95 `150/120/240`. The fixed four-session fixture yields
total 4 and active 2.

The expectations above are literal frozen values from DSH-F01, not values calculated by production code.
`DSH-U08-001/002/003` compares the entire result to them.

## Independent SQL path

`DSH-DB-003` recomputes request, success, failure and attempt counts, active token-correction leaves and
conversation total directly from raw SQL, before and after closing/reopening the store. Production aggregation
helpers are not imported by the oracle. Both passes are byte-equivalent.

The uncontended F06 run repeats independent raw SQL checks at scale:

| Source count | Expected | Domain result | Result |
|---|---:|---:|---|
| Logical requests | 100,000 | 100,000 | pass |
| Attempts | 300,000 | 300,000 | pass |
| Sessions | 10,000 | 10,000 | pass |
| Active input-token leaves | 16,499,851 | 16,499,851 | pass |
| Request fact rows | 100,000 | 100,000 | pass |
| Attempt count projected into facts | 300,000 | 300,000 | pass |

The raw values and booleans are retained under `reconciliation` in [performance.json](performance.json).
A real schema-v4 fixture independently proves migration backfill: its request fact is `failed`, duration
1,000 ms, one attempt, latest failure class `timeout`, and seven input tokens. The same test asserts every
production analytics index exists after v4-to-v5 migration and that the aggregate plan uses the covering
rollup index.
