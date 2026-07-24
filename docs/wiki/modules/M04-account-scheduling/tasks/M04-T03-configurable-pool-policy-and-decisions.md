# M04-T03 — Configurable pool policy and decision analytics

Status: executed
Module: M04
Requirements: M04-R01, M04-R02, M04-R05, M04-R06, M04-R07, M04-R08, M04-R09
Depends on: M04-V01 accepted (covers executed M04-T01/T02); accepted policy contract
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Turn the accepted scheduler behavior into a versioned operator-configurable Pool policy with safe validation,
atomic activation, rollback and aggregate decision analytics while preserving explainability per decision.

## Scope

- Configure priority, weight, capacity/load treatment, sticky behavior, drain, concurrency/queue bounds,
  cooldown/circuit/probe controls and explicit unknown/stale-capacity rules.
- Store immutable policy versions and the actor/time/reason for activation and rollback.
- Expose aggregate fairness, exclusion, load and migration-decision metrics without changing M06 ownership.
- Do not add codex-lb scheduled-prompt automation, model-source management or proxy-pool behavior.

## Expected behavior

- Draft validation is side-effect free; activation is atomic and new decisions record the active version.
- Existing bindings follow declared sticky/drain semantics; a policy change never silently rebinds them.
- Invalid or conflicting changes return field-level reasons; concurrent writes use revision preconditions.
- Rollback activates a new auditable version derived from an earlier policy, never rewrites history.

## How to verify

- Unit/property tests for schema/defaults, unknown fields, bounds and policy-version determinism.
- Scheduler integration for 0/1/2/10/100/10,000 accounts, fairness and all lifecycle states.
- Concurrent activation/decision/restart/crash tests against isolated durable storage.
- Operator journey through M10/M11 in M13-V07 after dependent tasks are accepted.

## Verification cases

- Create, validate, activate, conflict, rollback and restart recovery.
- Weight/priority/capacity changes; sticky/drain/cooldown/circuit/probe interactions.
- Unknown/stale quota and zero capacity; all accounts excluded; overload/queue timeout.
- Decision analytics reconcile exactly with immutable decision records and preserve pseudonymization.

## Required evidence

Policy schemas and examples, migration/compatibility record, distribution oracle results, concurrency/crash
results, analytics reconciliation, redaction report and `evidence/M04-T03/index.md`.

## Cleanup and rollback

Use isolated policy/state stores. Restore prior active policy by versioned rollback, remove fixtures and verify
no shared runtime policy or account state was altered.

## Result update

Record the accepted version/activation/rollback contract in M04 PLAN and POLICY_CONTRACT; unblock M10-T09.

## Completion condition

Operators can validate, atomically activate and roll back every accepted scheduling control, and scheduler
decisions plus aggregate analytics remain deterministic, explainable, durable and independently reconciled.

## Execution record under re-review

Initial execution evidence was recorded on 2026-07-21 in
[`evidence/M04-T03/index.md`](../evidence/M04-T03/index.md). The specialized suite passed 20/20, related
M04/M09 regression passed 57/57, the full Node suite passed 340/340, configured 100,000-selection fairness
had zero share error, and the configured 10,000-candidate 100-sample p99 was 5.677375 ms against the 50 ms
gate. Independent integration review rejected the task-level result pending admission-limit, deep-idempotency,
multi-reason analytics and production-wiring fixes, so status returned to `in-progress`. M13-V07 remains the
independent management/UI and cross-product parity verifier after this repair loop.

The follow-up integration review found one remaining Must: the canonical replay projection truncated fields
that were present in `SchedulerPolicy.select`. The repair now persists a complete, versioned, database-immutable
decision envelope in the admission transaction, returns that same envelope on the initial claim and before any
side effect on replay, and retains an explicit legacy projection for pre-envelope v5 records. Tests compare the
complete policy result—including request/manual/recovery fields, selected metrics, service count and candidate
recovery/capability facts—across the initial admission and a Store/runtime restart. This repair candidate passed
23/23 specialized tests and 85/85 focused M04/M01/M09 regressions. Fresh integration review then independently
reproduced complete first/reopen replay equality, immutable envelope storage and unchanged replay side effects,
so the task advanced to `executed`; M13-V07 remains the acceptance owner.
