# M05-T01 — Durable session recovery and event linkage

Status: executed
Module: M05
Requirements: M05-R07, M05-R08
Depends on: M05-T02 accepted; M09 transaction/schema contract; M07 accounting event contract; M08 request identity contract
Verified by: M05-V01

## What to build

Persist accepted logical conversation, binding, turn, context, usage-link, and migration-link state so that
service restart and crash recovery expose one truthful session history.

## Scope

Included: persistence-facing domain operations, restart recovery, partial-commit handling, usage and
migration references. Excluded: choosing or migrating accounts and usage aggregation logic.

## Expected behavior

- Accepted bindings and completed turns survive clean restart.
- Interrupted writes recover to a defined prior or recoverable state.
- Recovery never marks a partial streamed turn completed.
- Usage and migration links are idempotent and traceable to request attempts.
- Cleanup and retention preserve referential and audit requirements.

## How to verify

Run lifecycle cases against isolated durable state; terminate the process at each transaction boundary;
restart and compare recovered state with the expected state table.

## Verification cases

- Clean restart, crash before commit, crash after commit, and repeated recovery.
- Duplicate usage/migration events.
- Missing or corrupt referenced event.
- Concurrent turn and cleanup operations.
- Retention without prompt or response body storage.

## Required evidence

Crash matrix, recovered-state snapshots, idempotency tests, integrity-check output, and
`evidence/M05-T01/index.md`.

## Cleanup and rollback

Remove temporary databases and crash fixtures after evidence generation.

## Result update

Update M05 coverage and M09/M07/M08 integration tasks after acceptance.

## Completion condition

All lifecycle and crash boundaries recover to the accepted state with complete traceable event linkage.
