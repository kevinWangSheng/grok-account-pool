# M01-T01 — Runtime lifecycle and configuration

Status: executed
Module: M01
Requirements: M01-R01, M01-R02, M01-R03, M01-R07, M01-R08
Depends on: reviewed M01 plan; M09 single-writer and schema-version interface
Verified by: M01-V01

## What to build

Implement typed configuration, module startup/shutdown, process/data-directory locking, admission and drain
lifecycle, health/readiness/degraded reporting, and separate model/management route classes.

## Scope

Included: runtime configuration, lifecycle, locks, health/readiness, and route-class infrastructure.
Excluded: protocol, scheduling, recovery, and storage business behavior owned by M02–M09.

## Expected behavior

- Validate defaults, files, environment overrides, paths, limits, secrets, and incompatible combinations.
- Start dependencies in declared order; become ready only after required compatibility/schema checks pass.
- Stop admission, drain bounded work, cancel remaining streams, flush durable state/events, and close safely.
- Reject a second writer and surface typed startup/module failures without secret-bearing diagnostics.

## How to verify

Use temporary data directories, ports, fake modules/clocks, injected startup/shutdown failures, concurrent
processes, malformed configuration, old/new schema versions, active streams, and forced deadlines.

## Verification cases

- Default/override precedence and every invalid boundary fail deterministically.
- Startup rollback leaves no ready endpoint or stale writer lock; lock loss becomes unhealthy.
- Readiness differs from liveness/degraded/compatibility state.
- Graceful and forced shutdown have bounded, observable results with no admitted work after drain starts.
- Route classes keep limits, protection hooks, and event classification separate.

## Required evidence

Configuration matrix, lifecycle/fault output, two-process lock result, shutdown timeline, redacted diagnostics,
and `evidence/M01-T01/index.md`.

## Cleanup and rollback

Remove temporary directories, sockets, ports, locks, keys, and processes. Do not use the retained account
store.

## Result update

Update M01 coverage and unblock M01-T02/M13-V04 after acceptance.

## Completion condition

All lifecycle, configuration, readiness, writer-lock, and bounded shutdown cases are accepted by M01-V01.

## Executed result

Implemented on 2026-07-17 after reviewing the M09 writer/schema-version interface. Typed/source-attributed
configuration, cross-process writer exclusion, schema preflight, ordered startup/rollback, health/readiness,
bounded drain/forced cancellation, reverse shutdown, redacted diagnostics, and separate route profiles pass
the 11-case task suite. See [M01-T01 evidence](../evidence/M01-T01/index.md). M01-T02 subsequently executed
and M01-V01 accepted the assembled runtime/gateway.
