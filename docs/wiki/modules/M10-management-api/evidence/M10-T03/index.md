# M10-T03 evidence — query facade implementation in progress

Date: 2026-07-17
Result: `in-progress`; owning query facades and handler adapters are implemented and focused-tested, while
canonical endpoint expansion, production composition, real HTTP integration, accounting reconciliation,
and independent M10-V01 verification remain open.

## Environment and commands

- macOS arm64; Node v24.18.0.
- `node --test --test-concurrency=1 test/m10-t03-query.test.mjs`: 4/4 passed.
- `npm run test:m05`: 9/9 passed.
- `npm run test:m06`: 9/9 passed.
- `npm run test:m09`: 40/40 passed.

## Implemented evidence

- M09 bounded row-snapshot primitives for request, session, and migration collections.
- Signed cursor pagination remains stable when later rows are inserted at the same timestamp.
- M08 request list/detail/attempt/timeline and bounded JSONL export omit raw account identities and content.
- M05 session list/detail omits upstream identity mappings and emits only pseudonymous bindings.
- M06 migration list/detail/history emits pseudonymous source/target accounts and preserves explicit context,
  ownership, recovery, and state fields.
- M10 handler adapters delegate to those owning query services; no handler uses `rawForVerification()` or
  recomputes retry, migration, session, or accounting policy.

All fixtures are deterministic synthetic local data. No real account, prompt, response, tool content,
credential, OAuth material, or filesystem secret is present.

## Open completion work

- Expand the canonical OpenAPI and generated client with detail, timeline, analytics, quota-history,
  recovery, and streamed-export operations.
- Compose the query services into the production management server and exercise them through real HTTP.
- Integrate the M07 owning accounting query facade and run large/concurrent/retention/export thresholds.
- Produce final HTTP, reconciliation, privacy, performance, cleanup, and M10-V01 evidence.

This packet does not claim M10-T03 is executed, verified, or accepted.
