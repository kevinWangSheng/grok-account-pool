# M05-V01 — Durable session and crash-recovery verification

Status: accepted
Module: M05
Requirements: M05-R07, M05-R08, M13-R04, M13-R05
Depends on: M05-T01 executed; M05-V02 accepted; accepted M07, M08, and M09 contracts

## What to verify

Independently verify durable session identity, binding recovery, turn-state truth, event linkage,
idempotency, and integrity at every clean restart and injected crash boundary.

## Verification procedure

1. Run `npm run test:m05` against new temporary databases created by the focused suites.
2. Terminate the process before transaction start, before commit, immediately after commit, and during
   recovery for binding, turn, usage-link, and migration-link operations.
3. Restart twice after every boundary and compare the recovered state with the accepted state table.
4. Replay duplicate and out-of-order usage/migration events.
5. Inject missing and corrupt referenced events and run integrity diagnostics.
6. Run `npm run evidence:check` on the resulting evidence bundle.

## Verification cases

- Accepted bindings and completed turns survive restart.
- Partial streamed turns never become completed after recovery.
- Repeated recovery and duplicate event ingestion are idempotent.
- Missing/corrupt references are diagnosed without inventing history.
- Cleanup and retention preserve required references without retaining content bodies by default.

## Required evidence

Crash/recovery matrix, state snapshots, idempotency output, integrity diagnostics, redaction report, and
`evidence/M05-V01/index.md`.

## Cleanup and rollback

Remove temporary databases, process fixtures, and raw crash dumps after sanitized evidence is produced.

## Result update

Mark M05-T01 verified or return it to in-progress with exact failed boundaries. Update M05 coverage and
dependent M09 integration work.

## Completion condition

Every transaction and recovery boundary produces the accepted durable state on repeated independent runs.
