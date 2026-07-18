# M03-T01 — Arbitrary-count account model and lifecycle controls

Status: accepted
Module: M03
Requirements: M03-R02, M03-R06
Depends on: controlled M03-E01 account-state model; executed M09-T01 persistence contract; reviewed M05
binding-control and M08 administrative-audit contracts
Verified by: M03-V01

## What to build

Implement the account collection and enable, disable, drain, remove, label, priority, and weight state
transitions without fixed account slots, including validation, session effects, and audit events.

## Scope

Included: domain model, transition service, arbitrary-count behavior, lifecycle events, and integration
contracts. Excluded: scheduler selection algorithm and management UI.

## Expected behavior

- Zero accounts is a valid configured state and produces explicit no-eligible-account behavior downstream.
- Adding and operating accounts does not introduce two-account branches or fixed schema columns.
- Disable prevents new selection according to the accepted contract; drain preserves or resolves existing
  bindings according to the accepted M05/M06 contract.
- Remove handles credentials, caches, bindings, usage references, and audit history according to accepted
  retention rules.
- Invalid transitions fail atomically with typed errors.

## How to verify

Use isolated persistence and account sets of 0, 1, 2, 10, and 100 simulated accounts. Exercise every
transition from every allowed/disallowed source state, including concurrent updates and restart.

## Verification cases

- Account count and ordering never determine identity.
- Priority/weight validation covers missing, boundary, and invalid values.
- Concurrent conflicting operations have one durable outcome.
- Drain/disable/remove effects agree with session and migration contracts.
- Audit events contain no credentials.

## Required evidence

Transition-matrix tests, account-count matrix, concurrency/restart output, redacted audit samples, and
`evidence/M03-T01/index.md`.

## Cleanup and rollback

Use temporary stores and remove them after verification. Real credentials are not required.

## Result update

Update M03 coverage, dependent M04/M10 tasks, and progress state after verification and acceptance.

## Completion condition

Every lifecycle control passes its transition and arbitrary-count matrices with accepted downstream effects.

## Accepted result

Accepted on 2026-07-17 by M03-V01. Arbitrary 0/1/2/10/100 account sets, every administrative transition,
metadata bounds, binding-safe drain/disable/remove, CAS conflicts, exact idempotency, pseudonymous immutable
audits, invalid rollback, and restart pass. See [M03-T01 evidence](../evidence/M03-T01/index.md).
