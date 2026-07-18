# M02-V01 — Production protocol adapter verification

Status: accepted
Module: M02
Requirements: M02-R01–R11
Depends on: M02-T01, M02-T02, and M02-T03 executed; M02-E03/E04/E05 accepted; reviewed M01/M05/M08 interfaces and compatibility rows

## What to verify

Independently compare the assembled M02 production integration with accepted direct behavior and challenge
forwarding, non-stream and streaming transport, backpressure, cancellation, client/conversation identity,
errors, usage, version handling, normalized signals, resource cleanup, and redaction.

## Verification procedure

Use separately authored fixtures plus the sanitized accepted trace structure, including negative identity,
field, stream, usage, and unknown-version cases. Compare direct/proxied wire behavior and normalized
events; reproduce E04/E05 thresholds and repeat required policy-compliant real cases.

## Verification cases

Cover all supported flows, auxiliary calls, forwarding fields, non-stream framing, stream boundaries,
backpressure, cancellation/disconnect, malformed/errors, usage quality, extensions, version changes,
unsupported versions, pre-request signal correlation, concurrency, restart, resource cleanup, and
redaction.

## Required evidence

Wire/event diffs, supported-flow/identity matrix, threshold reproduction, resource cleanup, compatibility
and usage results, real/mock labels, commands, and
`evidence/M02-V01/index.md`.

## Cleanup and rollback

Remove captures/processes and restore declared real-account state.

## Result update

Update M02 plan, compatibility matrix, and Phase 2 coverage.

## Completion condition

Every supported row passes, E04/E05 accepted thresholds reproduce, unrelated conversations remain distinct,
and changed/unknown behavior is handled truthfully.

## Accepted result

Accepted on 2026-07-17. The independently assembled 26-case M02 suite, seven-process Grok wrapper matrix,
actual-pool boundary checks, exact 8/32/64 MiB wire comparisons, unchanged memory/cancellation/cleanup
thresholds, normalized event/usage validation, compatibility negatives, redaction, and cleanup all passed.
See [M02-V01 evidence](../evidence/M02-V01/index.md).
