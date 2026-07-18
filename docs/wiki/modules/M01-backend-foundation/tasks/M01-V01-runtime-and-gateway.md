# M01-V01 — Runtime and gateway verification

Status: accepted
Module: M01
Requirements: M01-R01–R09
Depends on: M01-T01 and M01-T02 executed; dependent M02–M09 contracts executable

## What to verify

Independently reproduce runtime, configuration, lock, readiness, stream, limit, shutdown, and assembled
gateway claims without reusing implementation-only assertions as the conclusion.

## Verification procedure

Build clean runtime fixtures, run lifecycle and real-HTTP gateway cases, inject each fault independently,
restart from durable state, and compare wire/state/event/resource results with the declared contracts.

## Verification cases

Repeat positive/negative configuration, dual-writer, partial startup, active-stream shutdown, overload,
slow consumer, cancellation, crash/restart, unsupported version, and complete cross-module request cases.
Challenge correlation completeness, false readiness, leaked resources, and unredacted error alternatives.

## Required evidence

Record commands, clean fixtures, wire/state/event comparisons, resource measurements, rejected cases, and
`evidence/M01-V01/index.md`.

## Cleanup and rollback

Remove isolated processes, ports, locks, and state.

## Result update

Update M01 plan, Phase 2 coverage, and downstream M10/M12 interface inputs.

## Completion condition

Every M01 requirement has independently reproduced evidence and discrepancies are resolved or block acceptance.
