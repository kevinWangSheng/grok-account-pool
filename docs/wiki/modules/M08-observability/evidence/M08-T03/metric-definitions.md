# Metric definitions and sources

| Result field | Definition | Durable source | Unknown/edge behavior |
|---|---|---|---|
| `window` / `buckets` | UTC-aligned `1d`/hour, `7d`/6-hour, `30d`/day half-open `[from,to)` buckets | rebuildable `request_operational_facts.received_at`; `requests` remains authoritative | Every bucket is returned; empty rates are `null` |
| `requests.total` | Logical request rows observed in the window | one fact row per authoritative `requests` row | Attempts never inflate the count |
| `requests.success/failed/cancelled` | Normalized terminal request states | request fact maintained from `requests.state` | Nonterminal rows remain only in total |
| `requests.errorRate` | `failed / (success + failed)` | terminal request states | `null` when the denominator is zero; cancellation is not failure |
| `requests.attempts` | Attempts attributed to each logical request's observation bucket | fact count maintained from authoritative `attempts.request_id` | Retries and migrations add attempts only |
| `requests.lastHour` | Logical requests in the final aligned hour of the selected window | `requests.received_at` | Known zero when empty |
| `topError` | Last non-null attempt failure class of each failed logical request, count descending then lexical class | bounded `LIMIT 1` query over request facts maintained from attempts | `null` when no failed request has a class |
| `latency` | Terminal request `completed_at - received_at` in integer milliseconds | request fact maintained from `requests` | Incomplete or negative clock-skew durations are excluded and counted in `missingCount`; nearest-rank p50/p95 |
| `tokens` | Active correction leaves per input/output/reasoning/cached/total category | fact totals/known counts maintained from authoritative `usage_observations` leaves | Unobserved category is known zero; observed-only-unknown is `null` |
| `sessions.total` | Durable conversation rows in the snapshot | one `session_operational_facts` row per authoritative conversation | Known zero when empty |
| `sessions.active` | Active/draining binding or admitted/running turn whose latest activity is in `[snapshotAt-1800s,snapshotAt)` | session fact maintained from `conversations`, `bindings`, `turns` | TTL and state lists are returned in the result |
| `comparison` | Immediately preceding equal-length window | same sources | `canCompare=false` and `previous=null` unless retained request history reaches its start |

All current and previous aggregates execute inside one SQLite read transaction. `snapshotAt` is the fixed
evaluation time, not an inferred upstream observation time. Facts are transactionally maintained,
rebuildable projections; raw request, attempt, usage, conversation, binding and turn tables remain the
authoritative ledgers. The v4-to-v5 migration backfills the projections from those ledgers.
