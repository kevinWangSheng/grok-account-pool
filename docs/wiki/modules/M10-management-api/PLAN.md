# M10 — Management API

Status: M10-T01–T04 executed and M10-V01 accepted; T06 account operator contract executed with fresh
task-level review passed; T05 and T07–T09 draft.

## Goal

Provide one versioned, protected, privacy-safe management surface through which the web UI and local tools
can inspect and operate the complete M01–M09 backend without direct storage access or policy bypasses.

## Scope

Included: management HTTP transport, schemas, protection, dashboard, accounts, OAuth, pool controls,
sessions, requests, migrations, quota/usage, settings, backup/restore orchestration, diagnostics,
compatibility, health/readiness, audit, exports, and real-time events.

Excluded: model proxy protocol (M01/M02), owning backend business decisions (M03–M09), browser presentation
(M11), service installation/supervision/upgrade CLI (M12), and direct credential or database access.

## Requirements

- `M10-R01` All management endpoints and events shall use an explicit versioned namespace and schema
  contract, remain separate from model proxy traffic, and expose a compatibility/version response.
- `M10-R02` Management requests, queries, bodies, responses, and events shall be schema-validated; failures
  shall use stable typed error codes, field details, correlation identities, retryability, and truthful
  dependency/degraded information without leaking content or secrets.
- `M10-R03` The management surface shall enforce accepted loopback/request/origin protection, safe methods,
  mutation preconditions, size/rate/concurrency limits, and security headers; every mutation shall be
  attributable and audited.
- `M10-R04` Collection APIs shall support stable cursor pagination, filtering, search, sorting, range, and
  snapshot/concurrency semantics with no duplicate or missing records under documented behavior.
- `M10-R05` Dashboard and pool APIs shall provide internally consistent health, readiness, compatibility,
  account/capacity, traffic, error, request, session, migration, quota, usage, and freshness summaries.
- `M10-R06` Account and OAuth APIs shall expose arbitrary-count account lifecycle, profile/capability,
  authorization, refresh, quota, usage, binding, priority/weight, enable, disable, drain, remove,
  reauthorize, callback, cancel, conflict, and idempotency behavior through M03/M04 contracts.
- `M10-R07` Request, attempt, event, and audit APIs shall provide privacy-safe search, filters, stable
  pagination, causal timelines, retention interaction, redacted export, and real-time correlation.
- `M10-R08` Session and migration APIs shall expose logical identity, fork/source lineage, account binding,
  current-turn state, context/ownership quality, usage, retry/migration history, recovery/manual-action
  state, and concurrency/conflict behavior through M05/M06 contracts.
- `M10-R09` Quota and usage APIs shall expose account/model/session/time aggregates and trends while
  preserving source, quality, freshness, unit, observation time, unknown values, and projection status.
- `M10-R10` Settings APIs shall provide typed validation, defaults/source attribution, concurrent-edit
  protection, restart-required reporting, secret write-only behavior, import/export rules, and audit history.
- `M10-R11` Backup and restore APIs shall orchestrate M09 mechanics with status, metadata, validation,
  preflight, explicit scoped confirmation, idempotency, conflict prevention, progress, failure recovery, and
  audit records; they shall never expose encryption keys or plaintext credentials.
- `M10-R12` Diagnostic, compatibility, health, and readiness APIs shall distinguish healthy, ready,
  degraded, incompatible, blocked, and unavailable states and provide actionable redacted details and
  downloadable diagnostic artifacts.
- `M10-R13` Real-time management delivery shall define event schemas, ordering, cursor resume, duplicate
  handling, retention gaps, bounded backlog, slow consumers, overflow, reconnect, shutdown, and version
  mismatch behavior, with snapshot reconciliation after gaps.

## API and backend boundary

M10 calls reviewed M01–M09 service interfaces. It does not read repositories directly when an owning
module provides a service contract, duplicate scheduler/accounting/migration policy, or translate unknown
backend values into successful defaults. The canonical API schema artifact produced by M10-T01 maps every
resource/mutation/event to its backend owner and M11 consumer.

The reviewed [API/event contract](API_CONTRACT_BASELINE.md) is canonical schema revision `1.0.0`. M10-V01
accepted 45 baseline operations; the registry now also contains post-baseline `getCliConnection` from
M10-T02 plus three executed, not-yet-accepted M10-T06 operator operations. Registry presence is not acceptance.

## Executed implementation evidence

- [M10-T01 evidence](evidence/M10-T01/index.md): canonical schema, real isolated HTTP lifecycle,
  origin/request protection, typed errors, validation, limits, stable signed cursor primitives, mutation
  audit context, generated endpoint registry, and generated typed browser client.
- [M10-V01 evidence](evidence/M10-V01/index.md): accepted 45/45 contract, 35/35 M10 tests, assembled
  restore/restart with an open SSE stream, and the full Node regression with no secret finding.
- [M10-T06 repair evidence](evidence/M10-T06/index.md): executed three-endpoint operator packet with
  injected M03–M08 owner composition, full 960-state Cartesian projection, bounded binding preview,
  account-filtered related collections, typed active-policy scheduling metadata and assembled pagination/
  privacy evidence; fresh task-level review passed and M13-V07 acceptance remains pending.

## Security and privacy

M10 is local-first but not trusted-by-location. Mutations require the accepted request/origin protection and
preconditions. Credentials, authorization codes/state, cookies, prompts/responses, tool arguments/results,
secret settings, encryption keys, and unapproved direct identifiers are excluded from payloads, errors,
events, exports, diagnostics, logs, and evidence. OAuth callback handling follows M03 and exposes only safe
browser results.

## Failure behavior

Validation, protection, not-found, conflict, stale precondition, limit, dependency, degraded,
incompatibility, timeout, cancellation, and internal failures remain distinct. M10 never reports a mutation
as successful before the owning backend transaction commits and never leaves an optimistic client state as
authoritative after rejection.

## Requirement coverage

| Requirement | Owning task | Verification |
|---|---|---|
| M10-R01–R04 | [M10-T01](tasks/M10-T01-management-transport-and-contract.md) | [M10-V01](tasks/M10-V01-management-api.md), M13-V05 |
| M10-R05, R06, R09 | [M10-T02](tasks/M10-T02-dashboard-account-and-oauth-api.md) | [M10-V01](tasks/M10-V01-management-api.md), M13-V05 |
| M10-R04, R07–R09 | [M10-T03](tasks/M10-T03-request-session-migration-and-usage-api.md) | [M10-V01](tasks/M10-V01-management-api.md), M13-V05 |
| M10-R02–R04, R10–R13 | [M10-T04](tasks/M10-T04-settings-backup-diagnostics-and-live-api.md) | [M10-V01](tasks/M10-V01-management-api.md), M13-V05 |
| M10-R01, R02, R04, R05, R09, R12, R13 typed Dashboard snapshot | [M10-T05](tasks/M10-T05-dashboard-snapshot-and-analytics-api.md) | [M13-V06](../M13-testing-release/tasks/M13-V06-dashboard-data-and-ui-acceptance.md) |
| M10-R01, R02, R04, R06–R09, R13 account operator contract | [M10-T06](tasks/M10-T06-account-operator-contract.md) | [M13-V07](../M13-testing-release/tasks/M13-V07-full-product-parity-acceptance.md) |
| M10-R01–R05, R09, R12, R13 Reports API | [M10-T07](tasks/M10-T07-reports-api.md) | [M13-V07](../M13-testing-release/tasks/M13-V07-full-product-parity-acceptance.md) |
| M10-R03, R04, R07, R08, R09, R12, R13 Activity API | [M10-T08](tasks/M10-T08-activity-investigation-api.md) | [M13-V07](../M13-testing-release/tasks/M13-V07-full-product-parity-acceptance.md) |
| M10-R02–R04, R10–R13 Pool/client/System API | [M10-T09](tasks/M10-T09-pool-client-system-contract.md) | [M13-V07](../M13-testing-release/tasks/M13-V07-full-product-parity-acceptance.md) |

## Completion criteria

The versioned schema and every endpoint/event pass contract, protection, validation, privacy, pagination,
concurrency, mutation, audit, export, live-resume, backup/restore, diagnostic, arbitrary-count, performance,
and assembled-backend verification. No M11 workflow requires direct backend or storage access.

The Dashboard extension additionally requires M10-T05/M13-V06 acceptance of the strong snapshot schema,
generated client, source reconciliation and partial/unavailable dependency behavior.

Full-product completion additionally requires M10-T06–T09/M13-V07 acceptance of strong Accounts, Reports,
Activity, Pool, client-access and System contracts without fabricating unsupported cost/API-key features.
