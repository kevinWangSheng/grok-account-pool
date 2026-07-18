# M07-T02 — Reconciliation, aggregates, and capacity snapshots

Status: accepted
Module: M07
Requirements: M07-R06, M07-R07, M07-R08
Depends on: M07-T01; M09-T01; accepted reset/freshness semantics from D07; reviewed projection thresholds
Verified by: M07-V01, M13-V04

## What to build

Implement ledger reconciliation, corrections, account/model/session/time aggregates, exhaustion/reset
history, freshness degradation, scheduler capacity snapshots, trends, and projected exhaustion.

## Scope

Included: reconciliation, correction, aggregates, capacity snapshots, reset history, trends, and
projections. Excluded: raw upstream discovery, selection policy, UI, and persistence mechanics.

## Expected behavior

Reconcile duplicates, late/missing/partial/corrected observations, retries, migrations, resets, stale data,
clock boundaries, restart, and concurrent ingestion/query. Aggregates equal source events; projections remain
derived/estimated and never override authoritative current capacity.

## How to verify

Use generated ledger histories, fake time, concurrent ingestion/query barriers, restart, and independent
recomputation of every aggregate and capacity snapshot.

## Verification cases

Cover correction order, duplicates, missing/partial data, retries/migrations, reset boundaries, stale/
unknown state, concurrent updates, restart, projection error/labels, and authoritative precedence.

## Required evidence

Reconciliation/property results, aggregate-source diffs, reset/freshness timeline, scheduler snapshot cases,
projection labels/errors, and `evidence/M07-T02/index.md`.

## Cleanup and rollback

Use fake clocks and isolated stores; remove all fixtures.

## Result update

Update M07/M04/M10 contracts. Complete when M07-V01 accepts reconciliation, correction, aggregation,
freshness, capacity, reset, and projection behavior.

## Completion condition

M07-V01 accepts reconciliation, correction, aggregation, freshness, capacity, reset, and projection behavior.
