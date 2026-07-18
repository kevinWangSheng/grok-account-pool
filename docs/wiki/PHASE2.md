# Phase 2 — Production backend core

Status: accepted — M01–M09 production packet, module verifiers, real D04/D06 text migration, destructive
D08 lifecycle, and final M13-V04 acceptance passed on 2026-07-18.

## 1. Phase objective

Build and verify the complete production backend that lets supported Grok CLI traffic use an arbitrary
number of user-owned accounts with durable authorization, scheduling, conversation affinity, quota and
usage accounting, observable requests, safe failure handling, migration, encrypted persistence, backup,
restore, and crash recovery.

Phase 2 ends with an assembled backend service and management-ready internal contracts. The web
management API/UI and local service packaging are later phases; their absence does not narrow any M01–M09
requirement implemented here.

## 2. Relationship to Phase 1

Phase 2 planning does not depend on Phase 1 completion. Product requirements, module ownership, data
boundaries, failure classes, task decomposition, deterministic fixtures, and acceptance structure can be
defined while Phase 1 executes.

Phase 2 implementation does depend on accepted Phase 1 conclusions at explicit gates:

| Evidence gate | Phase 2 consumers | What must not be guessed |
|---|---|---|
| D01, D05, D09 | M01, M02, M08 | request sequence, forwarding fields, stream/output boundaries, compatibility behavior |
| D08 | M03, M09 | OAuth identity, refresh rotation, revocation, and durable credential transitions |
| D02–D04 | M04, M05, M06, M09 | conversation identity, context completeness, account ownership, binding keys |
| D07 | M04, M07, M08 | quota/usage sources, exhaustion classes, reset and freshness semantics |
| D06 | M04, M06 | retry, replay, reconstruction, migration, and terminal/manual-action cells |

Work that only establishes reusable runtime or storage mechanics may begin after its own task is reviewed,
but no task may encode an unresolved Phase 1 fact as a production default. A conditional or unsupported
Phase 1 result updates the affected requirement and task before execution.

## 3. Included work and task order

The order below is dependency order, not a prohibition on parallel work after dependencies resolve.

### A. Test and storage foundations

1. M13-T03 builds the Phase 2 assembled-backend verification harness.
2. M09-T01 implements schema, repositories, transactions, locks, and migrations.
3. M09-T02 implements credential encryption, key handling, safe deletion, and permission controls.
4. M01-T01 implements runtime, configuration, lifecycle, health, and graceful shutdown.

### B. Protocol, account, state, and observability contracts

5. M02-E04 and M02-E05 resolve the remaining pre-request conversation-correlation and actual-proxy
   stream/cancellation gates; M02-V02 independently accepts or blocks each result.
6. M02-T01 implements the evidence-backed request/response forwarding, error/usage normalization, and
   compatibility adapter from accepted D09. It may proceed independently of E04/E05 once the reviewed
   M01 request context and shared M02/M08 event envelope are available.
7. M08-T01 implements request, attempt, event, audit, and redaction ingestion after its named D01/D05/D07/D09
   inputs and the shared event envelope are accepted.
8. M02-T02 implements production streaming/backpressure/cancellation after E05 acceptance; M02-T03
   implements client/conversation correlation after E04 acceptance.
9. M03-T01 implements arbitrary-count account state and lifecycle controls.
10. M03-T02 implements OAuth, refresh, reauthorization, revocation, and token access.
11. M05-T02 implements production conversation identity, lifecycle, binding, concurrency, context, and
   ownership state.
12. M05-T01 implements durable restart recovery, session usage linkage, and migration history.
13. M07-T01 implements quota/usage ingestion and the idempotent accounting ledger.

### C. Pool behavior and recovery

14. M07-T02 implements reconciliation, aggregates, freshness, capacity snapshots, and projections.
15. M04-T01 implements eligibility, explainable candidate construction, and selection policy.
16. M04-T02 implements binding, concurrency, cooldown, circuit, drain, and restart-safe scheduling.
17. M06-T01 implements typed failure normalization and the bounded retry/recovery decision engine.
18. M06-T02 implements durable migration and conversation reconstruction.
19. M01-T02 assembles the streaming request gateway across M02–M09.
20. M08-T02 implements searchable history, timelines, retention, export, and live event delivery.
21. M09-T03 implements backup, restore, corruption detection, and crash/upgrade recovery mechanics.

### D. Independent verification and phase acceptance

22. Run each module verifier after its owning tasks execute: M01-V01, M02-V01, M03-V01/V02, M04-V01,
    M05-V01/V02, M06-V01, M07-V01, M08-V01, and M09-V01/V02.
23. M13-V04 verifies the assembled Phase 2 backend and decides phase acceptance.

Tasks in one numbered group may run concurrently only when their own `Depends on` contracts are met. One
module's unit success never substitutes for the assembled acceptance packet.

## 4. Excluded work

- M10 management HTTP API and real-time management transport;
- M11 web management UI;
- M12 installer, supervisor integration, operator CLI, and full upgrade orchestration;
- final cross-version release candidate, UI browser matrix, production-duration soak, and release decision
  owned by M13-T02/M13-V03.

M09 backup/restore and schema migration mechanics are included because durable backend correctness depends
on them. M12 will later expose and operate those mechanics.

## 5. Test strategy

The complete Phase 2 test plan is [PHASE2_TEST_PLAN.md](PHASE2_TEST_PLAN.md). Every implementation task
owns deterministic unit/component cases; module V tasks independently verify module contracts; M13-V04
owns assembled behavior, cross-module invariants, and phase exit evidence.

No real-account test replaces deterministic mock coverage. Real accounts are used only where an upstream
fact or cross-account behavior cannot be established locally, and follow
[REAL_ACCOUNT_TEST_POLICY.md](testing/REAL_ACCOUNT_TEST_POLICY.md).

## 6. Entry criteria

Planning is complete when all included module requirements, task packets, verifiers, dependencies, and
test coverage exist and pass a link/coverage review. The current review is recorded in
[PHASE2_READINESS.md](PHASE2_READINESS.md).

Execution begins task by task. Each task must satisfy `EXECUTION.md`; evidence-conditioned tasks also need
their named D01–D09 conclusions accepted. Phase 1 does not need to stop running before independent Phase 2
planning or reviewed foundation work begins.

## 7. Exit criteria

Phase 2 is accepted only when:

- all included M01–M09 requirements have an accepted implementation task and verifier result;
- supported Grok CLI flows pass through the assembled gateway with forwarding and streaming fidelity;
- account sets 0, 1, 2, 10, 100, and the accepted stress fixture pass without fixed account slots;
- selection, exclusion, affinity, cooldown, drain, retry, migration, and recovery decisions are durable and
  explainable;
- no post-output replay or duplicated tool/side-effect event occurs in the failure matrix;
- authorization, token rotation, credentials, bindings, accounting, request history, backup, restore,
  schema migration, and crash recovery pass their security and consistency checks;
- quota and usage values retain source, freshness, unit, and quality; unknown remains unknown;
- logs, evidence, exports, errors, and persisted non-secret records pass credential and content-redaction
  checks;
- M13-V04 accepts the assembled evidence with no unresolved phase-blocking defect or unverified assumption
  represented as a supported contract;
- module plans, `DISCOVERY.md`, `MODULES.md`, and `PROGRESS.md` reflect the accepted results.
