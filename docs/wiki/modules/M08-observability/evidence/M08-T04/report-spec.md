# M08-T04 metric, range and grouping specification

Contract: `grok-pool-historical-report/v1` (`src/observability/report-analytics.mjs`).
Every request, error-rate, latency and token figure delegates to the single M08-T03 aggregation
definition (`OperationalAnalyticsQuery.aggregateWindow`), so Reports and Dashboard return identical
values for the same observation boundary and bucket. T04 adds range parsing, comparison, partial-bucket
flags, distributions, active-account count and coverage; it redefines no M08-T03 formula.

## Range and bucket semantics

| Input | Rule | Edge behavior |
|---|---|---|
| `preset` | `1d`/`7d`/`30d` reuse `operationalTimeframes` exactly (UTC, half-open `[from,to)`, window end = start of the bucket containing `now`) | explicit `from`/`to`/`bucket` with a preset is a typed `report-input-conflict` error |
| custom `from`/`to` | any ISO timestamp (UTC-normalized via `Date.parse`, offset forms accepted), `from < to`, width <= 366 days | invalid/inverted -> `report-range-invalid`; too wide -> `report-range-too-wide` |
| `bucket` | `hour` (3600 s, range <= 31 days) or `day` (86400 s); default `hour` when range <= 2 days else `day` | invalid mode or hour beyond 31 days -> `report-bucket-invalid` |
| buckets | UTC-aligned; every bucket returned including zero-activity buckets; first/last bucket flagged `partial: true` when the range cuts into its UTC boundary | half-open `[from,to)`: a row exactly at `from` is included, exactly at `to` excluded |
| `timezone` | always `UTC` | local/offset timestamps normalize to canonical UTC |
| `comparison` | immediately preceding equal-length range `[from-width, from)` | `canCompare=false` and `previous=null` unless retained request history reaches the previous range start |
| `coverage` | `earliestRetainedAt`, `truncated` (earliest > from), `coveredFrom` | retention truncation is explicit, never silently narrowed |

## Summary metrics (shared with M08-T03)

- `requests.total/success/failed/cancelled`: logical request rows once; attempts never inflate requests.
- `requests.errorRate`: `failed / (success + failed)`; `null` when the terminal denominator is zero.
- `requests.attempts`: attempts attributed to their logical request's bucket.
- `topError`: last non-null attempt failure class per failed request, count desc then lexical.
- `latency`: terminal durations; missing/clock-skewed durations excluded and counted; nearest-rank p50/p95.
- `tokens`: active correction leaves per input/output/reasoning/cached/total; unobserved category = known
  zero; observed-only-unknown = `null`.
- `accountsActive.count`: distinct accounts that served at least one attempt on a request received in the
  range (definition returned in the result).
- `cost`: `null` — no accepted provider cost source exists (M07); never inferred from token counts.
- `series`: per-bucket `from/to/partial/requests/attempts/success/failed/cancelled/errorRate`.

## Distributions

| Dimension | Source | Metric denominator | Unattributed row |
|---|---|---|---|
| `byAccount` | `requests LEFT JOIN attempts`, distinct request per account | request-account attributions (a retried/migrated request counts once per serving account) | requests without any account-attributed attempt |
| `byModel` | active `usage_observations` correction leaves joined to requests in range | logical requests with an active usage leaf per observed model | requests without an active usage leaf or whose leaves carry no model observation |
| `bySession` | `requests JOIN turns` by `conversation_id` | logical requests per session | not applicable (turn linkage is mandatory) |
| `byRouteClass` | `requests.route_class` | logical requests per route class | not applicable (column is NOT NULL) |

- `share = row.requests / denominator`; shares use each distribution's own metric denominator.
- Row sets are bounded to `maxDistributionRows` (100) sorted by requests desc then key asc; the remainder
  folds into `other` with `truncated: true` and `groups` reporting full cardinality.
- Account keys are keyed pseudonyms (`acct-*`); raw account ids never appear.

## Source quality and consistency

- One `report()` call executes inside one SQLite read snapshot (`store.readSnapshot`); `snapshotAt` is the
  fixed evaluation time. Concurrent uncommitted writes are invisible; every section of one result agrees
  with one snapshot boundary.
- `sourceQuality` names each figure's durable source and its unknown semantics (see result object).
