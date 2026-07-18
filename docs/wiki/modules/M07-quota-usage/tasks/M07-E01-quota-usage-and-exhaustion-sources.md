# M07-E01 — Quota, usage, reset, and exhaustion sources

Status: accepted
Module: M07
Requirements: M07-R01, M07-R02, M07-R03, M07-R04, M07-R05, M07-R06, M07-R07, M07-R08
Depends on: M02-E01; accounts representing available plan classes; programmable mock upstream
Verified by: M13-V01
Evidence harness: [accepted M13-T01 evidence](../../M13-testing-release/evidence/M13-T01/index.md)

## Question

Which upstream observations authoritatively or conditionally expose quota, reset, token usage, plan
capabilities, rate limits, and exhaustion, and how must attempts be accounted across retries and migration?

## Execution procedure

1. Inventory quota/usage fields in successful responses, auxiliary calls, account metadata, headers, SSE
   events, and error bodies for each available account class.
2. Record units, scope, source, freshness, update cadence, and relationships without storing credentials or
   content.
3. Observe or safely reproduce exhaustion, transient rate limit, concurrency restriction, authorization
   failure, plan restriction, and upstream overload.
4. Observe reset/recovery when feasible; otherwise mark it unverified and use mock time control for product
   behavior.
5. Model one logical turn with retry and migration attempts and reconcile request/token attribution.
6. Test duplicate, partial, late, and missing usage events against the proposed accounting model.

## Verification cases

- Each value has a defensible quality classification.
- Unknown values remain unknown.
- Exhaustion is distinguishable from other 429/4xx/5xx classes under accepted conditions.
- Token categories retain upstream meaning.
- Attempt-level events reconcile to account, session, model, and time aggregates exactly once.
- Reset/recovery does not erase historical exhaustion.

## Outcome rules

Supported or conditional results name the source and scope. Unsupported means the upstream does not expose
a required authoritative value; the product requirement must represent it as derived, estimated, or
unknown. Inconclusive names missing plan/time evidence.

## Required evidence

Source catalog, field/quality table, failure taxonomy, accounting examples, reconciliation results, plan
coverage, and `evidence/M07-E01/index.md`.

## Cleanup and rollback

Stop load/fault fixtures, remove raw error bodies after redaction, and wait for or record any deliberate
test-account cooldown state.

## Result update

Accept the M07 metric and capacity contracts; update M04 eligibility inputs, M06 failure classes, and create
accounting implementation/verification tasks.

## Completion condition

Every planned metric and failure class has an accepted source/quality/accounting rule or an explicit
unknown representation.
