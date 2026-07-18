# M05-V02 evidence — Conversation lifecycle and affinity state

Result: accepted on 2026-07-18.

## Commands and results

- `npm run test:m05`: 9/9 passed.
- `GROK_POOL_REAL_D04=1 npm run m05:d04:real`: six real Grok CLI 0.2.93 flows passed,
  including bidirectional cross-account continuation.
- `npm run evidence:check`: passed after the evidence update.

The independent lifecycle model reproduced new, continue, resume, fork, completion, collision,
concurrency, duplicate, rollback, restart, usage-link, and migration-link behavior. The real D04 matrix
accepted cumulative uncompressed text wrapper flows as conditionally portable in both account directions.
Tool/compaction portability remains explicitly unknown and fail-closed rather than represented as a
supported automatic migration contract.

No prompt, response, credential, email, or raw account identifier is stored in this evidence bundle.
