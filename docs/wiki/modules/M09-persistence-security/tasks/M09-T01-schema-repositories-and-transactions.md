# M09-T01 — Schema, repositories, and transactions

Status: executed
Module: M09
Requirements: M09-R01, M09-R02, M09-R03, M09-R10
Depends on: reviewed M01–M09 domain-state drafts and DOMAIN_SCHEMA_CONTRACT; accepted D02/D07 fields;
explicit unknown representation for unresolved D04/D08 behavior
Verified by: M09-V01

## What to build

Implement the versioned schema and bounded repositories for all M01–M09 state, explicit transaction and
idempotency operations, constraints, compare-and-set/locking behavior, and one authoritative writer.

## Scope

Included: versioned Phase 2 schema, bounded repositories, transactions, constraints, idempotency, locks,
and single-writer enforcement. Excluded: credential values and module business policy.

## Expected behavior

Exercise empty and arbitrary-count stores, every state relation, duplicate idempotency keys, conflicting
writes, referential failures, pagination bounds, restart, process contention, lock loss, and injected failure
at each transaction boundary. General repositories never expose credential material.

## How to verify

Run repository contracts, concurrent transaction schedules, multi-process lock tests, restart, and injected
failures against isolated real database files.

## Verification cases

Cover empty/populated and arbitrary-count stores, every relation/constraint, duplicate keys, conflicts,
bounds, writer contention/loss, crash at each transaction point, restart, and generic secret access denial.

## Required evidence

Schema/relationship map, repository contract suite, transaction histories, contention/lock output,
crash-point matrix, secret scan, and `evidence/M09-T01/index.md`.

## Cleanup and rollback

Use isolated databases/data directories; terminate child processes and remove locks/state.

## Result update

Update M09 schema decisions and dependent interfaces. Complete when M09-V01 accepts consistency,
idempotency, bounds, contention, restart, and secret-separation behavior.

## Completion condition

M09-V01 accepts consistency, idempotency, bounds, contention, restart, and secret separation.

## Executed result

Implemented on 2026-07-17 using the reviewed full Phase 2 domain schema with explicit unknown D04/D08
fields. Fifteen focused cases pass schema, 0/1/2/10/100 rows, bounded repositories, constraints, semantic
idempotency, CAS, real process contention, six injected rollbacks, six SIGKILL recovery points, restart,
audit immutability, and content/credential exclusion. See [M09-T01 evidence](../evidence/M09-T01/index.md).
M09-V01 remains gated on M09-T03 as declared.
