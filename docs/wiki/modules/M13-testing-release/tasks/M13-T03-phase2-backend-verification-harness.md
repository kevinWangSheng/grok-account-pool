# M13-T03 — Phase 2 backend verification harness

Status: executed
Module: M13
Requirements: M13-R01, M13-R02, M13-R03, M13-R04, M13-R05, M13-R08
Depends on: M13-T01 accepted; reviewed Phase 2 test plan and module contracts
Verified by: M13-V04

## What to build

Extend the evidence harness with isolated durable stores/keys, real HTTP clients, programmable OAuth/token
and upstream services, fake clock, seeded scheduling/account fixtures, concurrency/load drivers, process
kill/crash orchestration, corruption/permission controls, live-event consumers, and assembled coverage
reporting for M01–M09.

## Scope

Included: reusable Phase 2 test infrastructure, fixtures, fault/load/crash controls, evidence, coverage,
redaction, and cleanup. Excluded: implementing M01–M09 product behavior or claiming mocks as upstream facts.

## Expected behavior

Fixtures represent every Phase 2 state and account count, can deterministically inject all declared
failures/transaction kills, reproduce seeds, measure declared thresholds/resources, distinguish real/mock
evidence, reject missing coverage and secret/content canaries, and clean all processes/state.

## How to verify

Self-test every fixture/control with positive and intentional negative cases, repeat recorded seeds in clean
directories, kill child processes at selected points, and scan evidence/cleanup output.

## Verification cases

Cover all account/state/protocol/capacity/storage fixtures, failure and transaction controls, fake time,
concurrency/load, seed replay, real/mock labels, missing coverage, secret/content canaries, and forced cleanup.

## Required evidence

Harness contract/tests, fixture/fault catalog, determinism report, coverage report, secret scan, cleanup
report, sample sanitized bundle, and `evidence/M13-T03/index.md`.

## Cleanup and rollback

Use temporary ports/directories/databases/keys only; force cleanup on failed runs and report leaks.

## Result update

Link accepted harness functions from every Phase 2 verifier. Complete when M13-V04 can independently run
the full Phase 2 test plan reproducibly and secret-safely.

## Completion condition

M13-V04 can independently run the full Phase 2 test plan reproducibly and secret-safely.

## Executed result

Implemented and self-tested on 2026-07-17. The reusable fixtures, controls, reports, negative cases, and
cleanup evidence are recorded in [M13-T03 evidence](../evidence/M13-T03/index.md). Independent acceptance
remains owned by M13-V04 and is still gated on the assembled M01-M09 backend.
