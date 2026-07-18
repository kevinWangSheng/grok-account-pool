# M06-T01 — Failure and recovery decision engine

Status: executed
Module: M06
Requirements: M06-R01, M06-R02, M06-R03, M06-R04, M06-R05, M06-R07, M06-R08
Depends on: M06-E01 accepted; M02-T01 error signals; M02-T02 output/cancellation signals; M04-T01 target eligibility; M05-T02 turn/context state; M05-T01 recovery state; M07-T01 exhaustion classes; accepted D05–D07
Verified by: M06-V01, M13-V04

## What to build

Implement typed failure normalization and a versioned deterministic decision engine for no-retry, same-
account retry, target selection, migration proposal, recovery probe, manual action, and terminal outcome.

## Scope

Included: normalization and pure/versioned recovery decisions. Excluded: upstream parsing, account
selection implementation, durable migration execution, and client transport.

## Expected behavior

Evaluate the Cartesian matrix of accepted failure class, output boundary, replay safety, context
completeness, ownership, side-effect state, attempts, source/target state, and capacity. Unclassified or
ambiguous input fails closed; attempts are bounded; post-output and side-effect cases never auto-replay.

## How to verify

Run table-driven, property, and mutation cases over every input dimension and accepted D06 cell.

## Verification cases

Cover each typed and unclassified failure before/after output, replay/context/ownership state, side effects,
attempt limits, source/target eligibility, cooldown/probe result, and manual/terminal outcome.

## Required evidence

Decision truth table, property/fuzz seeds, boundary/attempt tests, reason/audit samples, coverage against
accepted D06 cells, and `evidence/M06-T01/index.md`.

## Cleanup and rollback

Use pure/synthetic fixtures and fake time; remove temporary state.

## Result update

Update M06 decisions and M01/M04/M08 consumers. Complete when M06-V01 reproduces every accepted cell and
all unsafe/unknown cells fail closed with truthful reasons.

## Completion condition

M06-V01 reproduces every accepted cell and all unsafe/unknown cells fail closed with truthful reasons.
