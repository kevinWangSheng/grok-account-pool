# M10-T02 evidence — owning domain facade implementation in progress

Date: 2026-07-17
Result: `in-progress`; the owning domain facades and T02 handler adapter are implemented and focused-tested.
Canonical endpoint registration, production HTTP composition, the open persistence/transaction gaps below,
real HTTP verification, and independent M10-V01 acceptance remain open.

## Implemented evidence

- `AccountManagementService` produces stable opaque `acct-*` and `oauth-*` handles, bounded stable account
  snapshots/cursors, account detail, dashboard/pool summaries, controls, removal, OAuth start/status/launch,
  callback/cancel/reauthorize/refresh, and committed-state/audit correlation responses.
- Account control mutations delegate to M03 `AccountService`; scheduler explanations delegate to M04
  `SchedulerPolicy`; quota, usage, source quality, freshness, and capacity are read through M07-owned query
  logic; OAuth lifecycle operations delegate to M03/M04 owning services.
- T02 adapters export operation IDs for dashboard, pool, accounts, account detail/update/remove, authorization
  start/status/launch/completion/cancel, reauthorization, and refresh without modifying the shared registry.
- Focused synthetic tests cover exact account cardinalities 0/1/2/10/100, stable pagination, state and unknown
  quality behavior, CAS conflicts, idempotent replay, audit correlation, credential cleanup, OAuth callback and
  replay, cancel, reauthorization, refresh, and serialized privacy canaries.

## Commands and results

- `node --test test/m10-t02-domain.test.mjs test/m03-account-controls.test.mjs test/m03-oauth-lifecycle.test.mjs`:
  28/28 passed.
- `node --test test/m10-t03-accounting-query.test.mjs test/m10-t02-domain.test.mjs test/m10-t03-query.test.mjs`:
  12/12 passed, including the adjacent M07 accounting-query integration used by T02/T03.
- `npm run test:m10`: 25/25 passed.
- `npm run check`: exit 0.

All fixtures are deterministic local synthetic data. Serialized management responses were checked for raw
account UUIDs, upstream identity hashes, OAuth state/code challenge, transaction IDs, and credential canaries.
No real account, credential, prompt, response, or external OAuth callback was used.

## Open completion work

- Add the exported T02 operation IDs to the canonical contract and generated registry/client, compose the
  facade into the production management server, and exercise every row through real HTTP.
- The current M04 OAuth transaction schema has no `cancelled` state. The facade persists cancellation as the
  existing terminal `denied` state and retains the more precise `cancelled` management status in process; a
  schema/owner decision is required for restart-durable cancellation semantics.
- Credential-vault deletion starts its own storage transaction, so it cannot be nested in the M03 account
  removal transaction. The facade performs precondition/binding checks, invokes owning credential cleanup,
  then delegates the CAS/audit removal, but cross-owner atomicity requires a storage/owner transaction API.
- Run denial, expiry, dependency-degraded, high-cardinality/concurrent HTTP, cleanup, and privacy matrices and
  obtain M10-V01 acceptance.

No temporary server or external callback was created, so no external cleanup was required. This packet does
not claim M10-T02 is executed, verified, or accepted.
