# Phase 2 test plan — Production backend core

Status: accepted — local assembled, real D04/D06 text migration, destructive D08 lifecycle, and final
M13-V04 verification passed on 2026-07-18.

## 1. Purpose and ownership

This plan verifies the full M01–M09 backend rather than only individual code paths. Implementation tasks
own developer tests, module V tasks own independent contract verification, and M13-V04 owns assembled
phase acceptance. M13-T03 supplies reusable fixtures, fault controls, isolated stores, evidence checks,
load drivers, and crash orchestration.

## 2. Test levels

| Level | Required proof | Primary owner |
|---|---|---|
| Static contract | requirement/task/verifier/dependency coverage; no unresolved D01–D09 fact encoded as truth | task readiness review |
| Unit | state machines, classifiers, policy functions, redaction, accounting math, serialization | owning T task |
| Component | module behavior against fake clock, fake upstream, isolated repository, and fault injection | owning T and module V |
| Storage integration | real database driver, transactions, locks, migrations, encryption, corruption, restart | M09-V01/V02 |
| Mock-upstream integration | complete proxy stream, cancellation, failure, retry, selection, migration, accounting | M01/M02/M04/M06/M07 verifiers |
| Assembled backend | M01–M09 in one process boundary with real HTTP and durable state | M13-V04 |
| Real upstream | accepted supported flows, OAuth lifecycle, ownership and cross-account cases | M02/M03/M05/M06 verifiers |
| Performance and soak | bounded latency/throughput, queue fairness, memory/descriptor/state growth, recovery | M04-V01 and M13-V04 |
| Security/privacy | credential-at-rest, key/file permissions, logs/errors/export/evidence redaction, deletion | M09-V02 and M13-V04 |

## 3. Fixture matrix

- Account counts: 0, 1, 2, 10, 100, plus the predeclared 10,000-account M04 performance fixture. The
  large fixture is a test scale, not a product limit.
- Account states: pending authorization, active, disabled, draining, cooldown, circuit-open, exhausted,
  authorization-invalid, removed, and recovery-probe eligible.
- Conversation flows: new, continue, resume, fork, complete, overlapping turn, duplicate request,
  restart-recovery, account-owned context, reconstructable context, and non-reconstructable context.
- Protocol flows: non-stream and SSE, tool-bearing events, cancellation, disconnect, malformed stream,
  unknown version, extension fields, and auxiliary requests accepted by Phase 1.
- Capacity sources: authoritative, derived, estimated, unknown, fresh, stale, missing, duplicated, late, and
  contradictory observations.
- Storage states: empty, populated, interrupted transaction, old schema, partially restored, corrupt,
  missing key, wrong key, locked writer, and backup from each supported schema.

## 4. Required scenario suites

### Gateway and protocol

- Preserve accepted method/path/query/body/header/response/SSE semantics while replacing only owned
  credentials and observability fields.
- Verify the accepted M02 client/wrapper correlation path across new, concurrent, continue, resume, fork,
  source-after-fork, restart, cancellation, and tool-bearing flows; no unrelated conversations may share an
  implicit default identity.
- Propagate cancellation and disconnect; enforce request, idle-stream, and shutdown deadlines without
  leaked upstream work or unbounded buffering.
- Reproduce the M02-E05 64 MiB resource bound, 100-run p99 cancellation bound, repeated handle/socket
  cleanup bound, and exact direct/proxy byte-order comparison in M02-V01 and M13-V04.
- Reject or warn on unsupported versions according to the accepted compatibility contract.
- Keep model proxy and management traffic boundaries distinct even before M10 is implemented.

### Account, token, and security lifecycle

- Authorize, deny, expire callback state, replay callback, deduplicate identity, reauthorize, refresh,
  rotate, revoke, interrupt before/after durable token commit, disable, drain, remove, and recover.
- Prove concurrent refresh coalescing and atomic lifecycle transitions.
- Prove credentials never appear in logs, errors, exports, evidence, general repositories, or backups in
  plaintext; verify key and data permissions and safe-deletion behavior.

### Scheduling and affinity

- Construct eligible candidates from authorization, admin state, health, quota, concurrency, cooldown,
  circuit, priority, weight, and manual-selection inputs with recorded inclusion/exclusion reasons.
- Verify deterministic affinity, weighted fairness within the accepted tolerance, starvation resistance,
  drain behavior, per-account/global concurrency, cooldown expiry, half-open probes, and restart-safe
  bindings.
- Verify atomic assignment under simultaneous new conversations and an explicit no-eligible-account result.

### Failure, replay, and migration

- Cover every cell in `FAILURE_INJECTION_CATALOG.md` before headers, before first content, after partial
  text, at tool/side-effect boundaries, and after terminal events.
- Prove bounded decisions using failure class, output boundary, replay safety, context completeness,
  ownership, attempts, and target eligibility.
- Prove no silent post-output replay, no duplicated tool/side-effect event, source binding preservation on
  failure, atomic migration commit, interruption recovery from every migration state, and truthful
  manual/terminal results.

### Quota, usage, and observability

- Idempotently attribute request attempts and token categories across success, retry, migration,
  cancellation, duplicate, late, partial, and missing observations.
- Reconcile aggregates to source events; preserve source, unit, timestamp, freshness, and quality; keep
  unknown fields unknown; never allow projections to override authoritative capacity.
- Correlate request, attempt, selection, stream, error, retry, migration, usage, and audit events into one
  timeline without storing prompt/response bodies by default.
- Verify filters, pagination/cursors, retention, deletion, export, and live-event ordering/backpressure.

### Persistence and recovery

- Kill the process at every declared transaction boundary for token rotation, assignment, turn completion,
  accounting ingestion, migration, and backup/restore.
- Verify one authoritative writer, lock conflict behavior, forward schema migration, failed-migration
  rollback, backup consistency, restore validation, corruption detection, and restart idempotency.
- Verify referential integrity and retention/deletion behavior across accounts, sessions, requests, usage,
  migrations, and audits.

## 5. Non-functional thresholds

Numeric thresholds must be recorded before the corresponding performance run, based on the execution
machine and intended local-service workload. At minimum they cover gateway latency overhead, first-byte
overhead, scheduler decision latency, sustained/concurrent requests, queue wait, fairness tolerance,
database growth, memory growth, file-descriptor/socket cleanup, event backlog, backup/restore duration,
and restart recovery time. Missing thresholds block performance acceptance; they do not reduce functional
scope.

## 6. Evidence and pass rules

- Each suite records environment, versions, fixture seed, account count/class, commands, durations,
  thresholds, artifacts, redactions, and cleanup in the owning evidence index.
- Deterministic failures must reproduce from a recorded seed. Flaky results are failures until explained.
- Mock and real-upstream results are labelled separately. An unavailable real condition is inconclusive.
- A module passes only when all its requirements have positive and negative coverage and its independent V
  task accepts the evidence.
- Phase 2 passes only through M13-V04; aggregate unit-test success is insufficient.

## 7. Cleanup

All automated runs use temporary ports, directories, databases, keys, clocks, and fake accounts. Real
account runs declare quota, authorization, conversation, and cooldown impact before execution and restore
the declared retained state afterward. Raw credential-bearing captures remain under ignored `.local/`
storage only long enough to create sanitized evidence and are then removed.
