# M13-V02 — Evidence harness verification

Status: accepted
Module: M13
Requirements: M13-R01, M13-R02, M13-R03, M13-R04, M13-R05, M13-R06
Depends on: M13-T01 executed

## What to verify

Independently verify that the evidence bundle, environment capture, redaction scanner, requirement coverage
report, matrices, and programmable mock upstream are deterministic and capable of rejecting bad evidence.

## Verification procedure

1. Run `npm run test:m13` twice in clean temporary directories.
2. Run `npm run evidence:check` on the real planning tree.
3. Seed a temporary task set with an undefined requirement, missing `Verified by`, and broken verifier ID;
   confirm coverage fails all three.
4. Seed evidence with representative bearer tokens, OAuth codes, refresh tokens, cookies, and private-key
   markers; confirm redaction validation fails without printing the secret values.
5. Exercise mock SSE success, selected status/body, delay with abort, malformed event, partial output, and
   abrupt disconnect scenarios.
6. Compare two sanitized bundle outputs after removing declared volatile fields.

## Verification cases

- Clean planning coverage passes and each injected coverage defect fails.
- Clean evidence passes and each secret class fails without echoing its value.
- Evidence files are mode `0600` and their directory is `0700`.
- Mock scenarios are deterministic, selectable, isolated, and cleanly stopped.
- Account matrices represent 0, 1, 2, 10, and 100 without fixed account fields.
- Compatibility and failure catalogs contain required metadata and boundary classes.

## Required evidence

Two test outputs, positive and negative coverage reports, redaction-class report, mock-scenario report,
permission checks, determinism comparison, and `evidence/M13-V02/index.md`.

## Cleanup and rollback

Remove temporary seeded tasks, evidence, servers, and ports. Preserve only sanitized verifier output.

## Result update

Mark M13-T01 verified or return it to in-progress. Link the accepted harness contract from discovery tasks.

## Completion condition

All positive cases pass, all seeded defects fail for the intended reason, no secret is echoed, and the
harness can support M13-V01 reproducibly.

## Accepted result

Passed on 2026-07-17. Two clean temporary-root runs passed 10/10 cases each; planning coverage passed for
48 requirements and 16 tasks; all seeded coverage and secret defects failed for the intended reasons.
Evidence: [M13-V02](../evidence/M13-V02/index.md).
