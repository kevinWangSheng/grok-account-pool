# M13-T01 — Evidence harness and planning matrices

Status: accepted
Module: M13
Requirements: M13-R01, M13-R02, M13-R03, M13-R04, M13-R05, M13-R06
Depends on: accepted task evidence contract in EXECUTION.md
Verified by: M13-V02

## What to build

Create the reusable evidence index format, environment/version recorder, redaction check, programmable mock
upstream foundation, requirement-coverage report, compatibility matrix, account-count matrix, and
failure-injection catalog used by the first discovery packet and later implementation tasks.

## Scope

Included: deterministic local fixtures and reporting structure. Excluded: implementing M02–M07 product
behavior or claiming mock behavior as real upstream evidence.

## Expected behavior

- A task can create an isolated evidence bundle with commands, environment, artifacts, redactions, result,
  and conclusion.
- Mock responses can control headers, SSE chunks, delay, disconnect, malformed events, and status/body.
- Coverage reporting detects a requirement without an owning task or verification reference.
- Matrices distinguish simulated, real, supported, conditional, unsupported, and inconclusive results.
- Secret-pattern checks fail the evidence build before credential-bearing output is retained.

## How to verify

Run the harness against a synthetic successful stream and representative failures. Seed intentional secret
values and missing coverage to prove rejection. Re-run in a clean temporary directory.

Commands:

```sh
npm run test:m13
npm run evidence:check
```

## Verification cases

- Successful and failed SSE fixtures are deterministic.
- Cancellation and partial-output boundaries can be selected.
- Secret-bearing evidence is rejected.
- Missing requirement coverage produces a failing report.
- Account sets of 0, 1, 2, 10, and 100 can be represented without fixed slots.
- The same input produces stable redacted structural output.

## Required evidence

Automated test output, sample sanitized evidence bundle, fixture catalog, matrices, coverage report, and
`evidence/M13-T01/index.md`.

## Cleanup and rollback

Use temporary fixture state and remove it after tests. Never use production credentials in harness tests.

## Result update

Link the accepted harness from all discovery tasks and update the M13 coverage table.

## Completion condition

M13-V01 can execute all first-packet experiments with reproducible, redacted, attributable evidence and
automated coverage checks.

## Accepted result

Implemented and independently verified on 2026-07-17. Evidence: [M13-T01](../evidence/M13-T01/index.md)
and [M13-V02](../evidence/M13-V02/index.md).
