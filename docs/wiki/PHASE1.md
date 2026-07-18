# Phase 1 — Protocol and behavior discovery

Status: execution complete with explicit evidence blockers; M13-V01 accepted 2026-07-17.

## 1. Phase objective

Establish the external protocol, conversation identity, account authorization, quota, streaming, failure,
replay, and cross-account migration facts needed to plan production interfaces and implementation tasks
without embedding unverified upstream assumptions.

Phase 1 delivers accepted evidence and contracts. It does not deliver the production account pool,
scheduler, persistence layer, management API, UI, operations, or release candidate.

## 2. Included work

| Order | Task | Purpose | Verification |
|---:|---|---|---|
| 1 | [M13-T01](modules/M13-testing-release/tasks/M13-T01-evidence-harness-and-matrices.md) | Plan and later build the evidence harness, mock upstream, redaction/coverage checks, and shared matrices | [M13-V02](modules/M13-testing-release/tasks/M13-V02-evidence-harness.md) |
| 2 | [M13-V02](modules/M13-testing-release/tasks/M13-V02-evidence-harness.md) | Independently verify the harness before it is used as evidence infrastructure | task completion criteria |
| 3 | [M02-E01](modules/M02-grok-protocol/tasks/M02-E01-request-and-conversation-matrix.md) | Discover request sequences, versions, and conversation signals | [M13-V01](modules/M13-testing-release/tasks/M13-V01-first-discovery-packet.md) |
| 4 | [M03-E01](modules/M03-account-oauth/tasks/M03-E01-oauth-and-token-lifecycle.md) | Discover OAuth, refresh, rotation, revocation, and account-identity behavior | [M13-V01](modules/M13-testing-release/tasks/M13-V01-first-discovery-packet.md) |
| 5 | [M02-E02](modules/M02-grok-protocol/tasks/M02-E02-stream-cancellation-and-errors.md) | Discover streaming, cancellation, disconnect, and error boundaries | [M13-V01](modules/M13-testing-release/tasks/M13-V01-first-discovery-packet.md) |
| 6 | [M02-E03](modules/M02-grok-protocol/tasks/M02-E03-compatibility-and-forwarding-contract.md) | Establish forwarding and compatibility rules from accepted observations | [M13-V01](modules/M13-testing-release/tasks/M13-V01-first-discovery-packet.md) |
| 7 | [M05-E01](modules/M05-session-continuity/tasks/M05-E01-conversation-identity-and-context.md) | Establish identity, context completeness, ownership, and concurrency facts | [M13-V01](modules/M13-testing-release/tasks/M13-V01-first-discovery-packet.md) |
| 8 | [M07-E01](modules/M07-quota-usage/tasks/M07-E01-quota-usage-and-exhaustion-sources.md) | Establish quota, reset, usage, plan, and exhaustion sources | [M13-V01](modules/M13-testing-release/tasks/M13-V01-first-discovery-packet.md) |
| 9 | [M06-E01](modules/M06-failure-migration/tasks/M06-E01-replay-and-migration-boundaries.md) | Establish safe retry, replay, and migration boundaries | [M13-V01](modules/M13-testing-release/tasks/M13-V01-first-discovery-packet.md) |
| 10 | [M13-V01](modules/M13-testing-release/tasks/M13-V01-first-discovery-packet.md) | Challenge and verify the complete discovery packet | task completion criteria |

Orders 4 and 5–8 may run in parallel only when their explicit dependencies and fixtures are satisfied.
M06-E01 runs after M02-E02, M05-E01, and M07-E01. M13-V01 runs after every discovery task has an executed
result.

## 3. Excluded and later work

The following planned tasks are not Phase 1:

- M03-T01 and M03-V01: production account model and lifecycle controls;
- M05-T01 and M05-V01: production durable session recovery;
- M13-T02 and M13-V03: final release, soak, upgrade, rollback, and release review;
- all future M01, M04, M08, M09, M10, M11, and M12 implementation tasks.

They remain in their owning module plans but do not affect Phase 1 completion.

## 4. Phase test strategy

### Test basis

- accepted top-level product scope and cross-module contracts in `SYSTEM_PLAN.md`;
- discovery requirements in M02, M03, M05, M06, M07, and M13 module plans;
- current exploratory proxy behavior as a source of questions, not accepted product evidence;
- observed external behavior produced by Phase 1 tasks.

### Test levels and methods

- **Static planning review:** check requirement, task, verification, evidence, and dependency coverage before
  a task becomes ready.
- **Deterministic local verification:** use a programmable mock upstream and synthetic fixtures for stream,
  failure, cancellation, malformed response, concurrency, and account-count behavior.
- **Exploratory real-upstream testing:** use bounded experiment charters for behavior that cannot be known
  from local fixtures, following the real-account policy.
- **Contract comparison:** compare repeated flows and supported versions to distinguish stable,
  conditional, unsupported, and inconclusive behavior.
- **Independent packet verification:** M13-V02 verifies the harness; M13-V01 challenges the external
  conclusions and their requirement updates.

Phase 1 plans test conditions and experiment charters. It does not require future implementation test code
or fabricated deterministic assertions for upstream facts that remain unknown.

### Environment and fixtures

- version fixtures are recorded in [VERSION_FIXTURES.md](testing/VERSION_FIXTURES.md);
- real-account handling follows [REAL_ACCOUNT_TEST_POLICY.md](testing/REAL_ACCOUNT_TEST_POLICY.md);
- account-count cases follow [ACCOUNT_COUNT_MATRIX.md](testing/ACCOUNT_COUNT_MATRIX.md);
- streaming and failure boundaries follow [FAILURE_INJECTION_CATALOG.md](testing/FAILURE_INJECTION_CATALOG.md);
- compatibility results follow [COMPATIBILITY_MATRIX.md](testing/COMPATIBILITY_MATRIX.md);
- evidence bundles follow [EVIDENCE_INDEX.md](templates/EVIDENCE_INDEX.md).

### Result and evidence rules

- External-behavior tasks conclude `supported`, `conditional`, `unsupported`, or `inconclusive` according
  to their predeclared outcome rules.
- Mock evidence proves deterministic system reactions; real-upstream evidence establishes external facts.
- Checked evidence contains no credentials, authorization codes, raw prompts, or raw responses by default.
- Unavailable account counts, plan classes, or upstream conditions remain conditional or inconclusive;
  they do not reduce the complete product scope.
- Every accepted result updates its module plan, affected requirements/tasks, `DISCOVERY.md`, and
  `PROGRESS.md`.

### Responsibilities

- The task executor records environment, procedure, observations, cleanup, and evidence.
- The named verifier checks predeclared cases and challenges alternative explanations.
- A result that would remove or materially weaken an accepted product capability returns to product review;
  verification alone does not silently redefine scope.

## 5. Entry criteria

Phase 1 execution may start when:

- the Phase 1 scope and module discovery requirements are accepted;
- M13-T01 remains `ready` after a current-workspace readiness check;
- its planned verifier M13-V02, evidence rules, fixture categories, cleanup, and completion conditions exist;
- execution is explicitly authorized for a later turn.

Each later task independently passes the readiness conditions in `EXECUTION.md`; Phase 1 entry does not
automatically make every dependent task ready.

## 6. Exit criteria

Phase 1 is complete only when:

- M13-T01 is verified by M13-V02;
- every Phase 1 discovery task has an executed result and required sanitized evidence;
- M13-V01 has verified or explicitly rejected each discovery conclusion;
- no unresolved `inconclusive` result is being treated as a production contract;
- supported, conditional, unsupported, and remaining unknown behavior is written back to module plans;
- all D01–D09 entries in `DISCOVERY.md` reference their accepted result or an explicit follow-up/blocker;
- downstream M01, M04, M08, and M09 planning inputs are sufficiently defined or explicitly blocked;
- `PROGRESS.md` accurately records verified and accepted state.

Phase 1 may end with a truthful unsupported or blocked product capability. It may not end by converting an
unverified assumption into an implementation requirement.

The accepted Phase 1 blockers have executable follow-ups rather than reopening Phase 1: M02-E04 owns D01
pre-request conversation correlation, M02-E05 owns D05 actual-proxy streaming/cancellation, and M02-V02
independently verifies both results.

## 7. Coverage matrix

| Phase goal | Requirements | Owning task | Planned conditions | Verifier | Required exit evidence |
|---|---|---|---|---|---|
| Evidence infrastructure | M13-R01–R06 | M13-T01 | positive/negative coverage, secret detection, permissions, deterministic mock boundaries, account sets | M13-V02 | harness report, redaction/coverage results, fixture catalog |
| Request and conversation protocol | M02-R01–R03, M02-R08; M05-R01, R03 | M02-E01 | new, continue, concurrent, resume, fork, tool-bearing, version comparison | M13-V01 | ordered call matrix and candidate-identity comparison |
| Streaming and errors | M02-R02, R04, R05, R08; M06-R01, R04 | M02-E02 | success, delay, cancel, disconnect, malformed stream, timeout, 4xx/429/5xx at output boundaries | M13-V01 | boundary and normalized-error matrix |
| Forwarding and compatibility | M02-R01, R02, R06, R07 | M02-E03 | credential/hop-by-hop fields, extensions, direct-vs-proxy behavior, version changes | M13-V01 | forwarding table and compatibility result |
| OAuth and token lifecycle | M03-R01, R03–R05, R07, R08 | M03-E01 | authorize, deny, state misuse, reauthorize, rotate, concurrent refresh, revoke, interruption | M13-V01 | redacted transition and recovery matrix |
| Conversation identity and context | M05-R01–R06 | M05-E01 | concurrent identities, continue, resume, fork, restart, overlapping turns, ownership, context shape | M13-V01 | identity/state/context/ownership matrices |
| Quota and accounting sources | M07-R01–R08 | M07-E01 | success fields, plan metadata, exhaustion, transient limits, reset, retries, duplicates/missing usage | M13-V01 | source-quality and accounting matrix |
| Replay and migration safety | M06-R01–R08 | M06-E01 | each failure/output boundary, text/tool turns, cross-account reconstruction, interrupted migration | M13-V01 | replay/migration eligibility and crash matrix |
| Complete discovery acceptance | M13-R01–R06 | M13-V01 | coverage, reproduction, alternative explanations, redaction, module result updates | completion criteria | verifier report and updated planning state |

This matrix establishes planning traceability. Detailed test scripts and runtime results are execution-stage
artifacts.
