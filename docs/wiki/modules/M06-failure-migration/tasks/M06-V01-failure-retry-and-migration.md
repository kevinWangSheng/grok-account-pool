# M06-V01 — Failure, retry, and migration verification

Status: accepted
Module: M06
Requirements: M06-R01–R08
Depends on: M06-T01 and M06-T02 executed; accepted D05/D06 matrix; executable M02/M04/M05/M07/M08/M09 contracts

## What to verify

Independently challenge every failure/output/side-effect cell, bounded retry decision, cooldown/probe
classification, migration transition, reconstruction rule, atomic binding, and interruption recovery.

## Verification procedure

Use independently generated failure schedules, SSE/tool events, context/ownership fixtures, concurrent
turns, forced crashes, and scoped two-account real cases against the assembled recovery path.

## Verification cases

Cover every failure/output/side-effect/context/ownership/attempt/target cell, all migration states,
concurrency, interruption/restart, source-binding preservation, and manual/terminal outcomes.

## Required evidence

Client bytes/events, durable histories, decisions, audit, commands, counterexamples, real/mock labels, and
`evidence/M06-V01/index.md`.

## Cleanup and rollback

Remove isolated state/processes and restore real fixtures.

## Result update

Update M06 plan, DISCOVERY, and Phase 2 coverage.

## Completion condition

No silent post-output replay or duplicated side effect occurs; attempts are bounded and every unsafe
outcome is truthful across the full accepted matrix.
