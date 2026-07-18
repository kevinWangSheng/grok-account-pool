# M07-V01 — Accounting and capacity verification

Status: accepted
Module: M07
Requirements: M07-R01–R08
Depends on: M07-T01 and M07-T02 executed; accepted D07 sources; executable M02/M03/M08/M09 contracts

## What to verify

Independently challenge source/quality truth, class separation, idempotent attribution, token categories,
reconciliation, correction, aggregates, reset/freshness, scheduler capacity, and projections.

## Verification procedure

Use separately generated event histories, duplicates, contradictions, late/corrected data, retries,
migrations, fake-clock resets, restart, concurrent queries, and scoped real-source comparisons; independently
recompute ledgers and aggregates.

## Verification cases

Cover every source/quality/class/token category, duplicate/late/partial/corrected event, retry/migration,
reset/freshness boundary, concurrent query, restart, capacity snapshot, and projection label.

## Required evidence

Ledger/aggregate diffs, snapshots, source comparisons, commands, rejected cases, and
`evidence/M07-V01/index.md`.

## Cleanup and rollback

Remove stores and restore real fixtures.

## Result update

Update M07 plan, D07, and Phase 2 coverage.

## Completion condition

All aggregates reconcile, unknown remains unknown, and no derived/estimated value is authoritative.
