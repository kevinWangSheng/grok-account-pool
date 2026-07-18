# M08-V01 — Observability and retention verification

Status: accepted
Module: M08
Requirements: M08-R01–R09
Depends on: M08-T01 and M08-T02 executed; M09 persistence/retention interface executable

## What to verify

Independently reconstruct assembled request timelines and challenge schema/versioning, correlation,
redaction, audit immutability, concurrent search/cursors, retention, export, metrics, and live delivery.

## Verification procedure

Use independent secret/content canaries, reordered/duplicated events, concurrent writers, slow subscribers,
restart, and retention faults; reconstruct timelines and compare query/export/live results independently.

## Verification cases

Cover schema/correlation/idempotency, each forbidden field, audit, filters/cursors, concurrent retention,
referential preservation, export, metrics, live ordering/backpressure/gaps, restart, and load bounds.

## Required evidence

Commands, canary scans, timeline/state comparisons, cursor/retention histories, gaps, metrics, rejected
cases, and `evidence/M08-V01/index.md`.

## Cleanup and rollback

Remove all fixtures, subscribers, and exports.

## Result update

Update M08 plan and Phase 2 coverage.

## Completion condition

Every M08 requirement has evidence, with zero forbidden-value leakage, stable bounded queries, and truthful
gap/unknown behavior.

## Accepted result

Accepted on 2026-07-17. Four independent oracle/adversarial cases plus nineteen implementation cases pass
snapshot pagination, retention, export privacy, and live gaps. See [M08-V01 evidence](../evidence/M08-V01/index.md).
