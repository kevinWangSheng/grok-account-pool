# M04-V01 — Scheduler and affinity verification

Status: accepted
Module: M04
Requirements: M04-R01–R09
Depends on: M04-T01 and M04-T02 executed; accepted M03, M05, M06, M07, M09 interfaces

## What to verify

Independently challenge candidate reasons, deterministic policy, arbitrary-count behavior, fairness,
starvation, atomic assignment, affinity, limits, queues, drain, cooldown, circuit, probes, and restart.

## Verification procedure

Use separately seeded property cases, adversarial account ordering/state changes, concurrent barriers, fake
time, forced crashes, and the declared load thresholds against clean stores.

## Verification cases

Cover all eligibility states, account counts, order permutations, priority/weight/capacity, fairness,
atomic assignment, affinity, limits/queues, drain, cooldown/circuit/probe, cancellation, crash, and restart.

## Required evidence

Counterexamples, decision traces, durable histories, fairness/load/resource metrics, commands, and
`evidence/M04-V01/index.md`.

## Cleanup and rollback

Remove isolated state, accounts, timers, and processes.

## Result update

Update M04 plan and Phase 2 coverage.

## Completion condition

All requirements pass and no selection depends on fixed slots, hidden order, or unrecorded capacity claims.
