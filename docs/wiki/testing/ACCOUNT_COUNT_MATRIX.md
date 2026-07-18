# Account-count verification matrix

Account counts are fixtures used to test the arbitrary-count product model; they are not product limits.

| Count | Fixture | Required behavior | Planned verifier | Status |
|---:|---|---|---|---|
| 0 | simulated | valid empty pool and explicit no-eligible-account result | M03-V01 / M01-V01 | accepted locally |
| 1 | simulated and real where external behavior matters | all lifecycle and single-account flows | M03-V01 / M13-V01 | local accepted; retained real account smoke exists |
| 2 | simulated and real for cross-account behavior | affinity, isolation, ownership, migration | M04-V01 / M05-V02 / M06-V01 | scheduler/isolation accepted synthetically; bidirectional real D04 text continuation accepted conditionally |
| 10 | simulated | scheduling/account operations without fixed slots | M03-V01 / M01-V01 | accepted locally |
| 100 | simulated | schema, API, iteration, concurrency, and resource behavior without fixed slots | M03-V01 / M04-V01 | accepted locally |
| 1,000 | deterministic harness plus real assembled durable management fixture | M10/M11 list, pagination, browser, and asset/resource behavior without becoming a product limit; paired with 10,000 requests, 1,000 sessions, and 10,000 events | M13-T04 / M13-V05 | real assembled count/cursor/DOM/live/latency automation passed; human M11 gate pending |
| 10,000 | simulated scheduler/performance fixture | selection latency and arbitrary-count policy | M04-V01 | accepted; p99 4.537709 ms versus 50 ms |

Large-count results remain test scales rather than product limits.
