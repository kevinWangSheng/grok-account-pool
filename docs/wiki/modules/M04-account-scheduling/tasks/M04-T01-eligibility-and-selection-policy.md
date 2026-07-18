# M04-T01 — Eligibility and selection policy

Status: executed
Module: M04
Requirements: M04-R01, M04-R02, M04-R07, M04-R08, M04-R09
Depends on: accepted D06, D07, D08; M03 account-state contract; M07 capacity contract; reviewed performance thresholds
Verified by: M04-V01

## What to build

Implement versioned, deterministic candidate construction and account selection using administrative,
authorization, capability, health, capacity, load, priority, weight, and manual constraints, with a full
decision explanation.

## Scope

Included: candidate construction, policy evaluation, explainability, priority/weight/load/capacity, and
migration-target eligibility. Excluded: affinity persistence, admission queues, and migration execution.

## Expected behavior

- Every account has an inclusion/exclusion reason; unknown/stale/estimated capacity follows explicit policy.
- Selection has no fixed slots, remains deterministic for identical state/seed, respects priority/weight,
  meets declared fairness/starvation thresholds, and only returns M06-eligible migration targets.

## How to verify

- Verify 0, 1, 2, 10, 100, and the declared large synthetic account set across all state combinations,
  ordering permutations, weights, capacities, loads, capabilities, and manual constraints.

## Verification cases

Cover empty/no-eligible, single/many candidates, all lifecycle/capacity qualities, order permutations,
weight/priority boundaries, fairness/starvation runs, manual constraints, and recovery-target restrictions.

## Required evidence

Policy truth table, property/fuzz seeds, fairness/load report with thresholds, decision samples, account-count
results, and `evidence/M04-T01/index.md`.

## Cleanup and rollback

Use fake time and synthetic accounts; remove temporary stores and seeds after retaining sanitized evidence.

## Result update

Update M04 coverage and policy/version decision. Complete when M04-V01 reproduces eligibility,
explainability, deterministic selection, fairness, and no-fixed-count behavior.

## Completion condition

M04-V01 reproduces eligibility, explainability, deterministic selection, fairness, and no-fixed-count behavior.
