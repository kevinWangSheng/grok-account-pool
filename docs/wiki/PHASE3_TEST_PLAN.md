# Phase 3 test plan — Management API and web management UI

Status: reviewed; M13-T04 contract/browser harness executed; product and assembled cases become ready with
their owning implementation tasks and named Phase 2 contracts.

## 1. Ownership and test levels

| Level | Required proof | Primary owner |
|---|---|---|
| Static contract | requirement-to-endpoint-to-page-to-task-to-verifier coverage; no hidden backend access | readiness review |
| API unit/component | schemas, validation, typed errors, authorization, pagination, idempotency, redaction | M10 tasks |
| API integration | real HTTP plus executable M01–M09 services, durable state, transactions, audit, event cursors | M10-V01 |
| UI component | all visual/data states, keyboard/focus, source-quality labels, responsive behavior | M11 tasks |
| Browser end to end | complete user workflows against real M10 HTTP/event surfaces | M11-V01 |
| Assembled management plane | M10/M11 over the assembled Phase 2 backend with fault injection | M13-V05 |
| Security/privacy | origin/request protection, secret/content canaries, URL/log/export/browser-state scans | M10/M11 verifiers and M13-V05 |
| Accessibility/visual | automated rules, keyboard/manual checks, focus, contrast, reduced motion, visual baselines | M11-V01 and M13-V05 |
| Performance/resilience | API/UI latency, large datasets, concurrent mutations, live backlog, reconnect/gap behavior | M10/M11 verifiers and M13-V05 |

## 2. Fixture matrix

- Account counts: 0, 1, 2, 10, 100, plus the accepted large UI/API fixture of 1,000 accounts,
  10,000 requests, 1,000 sessions, and 10,000 events; no production limit is inferred from a fixture size.
- Account states: pending authorization, active, disabled, draining, cooldown, circuit-open, exhausted,
  authorization-invalid, removed/tombstoned, and recovery-probe eligible.
- Data quality: authoritative, derived, estimated, unknown, fresh, stale, missing, delayed, contradictory,
  and conditionally supported.
- Requests/sessions: empty, one, multi-page, concurrent writes, retries, cancellation, partial output,
  tool/side-effect, migration success/failure/interrupted, orphan/corrupt reference, retention deletion, and
  restart recovery.
- API failures: validation, unauthenticated/unprotected request, forbidden origin, not found, conflict,
  stale precondition, rate/queue limit, dependency unavailable, degraded, timeout, internal typed error, and
  schema/version mismatch.
- UI viewport/input: supported desktop and narrow layouts, keyboard-only, pointer, reduced motion, high
  zoom, empty/loading/partial/error/disconnected states, and slow/live reconnect.
- Security canaries: credentials, OAuth codes/state, cookies, prompt/response text, tool arguments/results,
  raw account identifiers, secret settings, and filesystem paths.

## 3. Required API suites

### Transport, schemas, and protection

- Enforce the versioned management namespace and keep it distinct from model proxy endpoints.
- Validate request/query/body/response/event schemas and produce stable machine-readable typed errors.
- Enforce accepted loopback/request/origin protection, mutation preconditions, request size/rate/concurrency
  limits, and audit correlation without exposing protection material.
- Generate and validate the OpenAPI/schema artifact; reject undocumented endpoint or response drift.

### Query consistency and scale

- Verify stable cursor pagination under concurrent inserts, updates, retention, and deletion with no duplicate
  or missing records within the documented snapshot semantics.
- Exercise account, request, session, migration, usage, and audit collections at 0/1/2/10/100 and the large
  fixture with filters, search, sorting, range, cursor, detail, and export.
- Preserve source, quality, freshness, unit, observation time, unknown fields, redacted identities, and
  causal/request/attempt/session linkages.

### Mutations and workflows

- Authorize, callback, cancel, reauthorize, enable, disable, drain, remove, priority/weight update, manual
  selection/control, and conflict/idempotency cases through M03/M04 contracts.
- Exercise settings validation, concurrent edits, restart-required reporting, write-only secrets, backup
  creation/download metadata, restore preflight/confirmation/conflict/failure/recovery, and audit records.
- Prove M10 never mutates storage directly when an owning M01–M09 service contract exists.

### Live events

- Verify ordered delivery, cursor resume, reconnect, duplicate suppression, retention gap, slow consumer,
  bounded backlog, overflow, authorization change, shutdown, and version mismatch.
- Reconcile live state with snapshot/query state after reconnect or gap; never silently retain an optimistic
  mutation that the backend rejected.

## 4. Required UI suites

### Application shell and global states

- Verify navigation, deep links, refresh, unknown routes, page titles, focus restoration, global health,
  compatibility/degraded banners, live connection state, error boundaries, and recovery actions.
- Cover loading, skeleton, empty, partial, stale, unknown, disconnected, retrying, forbidden, conflict,
  validation, dependency failure, and terminal states without blank or misleading pages.

### Dashboard, pool, accounts, and OAuth

- Display pool/service health, capacity, traffic, token, error, session, quota, usage, and freshness summaries
  from consistent API snapshots.
- Exercise account list/detail, labels, plan/capability, authorization, refresh, quota/reset, usage, bindings,
  errors, priority/weight, enable/disable/drain/remove, reauthorize, and OAuth cancel/failure/recovery.
- Distinguish authoritative, derived, estimated, unknown, stale, conditional, exhausted, and transient limit
  states visually and semantically.

### Requests, sessions, migrations, and analytics

- Search/filter/page/export requests and inspect causal attempt/selection/stream/error/retry/migration/usage
  timelines without exposing retained content.
- Inspect sessions, account binding, current turn, context/ownership quality, usage, fork lineage, migration
  history, recovery/manual-action state, and restart recovery.
- Verify usage charts/tables by account/model/session/time and accessible alternatives for every chart.

### Settings, backup, restore, compatibility, and diagnostics

- Validate settings inline and server-side, surface restart requirements, prevent secret readback, handle
  concurrent edits, and preserve rejected edits visibly.
- Require an explicit scoped confirmation for destructive restore/remove actions; display exact effect,
  current preflight result, progress, failure, recovery, and audit identity.
- Present compatibility, health/readiness/degraded state, dependency diagnostics, redacted downloadable
  diagnostics, audit events, backup history, and restore validation truthfully.

## 5. Accessibility, responsive, and browser acceptance

- Target WCAG 2.2 AA for applicable success criteria and record automated plus human exceptions explicitly.
- Every workflow is operable by keyboard with visible focus, logical order, correct modal focus containment
  and restoration, semantic names/roles/states, non-color-only meaning, reduced-motion support, and
  accessible validation/error summaries.
- At 200% zoom and the declared narrow viewport, no required control, data meaning, confirmation, error, or
  recovery action is lost; dense tables provide a usable responsive strategy.
- Browser versions are recorded at execution. The accepted support matrix must include the current local
  browser fixture and at least one independently rendered browser engine before Phase 3 acceptance.

## 6. Predeclared non-functional thresholds

- API list/detail mutation p95 overhead, excluding an explicitly measured backend dependency, must be at or
  below 100 ms for the 100-account fixture and 250 ms for the accepted large dataset fixture.
- Default list page size is bounded by the API contract; no browser page fetches an unpaginated arbitrary
  collection. A single JSON page/event batch must stay at or below 1 MiB unless an explicit streamed export
  contract applies.
- Initial application shell plus current-route production assets must stay at or below 500 KiB compressed;
  route-level code/data are loaded on demand and reported separately.
- After the shell is cached, route navigation p95 excluding API dependency time must be at or below 150 ms
  on the recorded local execution machine.
- A live event must appear in the visible subscribed view within 500 ms p95 after M08 publication under the
  declared normal-load fixture; reconnect must resume or declare a gap within two seconds.
- A 100-account list, 10,000-request dataset, 1,000-session dataset, and 10,000-event live/replay fixture must
  complete without browser out-of-memory, unbounded DOM growth, unbounded event backlog, or lost cursor.

Threshold changes require planning review before execution. A failed run does not retroactively weaken the
threshold or reduce product scope.

## 7. Security and privacy acceptance

- Scan API payloads, browser storage/state, DOM, URLs/history, console, network metadata, screenshots,
  exports, diagnostics, logs, errors, and evidence for every security canary.
- Verify no OAuth token/code/state, refresh/access token, cookie, secret setting, prompt/response content,
  tool argument/result, or unapproved direct account identifier is exposed.
- Verify cross-origin mutation rejection, request protection expiry/replay, unsafe redirect rejection,
  clickjacking/content-policy controls, write-only secret behavior, and safe downloadable filenames/content.
- Every management mutation and destructive preflight/confirmation/result is audit-correlated.

## 8. Evidence, pass rules, and cleanup

- Each suite records environment, backend/API/UI/schema versions, browser/viewport, fixture seed/count/state,
  commands, thresholds, artifacts, redactions, and cleanup.
- Deterministic failures reproduce from a recorded seed. Flaky tests fail until their cause or explicit
  product handling is accepted.
- Screenshot evidence uses synthetic/redacted data and covers normal plus critical negative states; visual
  success never substitutes for semantic/accessibility checks.
- M10/M11 pass only through their independent verifiers. Phase 3 passes only through M13-V05.
- All runs use temporary ports, data stores, keys, accounts, browser profiles, downloads, backups, and
  screenshots. Cleanup verifies no child process, server, socket, browser context, or test data remains.
