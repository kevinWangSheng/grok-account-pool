# Phase 3 — Management API and web management UI

Status: planning packet and M11 architecture accepted; verification foundation executed; M10-T01 ready
over the accepted Phase 2 backend.

## 1. Phase objective

Deliver the complete local management plane for the production backend: a versioned, protected management
API and a complete browser UI for accounts, OAuth, pool health, quota, usage, requests, sessions,
migrations, settings, compatibility, diagnostics, backup, restore, and live operational state.

Phase 3 removes routine dependence on editing state files or reading raw logs. It does not reduce the
arbitrary-account product scope, and it preserves unknown, stale, estimated, conditional, and blocked
backend states truthfully.

## 2. Included modules and boundary

- M10 Management API: management transport, schemas, protection, domain resources, mutations, pagination,
  exports, diagnostics, backup/restore orchestration, audit integration, and real-time events.
- M11 Web management UI: complete browser experience over M10 only, including all normal, empty, partial,
  stale, loading, error, recovery, confirmation, and live-update states.
- M13 Phase 3 verification: API contract/security tests, browser end-to-end fixtures, accessibility and
  responsive checks, visual regression evidence, live-event fault injection, and assembled acceptance.

M11 never reads the database, account files, credentials, or backend modules directly. M10 exposes M01–M09
through reviewed service interfaces and never bypasses their transactions, policy, redaction, or audit
contracts.

## 3. Relationship to Phase 2

Phase 2 is accepted. Phase 3 implementation becomes ready by task as each named dependency is executable,
not through one coarse phase-wide switch.

| Phase 2 contract | Phase 3 consumers | Required state before dependent implementation |
|---|---|---|
| M01 management routing, lifecycle, health/readiness, request identity | M10-T01/T04 | reviewed interface; executable implementation for integration |
| M03 account and OAuth lifecycle | M10-T02, M11-T02 | accepted lifecycle/state/error contract; executable implementation for E2E |
| M04 eligibility, selection, controls, reasons | M10-T02/T03, M11-T01/T02/T03 | accepted query/control contract |
| M05 sessions, bindings, recovery state | M10-T03, M11-T03 | accepted identity/state contract |
| M06 failures and migrations | M10-T03, M11-T03 | accepted failure/migration/recovery contract |
| M07 quota, usage, quality, freshness | M10-T02/T03, M11-T01/T02/T03 | accepted accounting/source-quality contract |
| M08 queries, timelines, retention, export, live events | M10-T01/T03/T04, M11-T01/T03/T04 | accepted event/query/redaction contract |
| M09 transactions, settings, audit, backup/restore, security | all M10 tasks; M11-T04 | accepted repositories/security/backup contract |

M11-E01 is accepted and M13-T04 is executed from their contract/fixture work. M10 domain integrations and
assembled browser acceptance use the accepted executable backend dependencies.

## 4. Planned execution order

The order is dependency order; tasks may run concurrently when their own gates are satisfied.

### A. Contracts and test foundations

1. Review this Phase 3 packet and the M10/M11 requirements.
2. Review the versioned M10 API/event contract baseline used by fixtures and generated clients without
   claiming M10 runtime implementation.
3. M11-E01 decides and records the production UI delivery architecture, supported browser fixture policy,
   asset/CSP model, state/live-update model, and test integration without narrowing M11 scope.
4. M13-T04 builds the management API/browser verification harness and negative security/accessibility
   fixtures against the reviewed contract and architecture inputs.
5. M10-T01 implements the versioned management transport, OpenAPI/schema contract, protection, common
   errors, request identity, pagination primitives, audit hooks, and model/management route separation.

### B. Management domain APIs and UI foundation

6. M10-T02 implements dashboard, pool, account, OAuth, quota, account-control, and capacity APIs.
7. M10-T03 implements request, attempt, session, binding, migration, usage, analytics, retention/export, and
   timeline APIs.
8. M10-T04 implements settings, backup/restore orchestration, diagnostics, compatibility, health/readiness,
   and resumable real-time events.
9. M11-T01 implements the application shell, navigation, responsive layout, accessibility foundation,
   API client, typed states, source-quality presentation, and live-update infrastructure.

### C. Complete management experience

10. M11-T02 implements dashboard, pool, accounts, account detail, OAuth, controls, quota, health, capacity,
   bindings, and account usage.
11. M11-T03 implements requests, attempt timelines, sessions, migrations, recovery, usage analytics,
    filtering, pagination, and export.
12. M11-T04 implements settings, backup, restore, compatibility, diagnostics, health/readiness, audit views,
    and protected operational workflows.

### D. Independent verification and phase acceptance

13. M10-V01 verifies API contract, security, resource/query semantics, mutations, audit, and live delivery.
14. M11-V01 verifies UI architecture, accessibility, responsive behavior, visual/state completeness, and all
    browser workflows.
15. M13-V05 independently executes the assembled M10/M11 management-plane acceptance suite and decides
    Phase 3 acceptance.

## 5. Excluded work

- M12 installer, service supervisor integration, operator CLI, log rotation, data-directory administration,
  upgrade orchestration, rollback orchestration, and OS lifecycle integration;
- final release-candidate soak, complete upgrade/rollback rehearsal, and release decision owned by
  M13-T02/M13-V03;
- direct browser access to credentials, databases, filesystem state, or internal backend modules;
- product-scope reductions justified only by missing Phase 2 implementation.

M10/M11 still expose and operate Phase 2 backup/restore and diagnostics mechanics. M12 later makes those
capabilities convenient and reliable at the local-service operations layer.

## 6. Test strategy

The complete test matrix is [PHASE3_TEST_PLAN.md](PHASE3_TEST_PLAN.md). M10/M11 tasks own developer tests;
M10-V01 and M11-V01 independently verify their module contracts; M13-V05 owns cross-module and assembled
browser acceptance. Mock and fixture success never substitutes for an executable Phase 2 integration where
the scenario depends on real backend transactions or state.

## 7. Entry criteria

Planning is complete when:

- M10 and M11 have accepted requirements, full task decomposition, verifier ownership, and completion
  criteria;
- every page and management operation maps to an M10 endpoint/event and backend owner;
- security, privacy, accessibility, browser, pagination, concurrency, performance, live-event, export,
  backup/restore, and destructive-operation cases are covered;
- M13-T04/V05 provide reusable harness and assembled acceptance ownership;
- no unresolved Phase 2 behavior is encoded as a successful UI/API default;
- [PHASE3_READINESS.md](PHASE3_READINESS.md) records task-level execution gates.

Execution starts task by task after the packet review. A planning dependency may be reviewed before its
runtime exists; integration and acceptance still require executable dependencies.

## 8. Exit criteria

Phase 3 is accepted only when:

- every M10/M11 requirement has an accepted implementation and independent verifier result;
- all management resources and mutations are versioned, validated, protected, audited, redacted, and
  separated from model proxy traffic;
- account fixtures 0, 1, 2, 10, and 100 pass API and UI workflows without fixed account slots;
- dashboard, account/OAuth/control, request, session, migration, usage, settings, backup/restore,
  compatibility, diagnostic, health/readiness, audit, and live-update workflows pass end to end;
- loading, empty, partial, stale, unknown, conditional, error, disconnected, permission-denied, conflict,
  recovery, and destructive-confirmation states are complete and truthful;
- stable pagination/cursors, concurrent mutations, idempotency, live resume/gaps/backpressure, export, and
  retention interactions pass without duplication, loss, stale overwrite, or privacy violations;
- no credential, authorization material, prompt/response body, tool argument/result, raw account identifier,
  or secret setting reaches browser state, URLs, logs, errors, exports, screenshots, or evidence outside its
  explicit protected contract;
- supported browser fixtures pass keyboard navigation, focus management, semantic structure, contrast,
  reduced motion, responsive layouts, and automated plus human accessibility review;
- M13-V05 accepts the assembled evidence with no unresolved phase-blocking defect;
- M10/M11/M13 plans, MODULES.md, PROGRESS.md, and compatibility/browser matrices reflect accepted results.
