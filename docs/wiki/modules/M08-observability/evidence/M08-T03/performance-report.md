# F06 performance result

The final run was started only after checking that no other repository `node --test` or M08 measurement
process was running. It uses five warmups followed by twenty samples per timeframe. Before every warmup and
sample, the fixture performs one authoritative `admitted` to `running` request transition. That transition
advances the store mutation counter and forces an aggregate-cache miss while retaining warm SQLite/OS pages.

| Timeframe | Forced-miss p95 | Maximum | Bound | Result |
|---|---:|---:|---:|---|
| 1d | 12.357 ms | 13.547 ms | 250 ms | pass |
| 7d | 46.415 ms | 86.767 ms | 250 ms | pass |
| 30d | 83.475 ms | 85.770 ms | 250 ms | pass |

Worst normative p95 is 83.475 ms. Seventy-five forced invalidations cover all three timeframes' five
warmups and twenty measured samples. The threshold was not changed.

Unchanged aggregate-cache hits are reported separately and are not used to pass the gate: p95 is 0.748 ms
(1d), 0.817 ms (7d), and 0.708 ms (30d). Five fresh query-instance samples, still using the warm database,
have p95 12.260 ms, 47.438 ms, and 72.695 ms. This separation makes the measured path explicit and avoids
presenting a no-op cache hit as normal ingestion behavior.

The production request-window query scans one covering request-fact index; latency, error-class and session
queries use their focused fact indexes. The top-error query is bounded to one row. The 30-day recomputation
profile reports p95 132.760 ms for the isolated request-window stage, 6.370 ms for p95-rank lookup, 5.396 ms
for bounded top error and 1.394 ms for session counts. Stage profiling is diagnostic and was run after the
normative gate; the complete end-to-end samples above control the gate.

Process RSS after seeding was 65,404,928 bytes and after measurement was 77,283,328 bytes; JS heap used moved
from 17,856,368 to 18,080,368 bytes. The database is 467,120,128 bytes and seeding took 45,230.8 ms. Raw
samples, environment, plans, reconciliation and memory readings are retained in
[performance.json](performance.json).
