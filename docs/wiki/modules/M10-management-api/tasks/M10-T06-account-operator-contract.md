# M10-T06 — Account operator contract

Status: executed
Module: M10
Requirements: M10-R01, M10-R02, M10-R04, M10-R06, M10-R07, M10-R08, M10-R09, M10-R13
Depends on: M03-V01/V02, M04-V01, M05-V01/V02, M07-V01, M08-V01 and M10-V01 accepted
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Strengthen account list/detail and OAuth responses so an operator can understand identity, authorization,
administration, scheduler health, capacity, load, bindings, recent failures and related resources without
joining generic endpoints in the browser.

## Scope

- Include typed bounded list/detail/OAuth projections, related-resource links and generated-client changes.
- Reuse M03–M08 service ownership and current protection/version contracts.
- Exclude browser presentation, auth import/export, reset credits and upstream proxy binding.

## Fixed contract

- List row: pseudonym, label, administrative state, authorization state, scheduler state, capacity class,
  current load/limit, priority, weight, plan quality, attention reason, revision and observedAt.
- Detail: source/freshness-qualified profile/plan/capabilities, authorized/refreshed/expiry/error state,
  quota windows, token/request summaries, scheduler candidate explanation, active bindings, recent failure
  summary and counts/links for requests/sessions/usage/audit.
- OAuth workflow: method, lifecycle state, expiry/countdown, safe launch/callback/manual path where supported,
  cancel/deny/error/retry/reauthorize and final account reference; never tokens/codes/state.
- Related collections remain paginated endpoints; account detail returns bounded summaries and links, not
  unbounded histories.

## Implementation boundary

Update explicit OpenAPI schemas, T02 composition, generated registry/client and focused HTTP tests. Reuse
M03–M08 query services; do not read SQLite or duplicate lifecycle/scheduler/accounting formulas in M10.
Do not add auth import/export, reset credits or upstream proxy binding.

## Expected behavior

- List, detail and OAuth resources use stable typed states and revision-safe mutations for arbitrary counts.
- Related-resource summaries remain bounded and reconcile to their paginated source collections.
- Unknown, stale, partial and known-zero plan/quota/capacity values remain distinct.
- Invalid input, stale revision, duplicate identity and dependency failure return typed redacted errors.

## How to verify

```text
npm run check
npm run management:contract
npm run web:typecheck
npm run test:m10
npm run phase3:harness
npm run evidence:check
```

Run focused assembled loopback HTTP and generated-client cases against isolated M03–M08 stores/fixtures;
do not satisfy reconciliation from serialized fixture responses alone.

## Verification cases

0/1/2/10/100 accounts; duplicate labels; every administrative/authorization/health/capacity combination;
unknown/stale/partial plan/quota; active/draining/released bindings; recent failures; concurrent mutations;
OAuth success/deny/expiry/cancel/replay/dedup/refresh/reauth; generated-client negatives; pagination;
privacy/redaction; bounded response and source reconciliation.

## Required evidence

Field-owner matrix, OpenAPI/client diff, state/count/OAuth matrices, source-response reconciliation,
privacy/size/latency report, commands and `evidence/M10-T06/index.md`.

## Cleanup and rollback

Use isolated stores/IdP/upstream. Remove services, ports and workflows. Preserve unrelated generated/client
work and user account state.

## Result update

Update M10 baseline/coverage and mark M11-T06 ready after generated-client acceptance.

## Completion condition

Every account/OAuth operator field is typed, source-owned, privacy-safe and reconciled across list/detail/
mutation/OAuth responses; M13-V07 accepts the contract.

## Repair status

Initial execution on 2026-07-21 produced [task evidence](../evidence/M10-T06/index.md). The repair candidate
keeps the 49-operation registry/client synchronized, exposes three typed operator endpoints through injected
M03–M08 owner-query services, bounds binding previews, and makes related public collections account-filtered.
Focused repair execution passed 11/11 tests, including the 960-state Cartesian matrix, 25-binding truncation,
OAuth recovery/failure paths, generated-client negatives and cursor-by-cursor source reconciliation. The
declared M10 suite passed 51/51; Phase 3 harness passed 16/16; syntax, contract, TypeScript, evidence and
whitespace gates passed.

Independent review rejected the initial packet because binding previews were unbounded and related links
could not filter their paginated source collections by the current opaque account. The repaired packet passed
fresh task-level review on 2026-07-21: previews are bounded, every related collection is account-filtered and
cursor-reconciled, missing-account semantics are stable, and the generated scheduling detail now strongly
types the active policy version and activation sequence. The task is `executed`, not `verified` or `accepted`;
M13-V07 still owns complete-product acceptance.
