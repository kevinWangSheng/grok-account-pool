# M01 — Backend foundation and request gateway

Status: M01-T01/T02 executed and M01-V01 accepted for the assembled local production gateway.

## Goal

Provide the production runtime and streaming gateway that safely composes M02–M09 while keeping client
semantics, lifecycle, health, limits, and model/management traffic boundaries explicit.

## Scope

Included: configuration, startup/shutdown, single-instance behavior, module lifecycle, HTTP serving,
request identity, limits, timeouts, streaming pipeline, health/readiness, and version/schema coordination.
Excluded: protocol semantics (M02), scheduling (M04), recovery decisions (M06), and durable mechanics (M09).

## Requirements

- `M01-R01` Configuration shall be typed, validated, source-attributed, secret-safe, and fail startup on
  invalid or conflicting settings.
- `M01-R02` Startup and shutdown shall order module initialization, readiness, request draining, stream
  cancellation, storage closure, and failure reporting deterministically.
- `M01-R03` One data directory shall have one authoritative writer; conflicting instances shall fail
  without corrupting state.
- `M01-R04` Every request and attempt shall receive stable correlation identities propagated through
  M02–M09 without retaining content by default.
- `M01-R05` The gateway shall enforce accepted body, header, concurrency, queue, request, idle-stream, and
  shutdown limits with typed client-visible outcomes.
- `M01-R06` Streaming shall preserve accepted M02 ordering/backpressure/cancellation semantics without
  unbounded buffering.
- `M01-R07` Health, readiness, compatibility, schema, dependency, and degraded states shall be distinct and
  shall never report ready while a required module cannot safely serve.
- `M01-R08` Model proxy traffic and future management traffic shall have separate routing, limits,
  protection hooks, and observability classifications.
- `M01-R09` Assembled request handling shall invoke account, session, scheduler, recovery, accounting,
  observability, and persistence contracts atomically where their invariants require it.

## Interfaces and failure behavior

M01 supplies lifecycle/context primitives and composes module interfaces; it does not bypass them. Startup
or schema incompatibility fails closed. Shutdown stops admission before draining. A partially failed module
cannot leave the process falsely ready, and unclassified gateway errors are correlated and redacted.

The content-free [request-context contract](REQUEST_CONTEXT_CONTRACT.md) is reviewed for M02-T01. It fixes
request/turn/conversation identity, route class, client version source, deadline, and cancellation ownership
without guessing any M03-M09 business state.

The [stream-lifecycle contract](STREAM_LIFECYCLE_CONTRACT.md) is reviewed for M02-T02. M01 owns admission,
client/request/shutdown cancellation and M02 owns bounded upstream transport; neither owns replay policy.

The M09 [writer/schema-version interface](../M09-persistence-security/WRITER_SCHEMA_INTERFACE.md) is reviewed
for M01-T01. The runtime owns the exclusive process lease and lifecycle ordering; M09 retains durable schema,
migration, transaction, backup, and recovery ownership.

## Executed decisions and evidence

- [M01-T01](evidence/M01-T01/index.md) implemented typed configuration, owner-only cross-process writer
  leases, schema preflight, ordered module lifecycle and rollback, distinct live/ready/degraded status,
  bounded admission drain and cancellation, reverse closure, redacted diagnostics, and separate model and
  management route profiles.
- [M01-T02](evidence/M01-T02/index.md) assembles M02–M09 into a real HTTP production application with
  durable session/scheduler/request/attempt state, scoped credential access, byte-preserving streaming,
  usage linkage, fail-closed recovery decisions, and correlated content-free events. [M01-V01](evidence/M01-V01/index.md)
  independently reconciles a 100-request/10-account assembled run and accepts the runtime/gateway contract.

## Requirement coverage

| Requirement | Owning task | Verification |
|---|---|---|
| M01-R01–R03, R07, R08 | [M01-T01](tasks/M01-T01-runtime-lifecycle-and-configuration.md) | [M01-V01](tasks/M01-V01-runtime-and-gateway.md) |
| M01-R04–R06, R09 | [M01-T02](tasks/M01-T02-streaming-request-gateway.md) | [M01-V01](tasks/M01-V01-runtime-and-gateway.md), M13-V04 |

## Completion criteria

Runtime and assembled gateway cases pass startup, shutdown, load, stream, cancellation, failure, restart,
single-writer, compatibility, and cross-module correlation verification.
