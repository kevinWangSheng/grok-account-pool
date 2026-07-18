# M03-V01 — Account model and lifecycle-control verification

Status: accepted
Module: M03
Requirements: M03-R02, M03-R06, M13-R03, M13-R05
Depends on: M03-T01 executed; accepted M05 binding and M08 audit contracts

## What to verify

Independently verify that account identity and lifecycle controls work for arbitrary account counts,
concurrent changes, restart, invalid transitions, binding effects, and credential-free audit records.

## Verification procedure

1. Run `npm run test:m03 -- --account-counts=0,1,2,10,100` in a new temporary store.
2. Run the complete state-transition table, including every invalid source/target pair.
3. Run conflicting enable/disable/drain/remove operations with controlled concurrency.
4. Restart after each committed operation and compare durable state and emitted audit events.
5. Inject binding and audit consumers to verify accepted cross-module effects.
6. Run `npm run evidence:check` on the resulting evidence bundle.

## Verification cases

- No schema, identity, branch, or ordering assumes exactly two accounts.
- Zero-account and no-eligible-account states are explicit.
- Concurrent mutations produce one atomic result and one coherent audit sequence.
- Drain, disable, and remove have the accepted effects on existing and new bindings.
- Invalid priority/weight/state inputs do not partially mutate durable state.
- Evidence and audits contain no credential material.

## Required evidence

Account-count report, transition matrix, concurrency and restart output, audit samples, coverage report,
redaction report, and `evidence/M03-V01/index.md`.

## Cleanup and rollback

Remove temporary stores and synthetic accounts. Do not use real credentials.

## Result update

Mark M03-T01 verified or return it to in-progress with exact failed cases. Update M03 requirement coverage.

## Completion condition

Every declared account count and lifecycle transition passes independently, including concurrency,
persistence, integration effects, and redaction.

## Accepted result

Accepted on 2026-07-17. A separately authored expected state machine reproduced all 16 administrative
transition cells plus cardinality, metadata, binding gate, CAS, idempotency, audit, privacy, and restart
cases. See [M03-V01 evidence](../evidence/M03-V01/index.md).
