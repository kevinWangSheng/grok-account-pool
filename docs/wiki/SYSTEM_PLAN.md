# System Plan

Status: product scope accepted; Phase 1 and Phase 2 complete with M13-V04 accepted; Phase 3 executing;
Phase 4 local-operations and final-release planning/readiness complete with no Phase 4 execution started.

The codex-lb-derived management-product completion is planned in
[CODEXLB_FULL_PRODUCT_PARITY.md](CODEXLB_FULL_PRODUCT_PARITY.md),
[FULL_PRODUCT_EXECUTION_PACKET.md](FULL_PRODUCT_EXECUTION_PACKET.md), and
[FULL_PRODUCT_TEST_PLAN.md](FULL_PRODUCT_TEST_PLAN.md). It covers the whole operator product—Dashboard,
Reports, Accounts, Activity, Pool and System—without reducing the existing M01–M13 scope or treating a
Dashboard redesign as complete-product acceptance.

## 1. Product definition

`grok-account-pool` is a complete local service for operating an arbitrary number of user-owned Grok
accounts as one manageable pool. It includes the backend account-pool service, Grok client/protocol
integration, multi-account scheduling, conversation continuity and migration, durable state, usage and
quota accounting, request observability, management APIs, a complete management UI, and local operations.

The product is not limited to two accounts. Two accounts may be the minimum real verification fixture,
but the data model, scheduler, UI, API, and tests must support an arbitrary number of accounts.

## 2. User-visible outcome

The completed product allows the user to:

- add, authorize, reauthorize, disable, drain, and remove Grok accounts;
- see every account's authorization, health, quota, reset time, token refresh, usage, and error state;
- run Grok CLI through the pool without manually choosing an account;
- distribute different conversations across available accounts while preserving conversation affinity;
- recover safely when an account is exhausted, invalid, unavailable, or interrupted;
- inspect sessions, migrations, requests, failures, latency, and token usage;
- configure, diagnose, start, stop, upgrade, back up, and restore the service;
- use a web management interface rather than editing token or state files.

## 3. System context

```text
Grok CLI / supported clients
          │
          ▼
M02 Grok protocol and client integration
          │
          ▼
M01 Backend foundation and request gateway
          │
          ├── M05 Session and conversation continuity
          ├── M04 Multi-account pool and scheduling
          ├── M06 Failure handling and migration
          ├── M07 Quota, usage, and token accounting
          └── M08 Request logs and observability
          │
          ▼
M03 Account and OAuth management ──► Grok upstream accounts
          │
          ▼
M09 Persistence and security

M11 Web management UI ──► M10 Management API ──► backend modules

M12 Local operations controls the complete service lifecycle.
M13 Testing, compatibility, and release verifies every module and end-to-end flow.
```

## 4. Major modules

### M01 — Backend foundation and request gateway

Owns the reliable service runtime used by all backend modules:

- process lifecycle, configuration, startup, graceful shutdown, and single-instance behavior;
- HTTP server, request pipeline, request identity, common errors, limits, and timeouts;
- internal module lifecycle, health, readiness, and version/schema coordination;
- separation between model proxy traffic and management traffic.

It provides infrastructure. Grok protocol semantics, scheduling, and account policy belong to their own
modules.

### M02 — Grok protocol and client integration

Owns complete compatibility between supported clients and the Grok upstream:

- Grok CLI wrapper and stable client/session identity;
- new, continue, resume, and fork conversation behavior;
- supported Grok methods, paths, headers, bodies, and auxiliary session/trace requests;
- SSE streaming, cancellation, protocol errors, and client/upstream version compatibility;
- a versioned protocol contract and compatibility detection.

### M03 — Account and OAuth management

Owns the lifecycle of an arbitrary number of accounts:

- OAuth PKCE authorization, callback, deduplication, and reauthorization;
- enable, disable, drain, remove, label, priority, and weight controls;
- access-token caching, refresh-token rotation, refresh failures, and authorization validity;
- account profile, plan/capability metadata, last authorization, refresh, usage, and error state.

### M04 — Multi-account pool and scheduling

Owns selection and capacity management across all configured accounts:

- account eligibility and health-aware candidate sets;
- configurable scheduling using affinity, quota, load, priority, weight, and availability;
- new-conversation assignment and deterministic conversation stickiness;
- concurrency limits, cooldowns, circuit breaking, recovery, drain, and manual selection;
- transactional assignment, explainable selection reasons, and restart-safe bindings.

The module is multi-account by design; no production behavior may assume exactly two accounts.

### M05 — Session and conversation continuity

Owns the durable identity and lifecycle of logical conversations:

- local route identity, Grok session identity, and their mapping;
- conversation creation, continuation, resume, fork, completion, and cleanup;
- session-to-account binding and current-turn state;
- context-completeness and upstream account-ownership information;
- session usage totals, migration history, restart recovery, and concurrency control.

### M06 — Failure handling and account migration

Owns system behavior when the selected account or upstream request fails:

- typed handling for authorization, ownership, quota, timeout, network, server, cancellation, and stream
  failures;
- account cooldown, invalidation, recovery probes, and bounded retry decisions;
- replay-safety and context-completeness checks;
- safe pre-stream account migration and conversation reconstruction when required;
- explicit post-stream recovery without duplicated text, tools, or external side effects;
- migration transactions, limits, outcomes, and audit history.

### M07 — Quota, usage, and token accounting

Owns all capacity and consumption data:

- total, remaining, and consumed quota per account;
- quota reset time, refresh cadence, plan/tier, and exhaustion history;
- request counts and input, output, reasoning, cached, and total tokens;
- aggregation by account, model, session, and time range;
- usage trends and projected exhaustion;
- explicit data-source quality: `authoritative`, `derived`, `estimated`, or `unknown`.

The UI and scheduler must never present locally estimated quota as authoritative upstream data.

### M08 — Request logs and observability

Owns the operational record of requests and system events:

- request identity, timestamps, paths, model, session, selected account, and selection reason;
- response status, error class, latency, first-byte time, stream duration, and token usage;
- retry, cancellation, migration, source/target account, and outcome timelines;
- structured logs, search, filters, retention, export, and real-time event delivery;
- redaction and default exclusion of credentials, prompts, and model response bodies.

### M09 — Persistence and security

Owns durable and protected system state:

- accounts, credentials, account status, quota snapshots, usage, requests, sessions, bindings, migrations,
  audit events, settings, and schema versions;
- database transactions, consistency, locks, migrations, corruption detection, backup, and restore;
- encrypted credentials, protected key material, file permissions, retention, and safe deletion;
- crash recovery and one authoritative writer.

### M10 — Management API

Owns the programmatic management surface used by the UI and local tools:

- dashboard, account, OAuth, session, quota, usage, request-log, migration, settings, diagnostic, health,
  and readiness APIs;
- pagination, filtering, search, validation, typed errors, and real-time events;
- management-operation protection and audit records;
- a clear boundary from model proxy endpoints.

### M11 — Web management UI

Owns the complete visual management experience:

- dashboard for pool, quota, traffic, token, error, session, and service health summaries;
- account list/detail, OAuth actions, status, quota, reset, token refresh, usage, bindings, and controls;
- request-log search and per-request timeline;
- session list/detail, account binding, token usage, migration history, and recovery state;
- usage analytics by account, model, session, and time;
- settings, backup, compatibility, and diagnostic views;
- live updates, loading/empty/error states, and clear authoritative-versus-estimated labels.

### M12 — Local operations and maintenance

Owns installation and long-running service operation:

- start, stop, status, doctor, backup, restore, and configuration commands;
- local service supervision, restart behavior, log rotation, and data-directory management;
- upgrades, schema migration, compatibility preflight, rollback, and configuration import/export;
- operational diagnostics and actionable failure reporting.

### M13 — Testing, compatibility, and release

Owns proof that the complete product works:

- unit, component, mock-upstream, integration, UI end-to-end, and real-upstream testing;
- arbitrary-count simulated-account tests and multi-account real verification;
- concurrency, quota exhaustion, migration, cancellation, disconnect, token rotation, crash, and restore
  scenarios;
- Grok CLI compatibility matrix, upgrade/rollback rehearsal, and long-running soak tests;
- release evidence and complete-system acceptance criteria.

## 5. Cross-module contracts

### Multi-account contract

- Account count is dynamic and unbounded by the application model.
- Every account has an explicit lifecycle and eligibility state.
- Scheduling operates on logical conversations, not unrelated individual HTTP requests.
- Every selection, exclusion, cooldown, and migration has an explainable recorded reason.

### Conversation migration contract

- Migration is a first-class session operation, not an incidental retry.
- Before response output, migration may retry only when the request is replay-safe and context-complete.
- After output begins, the same turn is never silently replayed.
- Tool calls and external side effects are never automatically duplicated.
- When seamless continuation is impossible, the system exposes a truthful recoverable state.

### Quota and usage contract

- Quota, reset time, and token counts preserve their source and confidence.
- Unknown values remain unknown instead of being fabricated.
- Usage events feed account views, session views, scheduling, dashboards, and historical reports from one
  consistent accounting model.

### Security and privacy contract

- Credentials are encrypted at rest and never enter logs.
- Prompts and model response bodies are not retained by default.
- Management mutations are protected and audited.
- Account identifiers shown outside account-management views are redacted or pseudonymous where possible.

### Compatibility contract

- Supported operating systems, runtime versions, Grok CLI versions, browsers, and upstream observation
  dates are explicit rather than implied by one successful run.
- Detected unsupported protocol versions fail or warn according to an accepted contract.
- Undetectable upstream behavior changes are handled through reproducible compatibility probes and
  truthful diagnostics.

### Verification and evidence contract

- External and protocol facts are established by executable evidence tasks and independently reviewable
  evidence, not by assumptions embedded in implementation tasks.
- Mock-upstream evidence proves deterministic product behavior; real-upstream evidence proves external
  behavior. Neither is presented as the other.
- Account-count fixtures cover zero, one, two, and larger simulated sets where relevant. Fixture size does
  not reduce the arbitrary-count product requirement.
- Performance, concurrency, resource, retention, compatibility, and recovery acceptance thresholds are
  defined in the owning module plan before dependent implementation tasks become ready.

## 6. Module dependency map

- M01 is the runtime foundation for all backend modules.
- M02 defines the protocol and session signals consumed by M04, M05, M06, M07, and M08.
- M03 depends on M09 for credential storage and supplies eligible identities to M04.
- M04 depends on M03, M05, M07, and M09.
- M05 depends on M02 and M09, and supplies conversation state to M04 and M06.
- M06 depends on M02, M04, M05, M07, M08, and M09.
- M07 consumes upstream/account/request data from M02, M03, and M08, and supplies capacity data to M04.
- M08 receives events from every backend module and persists through M09.
- M10 exposes M01 through M09 to management clients.
- M11 consumes M10 only; it does not access storage or credentials directly.
- M12 operates the assembled service and its data lifecycle.
- M13 verifies every module individually and the complete assembled system.

## 7. Whole-product completion standard

The project is complete only when:

- all 13 module plans and their required tasks are complete;
- an arbitrary number of accounts is supported by schema, API, scheduler, and UI;
- multiple real accounts pass scheduling, affinity, quota, failure, and migration scenarios;
- the supported Grok protocol and CLI compatibility matrix passes;
- quota, refresh time, requests, token usage, sessions, and migrations are visible and correctly labelled;
- credentials, state, logs, backup, restore, upgrade, and crash recovery pass security and operational tests;
- the complete management UI and API pass functional and end-to-end verification;
- long-running and upgrade/rollback verification passes;
- remaining unsupported or unknowable upstream data is explicitly represented rather than hidden.

## 8. Planning structure below this document

This file is the only top-level system plan. It is extended by adding or changing major modules here.

Each major module will receive a separate module plan under `docs/wiki/modules/`. A module plan defines:

- module goal and user-visible capabilities;
- scope, submodules, domain state, interfaces, dependencies, and failure behavior;
- complete functional requirements owned by the module;
- module-specific decisions, assumptions, and risks;
- module completion criteria and unresolved product decisions;
- links to the module's task files.

Tasks will be created only after the owning module's requirements are decomposed. Every task must state:

- what must be built or changed;
- which requirements it satisfies;
- dependencies, scope, and expected observable behavior;
- how it will be verified;
- the exact scenarios and failure cases to verify;
- required commands, runtime evidence, or human checks;
- the condition for calling the task complete.

Implementation tasks and verification tasks may be separate, but no implementation task is accepted
without its linked verification evidence.

## 9. Phase planning

[PHASE1.md](PHASE1.md) discovers and accepts or explicitly blocks the protocol, identity, migration, quota,
OAuth, and compatibility facts. [PHASE2.md](PHASE2.md) uses those facts at explicit evidence gates to build
the complete M01–M09 production backend. [PHASE3.md](PHASE3.md) builds the complete M10 management API and
M11 web management UI over reviewed and executable backend contracts, with M13 assembled management-plane
acceptance. Phase 3 planning and independent contract/browser harness work may proceed while Phase 2
executes; integration still waits for each named executable backend dependency.

[PHASE4.md](PHASE4.md) formally owns M12 local operations and M13-T02/M13-V03 final release acceptance.
Phase 4 planning is complete and does not depend on Phase 3 completion. M12 tasks become ready from their
named M01/M09/M10/M11 dependencies; Phase 3 is not a coarse global execution gate. Complete operational
integration, immutable payload verification, soak, upgrade/rollback rehearsal, and final release acceptance
still wait for the exact Phase 3 outputs or complete M01–M12 release candidate named by their tasks. Module
numbering defines ownership, not mandatory execution order.

Phase 2, Phase 3, and Phase 4 test levels, fixtures, scenario suites, non-functional thresholds, evidence,
and cleanup are defined in [PHASE2_TEST_PLAN.md](PHASE2_TEST_PLAN.md),
[PHASE3_TEST_PLAN.md](PHASE3_TEST_PLAN.md), and [PHASE4_TEST_PLAN.md](PHASE4_TEST_PLAN.md). Cross-module
questions and blocking relationships are tracked in [DISCOVERY.md](DISCOVERY.md); phase readiness is
recorded in the matching readiness packet. Planning does not mark exploratory code as completed product
implementation.
