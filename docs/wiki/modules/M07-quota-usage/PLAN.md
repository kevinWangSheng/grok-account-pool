# M07 — Quota, usage, and token accounting

Status: T01/T02/V01 accepted; assembled M01 usage ingestion/linkage executed, with final real-source acceptance in M13-V04.

## Goal

Provide consistent capacity and consumption data whose source, freshness, units, and confidence remain
truthful from upstream observation through scheduling, sessions, APIs, and UI.

## Scope

Included: quota, reset, plans, request and token usage, source quality, aggregation, reconciliation,
exhaustion history, trends, and scheduler-facing capacity state.

Excluded: account authorization (M03), selection policy (M04), generic request logs (M08), and storage
mechanics (M09).

## Requirements

- `M07-R01` Every quota and usage value shall carry metric identity, unit, account/model/session scope,
  observation time, source, freshness, and quality (`authoritative`, `derived`, `estimated`, `unknown`).
- `M07-R02` Unknown total, remaining, consumed, or reset values shall remain unknown and shall not be
  derived from an unrelated metric.
- `M07-R03` The system shall distinguish quota exhaustion from transient rate limiting, concurrency limits,
  authorization failure, plan restrictions, and upstream overload.
- `M07-R04` Request and token usage shall be idempotently attributed by request attempt, account, model,
  logical session, and time range, including retries and migrations.
- `M07-R05` Input, output, reasoning, cached, and total token categories shall preserve upstream semantics;
  absent categories shall not be fabricated.
- `M07-R06` Reset observations and recovery shall update scheduler capacity without discarding historical
  exhaustion events.
- `M07-R07` Aggregates shall reconcile with their source events and define correction behavior for late,
  duplicated, partial, or missing upstream usage.
- `M07-R08` Trends and projected exhaustion shall be labelled as derived or estimated and shall never
  override authoritative current capacity.

## Interfaces and state

M07 consumes account metadata, normalized protocol usage, response classifications, and request outcomes.
It publishes account-capacity snapshots to M04 and consistent usage queries/events to M05, M08, and M10.

## Failure behavior

Stale or unavailable upstream data degrades to its truthful quality state. Accounting ingestion is
idempotent, and reconciliation failures are observable rather than silently changing totals.

## Accepted decisions and evidence

- [M07-E01](evidence/M07-E01/index.md) accepted source-quality rules for the available account class:
  response-scoped limit headers are authoritative only at observation time, missing reset/plan/usage stays
  unknown, projections are derived, and 429 is not exhaustion without an accepted discriminator.

Real reset behavior and plan-specific exhaustion forms remain unverified and therefore stay unknown. The
accepted production rules are in [ACCOUNTING_CAPACITY_CONTRACT.md](ACCOUNTING_CAPACITY_CONTRACT.md).

## Requirement coverage

| Requirement | Owning tasks | Verification |
|---|---|---|
| M07-R01–R08 discovery | [M07-E01](tasks/M07-E01-quota-usage-and-exhaustion-sources.md) | M13-V01 |
| M07-R01–R05 production ledger | [M07-T01](tasks/M07-T01-quota-usage-ingestion-ledger.md) | [M07-V01](tasks/M07-V01-accounting-and-capacity.md), M13-V04 |
| M07-R06–R08 reconciliation/capacity | [M07-T02](tasks/M07-T02-reconciliation-aggregates-and-capacity.md) | [M07-V01](tasks/M07-V01-accounting-and-capacity.md), M13-V04 |

## Completion criteria

Source discovery, classification, ingestion, aggregation, reconciliation, reset, and scheduler-facing
capacity pass simulated and required real-account matrices with correct quality labels.
