# Commands and execution results

Executed from `/Users/shenghuikevin/dev/AI/grok-account-pool` on 2026-07-21.

| Command | Result |
|---|---|
| `node scripts/m08-t03-measure.mjs --output docs/wiki/modules/M08-observability/evidence/M08-T03/performance.json` | pass; uncontended F06 with 75 forced cache invalidations; 100 accounts / 100,000 requests / 300,000 attempts / 10,000 sessions; forced-miss worst p95 83.475 ms; reconciliation and negative control pass |
| `npm run check` | pass; syntax check for `pool.mjs`, `src/**/*.mjs`, `scripts/**/*.mjs` |
| `npm run test:m08` | pass; 42/42, including forced-miss scale smoke, correction-chain facts, bounded top error and missing-index control |
| `npm run test:m09` | pass; 41/41, including real v4-to-v5 fact/index migration |
| `npm test` | pass; 351/351 |
| `npm run evidence:check` | pass; 132 requirements, 95 tasks, 0 coverage errors, 0 secret findings |
| `git diff --check && git diff --cached --check` | pass; no whitespace errors in working or staged changes |

The measurement and tests create isolated temporary directories and close raw/store connections in cleanup
hooks or `finally`. The measurement removes its mode-0700 database directory after emitting the sanitized
JSON report. No service, port, child process or temporary M08 data remains.
