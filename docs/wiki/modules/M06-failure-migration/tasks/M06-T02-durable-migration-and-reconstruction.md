# M06-T02 — Durable migration and reconstruction

Status: executed
Module: M06
Requirements: M06-R03, M06-R04, M06-R05, M06-R06, M06-R07
Depends on: M06-T01; M04-T02; M05-T01; M07-T02; M08-T01; M09-T01; accepted D02–D06
Verified by: M06-V01, M13-V04

## What to build

Implement the durable migration state machine, eligible target selection handoff, accepted context
reconstruction, atomic binding commit, bounded attempts, interruption recovery, audit history, and
recoverable/manual/terminal outcomes.

## Scope

Included: durable migration/reconstruction orchestration and outcomes. Excluded: deciding raw protocol
classes, scheduling policy, conversation identity discovery, and storage mechanics.

## Expected behavior

Only accepted eligible cases reconstruct and commit; attempts are bounded, source state is preserved on
failure, restart is idempotent, and client output/tool side effects are never duplicated.

## How to verify

Inject every accepted failure before/after output and kill/fault the process at each transition from
proposed through committed/failed/manual-action. Cover text and tool-bearing turns, complete/incomplete
context, account ownership, unavailable targets, concurrent migration/turns, restart, and idempotent resume.

## Verification cases

Cover every state transition, output/side-effect boundary, context/ownership class, target availability,
concurrent turn/migration, persistence fault, crash point, resume, rollback, and terminal/manual result.

## Required evidence

State-machine transition matrix, durable before/after diffs, crash/restart histories, client output/tool
deduplication assertions, audit timeline, real/mock labels, and `evidence/M06-T02/index.md`.

## Cleanup and rollback

Use isolated stores/upstream; restore real conversation/account fixtures and remove captures/processes.

## Result update

Update M06/M04/M05 contracts and Phase 2 coverage. Complete when M06-V01 accepts every migration and
recovery state with no duplicated output/side effect or destroyed source binding.

## Completion condition

M06-V01 accepts every migration and recovery state with no duplicated output/side effect or destroyed
source binding.
