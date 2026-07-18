# M05-T02 — Conversation lifecycle and affinity state

Status: executed
Module: M05
Requirements: M05-R01, M05-R02, M05-R03, M05-R04, M05-R05, M05-R06
Depends on: M05-E01 accepted; M02-T03 conversation signals; M09-T01; accepted D01–D04
Verified by: M05-V02, M13-V04

## What to build

Implement stable local conversation routing identity, upstream/client identity mappings, lifecycle and turn
state, durable account bindings, concurrency/duplicate-turn control, context-completeness and ownership
classification, and transactional interfaces consumed by M04/M06.

## Scope

Included: production conversation/session domain state and transitions through completion/cleanup. Excluded:
account selection, retry/migration execution, usage aggregation, and storage mechanics.

## Expected behavior

New, continue, resume, fork, complete, overlapping/duplicate turns, and conflicting mappings have explicit
durable outcomes. Unrelated conversations never merge into a global fallback; affinity remains deterministic;
context and ownership remain truthful rather than inferred beyond accepted evidence.

## How to verify

Replay every accepted M05-E01 flow through M02 signals and isolated M09 storage, with concurrent barriers,
identity collisions, duplicates, restarts, and synthetic account bindings.

## Verification cases

Cover new/continue/resume/fork/complete/cleanup, absent/conflicting identity, arbitrary concurrent sessions,
overlapping/duplicate turns, binding changes only through accepted events, complete/incomplete/unknown
context, account ownership, and transaction failure/restart.

## Required evidence

Identity/mapping table, lifecycle transition matrix, concurrency histories, binding/context/ownership state
diffs, restart output, correlation/redaction scan, and `evidence/M05-T02/index.md`.

## Cleanup and rollback

Use isolated stores, synthetic accounts, and sanitized structural flows; remove all state and processes.

## Result update

Update M05 decisions and M04/M06/M09 interfaces; unblock M05-T01 after acceptance.

## Completion condition

M05-V02 accepts deterministic identity, lifecycle, binding, concurrency, context, and ownership behavior
for every supported flow without merging unrelated conversations.
