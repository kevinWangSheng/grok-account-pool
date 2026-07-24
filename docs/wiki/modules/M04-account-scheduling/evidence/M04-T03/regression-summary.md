# Node regression after M04-T03

Executed from the repository root on 2026-07-21, macOS 26.1, Node.js v24.18.0.

| Command | Pass | Fail |
|---|---:|---:|
| `node --test --test-concurrency=1 test/m04-pool-policy.test.mjs` | 23 | 0 |
| Focused `M04/M01/M09` command recorded in `index.md` | 85 | 0 |
| `npm test` (initial candidate, before envelope repair) | 340 | 0 |

For the repaired candidate, `npm run check`, `npm run evidence:check` (132 requirements, 95 tasks, zero
coverage errors and zero secret findings), and `git diff --check` passed. A post-envelope full-suite result is
not claimed here.

Schema-v5 compatibility changes exercised by the regression:

- `src/runtime/config.mjs`, `test/m01-gateway*.test.mjs`, `test/m01-runtime.test.mjs`,
  `test/m10-transport.test.mjs`, `test/m10-v01-management-api.test.mjs`,
  `scripts/phase3-product-server.mjs`: schema version 4 → 5.
- `test/m09-maintenance.test.mjs`: v2/v3 downgrade fixtures also drop the pool policy and scheduler
  decision-envelope tables/triggers; migrated-table assertions include `scheduler_decision_envelopes` and
  pool_policy_versions/pool_policy_activations/pool_policy_state;
  `toVersion` asserted against `currentSchemaVersion`.
