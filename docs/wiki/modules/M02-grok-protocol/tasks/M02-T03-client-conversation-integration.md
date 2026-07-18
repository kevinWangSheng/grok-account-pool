# M02-T03 — Grok client and conversation-correlation integration

Status: accepted
Module: M02
Requirements: M02-R01, M02-R02, M02-R03, M02-R08, M02-R09
Depends on: M02-E04 accepted by M02-V02; M02-T01 request adapter; reviewed M05 logical identity interface
Verified by: M02-V01, M13-V04

## What to build

Implement the accepted Grok CLI wrapper/client configuration and normalized conversation-signal adapter so
every supported flow has a stable pool-visible identity before account selection.

## Scope

Included: supported client launch/configuration, client identity, conversation/turn identity, request and
auxiliary correlation, new/continue/resume/fork/complete/cancel/tool flows, concurrency, restart, duplicate
and forged signals, and compatibility diagnostics. Excluded: durable binding storage (M05), selection
policy (M04), and migration (M06).

## Expected behavior

- Establish the accepted E04 identity before the first account-selection decision.
- Keep concurrent conversations distinct; preserve continue/resume and source/fork relationships exactly as
  the accepted contract specifies.
- Emit content-free client, conversation, turn, and auxiliary-correlation signals for M05/M08.
- Reject, quarantine, or mark incompatible missing/duplicate/reordered/forged signals according to the
  accepted table.
- Never route unrelated conversations through one implicit `default` identity.

## How to verify

Replay the accepted E04 identity matrix through the production integration with separately authored
fixtures, two interleaved conversations, resume, fork/source continuation, restart, cancellation, tool
events, and negative identity inputs.

## Verification cases

New, continue, concurrent, resume, fork, source-after-fork, complete, cancel, tool-bearing, restart,
auxiliary-before/after-main, missing, duplicate, reordered, forged, unsupported client version, and client
configuration failure.

## Required evidence

Identity/lifecycle matrix, direct-versus-integrated comparison, normalized event validation, negative and
restart results, compatibility output, redaction scan, commands, and `evidence/M02-T03/index.md`.

## Cleanup and rollback

Remove temporary client/wrapper configuration, identities, sessions, captures, and processes; preserve
retained credentials.

## Result update

Update M02/M04/M05/M08 identity contracts, `PROTOCOL_CONTRACT.md`, compatibility rows, and Phase 2
coverage/readiness.

## Completion condition

M02-V01 accepts every supported client and conversation flow with pre-request identity and no implicit
shared default routing.

## Executed result

Implemented on 2026-07-17. Atomic stable client identity, detected client version, pre-launch operation and
conversation resolution, actual-pool validation before selection, normalized conversation signals,
auxiliary correlation, native-header exclusion, real Grok matrix, negatives, and cleanup are recorded in
[M02-T03 evidence](../evidence/M02-T03/index.md). M02-V01 independently accepted the assembled identity
integration.
