# M05-V02 — Conversation lifecycle and affinity-state verification

Status: accepted
Module: M05
Requirements: M05-R01, M05-R02, M05-R03, M05-R04, M05-R05, M05-R06
Depends on: M05-T02 executed; accepted M02/M09 contracts and D01–D04 evidence

## What to verify

Independently challenge conversation identity/mappings, lifecycle transitions, deterministic binding,
concurrent/duplicate turns, context completeness, ownership, transaction failure, and restart.

## Verification procedure

Use independently constructed accepted-flow structures, identity collisions, concurrent barriers, duplicate
requests, transaction faults, and restarts against a clean store; compare state with an independent model.

## Verification cases

Cover every supported lifecycle flow, missing/conflicting identities, unrelated simultaneous conversations,
overlapping/duplicate turns, valid/invalid binding changes, each context/ownership class, crash, and restart.

## Required evidence

Commands, identity/state model diffs, concurrency histories, binding/context/ownership results, correlation
and redaction scans, rejected cases, and `evidence/M05-V02/index.md`.

## Cleanup and rollback

Remove isolated stores, synthetic accounts, and processes.

## Result update

Update M05 plan and Phase 2 coverage; mark M05-T02 verified or return exact discrepancies.

## Completion condition

Every M05-R01–R06 behavior is independently reproduced with no unrelated-conversation merge, lost binding,
or untruthful context/ownership classification.
