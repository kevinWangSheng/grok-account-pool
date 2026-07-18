# M06-E01 — Replay and cross-account migration boundaries

Status: accepted — conditional real text portability; unsafe and unknown cells remain fail-closed
Module: M06
Requirements: M06-R01, M06-R02, M06-R03, M06-R04, M06-R05, M06-R06, M06-R07, M06-R08
Depends on: M02-E02; M05-E01; M07-E01; two authorized real accounts; programmable mock upstream
Verified by: M13-V01
Evidence harness: [accepted M13-T01 evidence](../../M13-testing-release/evidence/M13-T01/index.md)

## Question

For each failure and output boundary, can the same turn be retried or reconstructed on another account
without duplicated output, tool calls, external side effects, or missing context?

## Execution procedure

1. Build the matrix of failure class by before-request, before-headers, before-first-content, partial-text,
   tool-event, and terminal-event boundaries.
2. Inject every safely reproducible cell with a mock upstream and record client-visible output and effects.
3. Test account-A conversation access and reconstruction on account B using the context classifications
   accepted by M05-E01.
4. Exercise text-only and tool-bearing turns separately.
5. Interrupt migration at proposed, reconstructing, ready, and commit boundaries and test recovery.
6. Repeat the externally dependent ownership/exhaustion cases with real accounts where safe.

## Verification cases

- No-output replay occurs only with complete context and an idempotent/replay-safe turn.
- Partial client-visible output is never silently replayed.
- A tool or side-effect boundary prevents automatic duplication.
- Source binding remains truthful after failed migration.
- Attempt bounds prevent loops across exhausted or unavailable accounts.
- Every outcome has a durable audit state and recoverable/terminal client result.

## Outcome rules

Each matrix cell is `automatic`, `conditional`, `manual-action`, `terminal`, or `inconclusive` with evidence.
No cell defaults to automatic retry.

## Required evidence

Boundary matrix, failure-injection traces, client-output comparison, side-effect counters, transaction crash
results, real-account ownership/exhaustion report, and `evidence/M06-E01/index.md`.

## Cleanup and rollback

Stop fault injectors, clear temporary bindings and reconstructed conversations, and verify test accounts
return to their pre-run eligibility state.

## Result update

Accept the migration eligibility and state contracts; create M06 implementation tasks and cross-module
M04/M05/M07/M08/M09 integration requirements.

## Completion condition

Every required failure/output cell has an accepted outcome and no automatic behavior lacks replay-safety
and side-effect evidence.
