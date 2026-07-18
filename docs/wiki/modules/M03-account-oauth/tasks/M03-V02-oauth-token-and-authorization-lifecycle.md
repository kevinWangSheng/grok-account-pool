# M03-V02 — OAuth and token lifecycle verification

Status: accepted
Module: M03
Requirements: M03-R01, M03-R03–R05, M03-R07, M03-R08
Depends on: M03-T02 executed; M09 credential vault executable; accepted D08 evidence

## What to verify

Independently challenge callback security, identity deduplication, authorization truth, refresh
coalescing/rotation, interruption recovery, revocation/reauthorization, metadata freshness, and cleanup.

## Verification procedure

Use an independent token/OAuth simulator plus policy-compliant real checks for accepted facts. Record state
and vault transitions across normal, concurrent, security, failure, crash, restart, and cleanup cases.

## Verification cases

Cover callback validation/attacks, identity deduplication, refresh coalescing/rotation, every commit crash
point, revocation/reauthorization/removal, freshness, restart, and conditional real facts.

## Required evidence

State/vault diffs, concurrent histories, crash points, real/mock labels, secret scans, commands, and
`evidence/M03-V02/index.md`.

## Cleanup and rollback

Remove pending state and synthetic credentials; restore real fixtures.

## Result update

Update M03 plan and Phase 2 coverage.

## Completion condition

All declared transitions reproduce atomically with zero credential leakage.
