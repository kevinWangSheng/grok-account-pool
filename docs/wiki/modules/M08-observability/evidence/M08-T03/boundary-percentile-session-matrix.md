# Boundary, percentile and session matrix

| Area | Executed cases | Observed result |
|---|---|---|
| Cardinality | 0, 1, 2, 100, 10,000 and 100,000 requests | Known-zero/null semantics and source equality preserved |
| Window edges | exactly `from`, exactly `to`, `to-1ms` | `from` and `to-1ms` included; `to` excluded |
| UTC calendar | 1d/7d/30d, PDT input normalized to UTC, leap day | Fixed bucket count/order; no local-DST shift |
| Request lifecycle | admitted, running, cancelled, retry, migrated attempt, late terminal | Logical count stable; attempt and terminal rules preserved |
| Clock skew | terminal completion before receipt | Duration excluded and incremented in `missingCount` |
| Terminal denominator | none, all success, all failure | `null`, 0 and 1 error rates respectively |
| Error ties | timeout and authorization tied | Lexical `authorization` wins |
| Nearest rank | 1, 2, 3, 5 and 25 values | value at one-based `ceil(p*N)` for p50/p95 |
| Missing duration | no terminal; terminal with only missing duration | latency `null`; then count 0/missing 1 with null numeric values |
| Sessions | active, draining, migration-pending, released, admitted/running/completed turn | Only fixed accepted binding/turn states count |
| Session TTL | exactly start, before start, exactly `snapshotAt` | start included; expired and upper bound excluded |
| Restart | close/reopen over same isolated database | Session and aggregate result unchanged |
| Retention depth | earliest source reaches/does not reach prior window | `canCompare` true/false without invented history |

The aggregate-cache TTL-crossing test advances the clock by ten seconds without a write and proves active
membership is recomputed even when request aggregates remain cached.
