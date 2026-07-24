# M07 — Quota, usage, and token accounting

Status: T01/T02/V01 and clean-source E03/V03 accepted; E02/V02 remain incident history with an unresolved
retained-capture provenance defect; T03 is ready under the restricted E03/V03 source contract.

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

- [M07-E03/M07-V03](evidence/M07-V03/index.md) accepts the following clean CLI OAuth source contract for the
  observed subscription account class only:
  - ordered billing period boundaries and `subscriptionTier` as provider-scoped metadata, never a fixed
    capacity or universal schedule;
  - billing history, monthly/on-demand/prepaid numeric leaves only conditionally with provider-raw unknown
    units; they must not be labelled USD or credits without separate evidence;
  - five upstream token categories on one non-streaming response, preserving missing/streaming uncertainty;
  - `usage.cost_in_usd_ticks` presence only, with conversion, USD semantics and stability unverified;
  - request/token limit and remaining header integer shapes only as response-scoped conditional signals,
    with no inferred reset/window duration.

No rate-limit reset header or plan-specific exhaustion form was observed. Bare 429 remains
`rate-limit-or-exhaustion`; weekly usage percent remains unavailable for the observed run; no E03 decision
transfers to Web SSO, API-key providers, all accounts or all plans. Projection remains derived/estimated and
requires multiple ordered same-period observations plus separately satisfied unit/reset prerequisites.

M07-E02 has mixed candidate observations, but M07-V02 rejected them as an accepted source contract. The
retained material contains an internally consistent original 03:53Z attempt/bundle lineage and a separate
03:55Z raw-wrapper lineage; their minimal-response body metadata and refresh accounting differ. Until that
provenance and authorization-compliance question has a human-approved resolution, no E02 field conclusion is
written into this accepted-decision section and M07-T03 cannot start.

On 2026-07-21 the user replied verbatim `授权` to the immediately preceding proposal for one new clean,
read-only probe. [M07-E03](tasks/M07-E03-clean-grok-billing-source-capture.md) completed the exact one-process,
one-account, one-attempt-per-route boundary and [M07-V03](tasks/M07-V03-clean-source-decisions.md) accepted
its restricted source decisions. This acceptance does not repair, supersede or delete the E02/V02 incident
evidence.

## Requirement coverage

| Requirement | Owning tasks | Verification |
|---|---|---|
| M07-R01–R08 discovery | [M07-E01](tasks/M07-E01-quota-usage-and-exhaustion-sources.md) | M13-V01 |
| M07-R01–R05 production ledger | [M07-T01](tasks/M07-T01-quota-usage-ingestion-ledger.md) | [M07-V01](tasks/M07-V01-accounting-and-capacity.md), M13-V04 |
| M07-R06–R08 reconciliation/capacity | [M07-T02](tasks/M07-T02-reconciliation-aggregates-and-capacity.md) | [M07-V01](tasks/M07-V01-accounting-and-capacity.md), M13-V04 |
| M07-R01–R03, R05, R06, R08 CLI billing/rate-limit discovery | [M07-E02](tasks/M07-E02-grok-cli-billing-and-rate-limit-discovery.md) | [M07-V02](tasks/M07-V02-grok-billing-source-decisions.md) |
| M07-R01–R03, R05, R06, R08 clean CLI billing/rate-limit discovery | [M07-E03](tasks/M07-E03-clean-grok-billing-source-capture.md) | [M07-V03](tasks/M07-V03-clean-source-decisions.md) |
| M07-R01–R03, R06–R08 Grok quota history/projections | [M07-T03](tasks/M07-T03-grok-billing-quota-history-and-projections.md) | [M13-V06](../M13-testing-release/tasks/M13-V06-dashboard-data-and-ui-acceptance.md) |

## Completion criteria

Source discovery, classification, ingestion, aggregation, reconciliation, reset, and scheduler-facing
capacity pass simulated and required real-account matrices with correct quality labels.

The Dashboard extension is complete only after M07-E03 is accepted by M07-V03, T03 executes its resulting
source contract, and M13-V06 accepts provider-scoped billing, quota history, reset and projection behavior
without weakening the existing unknown/source-quality rules. E02/V02 remain retained incident history.
