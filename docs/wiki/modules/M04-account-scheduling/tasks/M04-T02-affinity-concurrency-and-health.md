# M04-T02 — Affinity, concurrency, and health control

Status: executed
Module: M04
Requirements: M04-R03, M04-R04, M04-R05, M04-R06
Depends on: M04-T01; accepted D02–D04 and D07; M03-T01; M05-T02; M05-T01; M07-T02; M09-T01
Verified by: M04-V01, M13-V04

## What to build

Implement atomic conversation assignment, durable affinity, global/per-account admission and queues,
disable/drain/remove effects, cooldown, circuit breaking, recovery probes, and restart-safe scheduler state.

## Scope

Included: binding/admission/queue and health-control state. Excluded: candidate scoring, conversation
identity discovery, retry-safety decisions, and migration execution.

## Expected behavior

- Concurrent first turns yield one durable binding; existing affinity wins until an accepted transition.
- Limits, queue timeouts, cancellation, drain, cooldown expiry, half-open probes, removal, exhaustion, and
  restart have bounded typed outcomes and explainable events.

## How to verify

- Use barrier-controlled concurrency, fake time, process kills, store faults, and all account-count fixtures;
  prove no oversubscription, orphan claim, duplicate assignment, starvation, or lost binding.

## Verification cases

Cover simultaneous first turns, duplicate turns, every limit/queue boundary, cancellation, drain/disable/
remove, cooldown/circuit/probe transitions, exhaustion/reset, lock conflicts, crash, and restart.

## Required evidence

Concurrency histories, invariant/linearization report, restart/crash matrix, fake-clock health transitions,
queue/fairness metrics, and `evidence/M04-T02/index.md`.

## Cleanup and rollback

Remove synthetic accounts, claims, stores, timers, and processes.

## Result update

Update M04/M05/M06 contracts and Phase 2 coverage. Complete when M04-V01 accepts all lifecycle,
concurrency, affinity, health, and restart invariants.

## Completion condition

M04-V01 accepts all lifecycle, concurrency, affinity, health, and restart invariants.
