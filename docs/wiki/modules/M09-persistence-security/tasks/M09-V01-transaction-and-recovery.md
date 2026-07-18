# M09-V01 — Transaction and recovery verification

Status: accepted
Module: M09
Requirements: M09-R01–R03, M09-R06, M09-R08, M09-R10
Depends on: M09-T01 and M09-T03 executed; executable M03–M08 state transitions

## What to verify

Independently challenge schema completeness, constraints, idempotency, concurrent writers, lock loss,
migration, corruption, and crash recovery at every named Phase 2 transaction boundary.

## Verification procedure

Use separately generated stores, adversarial transaction schedules, two processes, forced kills, byte-level
corruption, and unsupported schemas; compare every recovered invariant with an independent expected model.

## Verification cases

Cover schema relations/constraints, bounds, idempotency, conflicting writers, lock loss, every transaction
and migration crash point, corruption class, unsupported schema, restart, and secret repository separation.

## Required evidence

Invariant model, transaction histories, state diffs, corruption/rejection results, commands, and
`evidence/M09-V01/index.md`.

## Cleanup and rollback

Remove all stores, locks, and processes.

## Result update

Update M09 plan and Phase 2 coverage.

## Completion condition

Every invariant is reproduced and no interruption invents, loses, or exposes state contrary to contract.
