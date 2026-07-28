# M11-T10 P1 — Trend bucket granularity observation

Task precondition: [M11-T10 §P1](../../tasks/M11-T10-dashboard-information-hierarchy.md).
Collected 2026-07-28 against both phase3 servers at commit `714ae34`.

**Outcome: hourly buckets are available. `timeframe: '1d'` resolves to 24 × 3600s on both
servers, so the chart renders 24 hourly buckets and the R2 degradation path is not taken.**
M08 is unchanged by this task.

## How it was collected

```text
npm run web:fixture      # phase3 fixture  http://127.0.0.1:4173
npm run web:product      # phase3 product  http://127.0.0.1:4174  (fixture=regular)

curl -s "http://127.0.0.1:4173/api/management/v1/dashboard?timeframe=1d"   # http 200
curl -s "http://127.0.0.1:4174/api/management/v1/dashboard?timeframe=1d"   # http 200
```

## Observed values

| | fixture (4173) | product (4174) |
| --- | --- | --- |
| `timeframe.bucketSeconds` | **3600** | **3600** |
| `timeframe.bucketCount` | **24** | **24** |
| `trends.requests.length` | **24** | **24** |
| `trends.tokens.length` | 24 | 24 |
| `trends.errorRate.length` | 24 | 24 |
| `trends.latency.length` | 24 | 24 |
| `observedAt` | `2026-07-18T09:41:22.000Z` | `2026-07-28T12:55:41.689Z` |
| `timeframe.from` → `to` | `2026-07-17T09:00:00Z` → `2026-07-18T09:00:00Z` | `2026-07-27T12:00:00Z` → `2026-07-28T12:00:00Z` |
| `requests.total` | 412 | 0 |
| `requests.quality` | `M08.operational-analytics` · authoritative · fresh | same |

Series length always equals `bucketCount`; the arrays are never short. Nulls appear
**inside** buckets (`{from, to, value: null}`), not as missing entries:

| non-null `value` count | fixture | product |
| --- | --- | --- |
| `trends.requests` | 24 / 24 | 24 / 24 (every value is `0`) |
| `trends.tokens` | 24 / 24 | 24 / 24 (every value is `0`) |
| `trends.errorRate` | 22 / 24 | **0 / 24** |
| `trends.latency` | 20 / 24 | **0 / 24** |

## Three consequences for batch 2

### C1 — The field is `timeframe.*`, not `window.*`

The task text and the evidence index both say "`window.bucketSeconds` / `window.bucketCount`".
That is the M08-internal name (`operational-analytics.mjs:128`). The Dashboard snapshot flattens
it onto `timeframe` (`src/management/domains/t02-dashboard.mjs:198-205`), so the client reads
`snapshot.timeframe.bucketSeconds`. The P2 selector `data-bucket-seconds` is fed from there.

### C2 — The last bucket is the last *complete* hour, not the current one

`src/observability/operational-analytics.mjs:169` floors the window end to a bucket boundary:

```js
const toMs = Math.floor(nowMs / spec.bucketMs) * spec.bucketMs;
const fromMs = toMs - spec.windowMs;
```

Both observations show it: fixture `observedAt` 09:41 with `to` 09:00, product `observedAt`
12:55 with `to` 12:00. The rightmost bar therefore trails wall-clock by 0–59 minutes and
**never** grows during a poll — a 5s poll only shifts the series when an hour boundary passes.
The axis must not be labelled "now"; the L3 sliding-series motion has an hourly cadence here,
not a per-poll one. Buckets are UTC-aligned and half-open, so the labels are UTC hours.

### C3 — The product server is an all-zero / all-null case, and it is the useful one

The product server has recorded no requests, so `trends.requests` is 24 zeros while
`trends.errorRate` and `trends.latency` are 24 nulls. This is the real "empty pool" shape the
spike never shows (evidence index: *"the spike always has data"*), and it distinguishes the two
renderings the task requires: **zero is a value and draws a baseline; null is unknown and must
leave a gap.** A chart that draws null as 0 would paint a flat 0% error line across a pool that
has never been measured. Product also reports:

```json
"unavailable": [
  { "field": "quota",       "reason": "no-quota-observations" },
  { "field": "projections", "reason": "prerequisites-unmet" }
]
```

so batch 3's per-account bullet bar must render its hatched unknown track from this same server.

## Status

P1 is resolved. The `draft` blocker in [`index.md`](index.md) is cleared; the R2 risk
("hourly buckets may be unavailable") did not materialise.
