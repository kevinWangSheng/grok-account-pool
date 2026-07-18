# M01-T02 — Assembled streaming request gateway

Status: executed
Module: M01
Requirements: M01-R04, M01-R05, M01-R06, M01-R09
Depends on: M01-T01; accepted D01, D05, D09; M02-T01/T02/T03; M03-T02; M04-T02; M05-T02; M05-T01; M06-T01; M07-T01; M08-T01; M09-T01
Verified by: M01-V01, M13-V04

## What to build

Implement the production HTTP request pipeline that correlates and composes protocol adaptation, token
access, session state, account selection, upstream streaming, recovery decisions, usage, events, and
durable state.

## Scope

Included: assembled model-request admission, routing, streaming, module orchestration, and typed outcomes.
Excluded: management API/UI endpoints and redefining any dependent module's business policy.

## Expected behavior

- Enforce accepted limits/timeouts, assign request/attempt identities, and preserve streaming/backpressure.
- Perform each cross-module transition in the required order and transaction boundary.
- Return typed, compatible, redacted outcomes for no account, overload, compatibility, upstream, recovery,
  persistence, cancellation, and shutdown conditions.
- Never bypass affinity, replay safety, accounting idempotency, or observability invariants.

## How to verify

Run real HTTP clients against the assembled M01–M09 service and programmable upstream for every accepted
flow, failure boundary, cancellation point, account count, restart point, and concurrent assignment case.

## Verification cases

- New/continue/resume/fork/tool flows preserve the accepted wire contract.
- Queue/body/header/request/idle/shutdown limits fail at their declared boundaries.
- Slow clients/upstream apply bounded backpressure without event reordering or leaked work.
- Correlation and durable attempt state remain complete across retry, migration, disconnect, and crash.
- No client-visible output is replayed and no prompt/response content is retained by default.

## Required evidence

Wire comparisons, stream timing/backpressure output, failure matrix, state/event correlation report,
resource-cleanup report, and `evidence/M01-T02/index.md`.

## Cleanup and rollback

Use isolated stores/accounts/upstream and remove all temporary state and processes.

## Result update

Update M01 completion coverage and the Phase 2 assembled acceptance packet.

## Completion condition

The complete gateway matrix passes M01-V01 and is accepted as an M13-V04 input.
