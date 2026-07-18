# M08 — Request logs and observability

Status: M08-T01/T02/V01 accepted; local assembled producers are integrated, with final real-source acceptance in M13-V04.

## Goal

Provide a privacy-safe operational history that explains every request, selection, stream, failure, retry,
migration, usage event, and administrative mutation from one correlated source of truth.

## Scope

Included: structured events, request/attempt timelines, metrics, redaction, search, filtering, pagination,
retention, export, live delivery, and audit records. Prompt and response content is excluded by default.
M08 does not own business decisions or storage transactions.

## Requirements

- `M08-R01` Request, turn, attempt, session, account, selection, migration, and usage identities shall be
  correlatable across modules and restarts.
- `M08-R02` Events shall record timestamps, paths, model, status, typed error, latency, first-byte/stream
  timing, selected account pseudonym, decision reason, retry/migration linkage, and usage when known.
- `M08-R03` Credentials, authorization material, prompts, response bodies, tool arguments/results, and
  direct account identifiers shall be excluded or redacted according to field-level policy.
- `M08-R04` Structured ingestion shall be idempotent where events can repeat and preserve ordering/causal
  metadata where wall-clock order is insufficient.
- `M08-R05` Search, filters, stable pagination/cursors, timelines, and exports shall remain consistent under
  concurrent writes and retention.
- `M08-R06` Retention, deletion, and export shall preserve required audit/accounting references and record
  what was removed without exposing deleted sensitive data.
- `M08-R07` Live delivery shall define ordering, resume cursor, backpressure, slow-consumer, disconnect, and
  gap behavior.
- `M08-R08` Health and diagnostic metrics shall expose queue, latency, error, capacity, storage, event-drop,
  and recovery state without claiming unknown upstream facts.
- `M08-R09` Administrative mutations and security-relevant events shall be immutable/auditable according to
  the M09 retention contract.

## Upstream event interface

M08 consumes the content-free M02 envelope and versioned protocol event types defined in
[M02 PROTOCOL_CONTRACT](../M02-grok-protocol/PROTOCOL_CONTRACT.md). M08-R01–R04 own durable correlation,
ordering, idempotency, privacy, and ingestion semantics; M02 owns wire observation and protocol
normalization. Reviewing this shared envelope is a planning dependency and does not require M08-T01 to be
executed before M02-T01.

The shared M01/M02 envelope was reviewed and implemented by M02-T01 on 2026-07-17. M08 retains ownership
of durable idempotency, causal ordering, pseudonyms, ingestion, and audit immutability; the adapter does not
preempt those responsibilities.

The [administrative audit contract](ADMIN_AUDIT_CONTRACT.md) is reviewed for M03-T01. M09 supplies the
immutable transaction primitive; M03 owns account mutation semantics; M08 later owns durable queries,
retention, export, and cross-event timelines.

## Accepted decisions and evidence

- [M08-T01](evidence/M08-T01/index.md) and [M08-V01](evidence/M08-V01/index.md) accept the versioned
  cross-module catalog, protocol/audit normalization, correlation, causality, semantic idempotency,
  keyed pseudonyms, immutable audit ingestion, restart, and zero forbidden-field retention.
- [M08-T02](evidence/M08-T02/index.md) and M08-V01 accept signed snapshot cursors, bounded filters,
  reference-safe retention, sanitized bounded export, truthful diagnostics, and resumable bounded live
  delivery with explicit gaps. The 10,000-row query p99 is 0.828167 ms under a 50 ms bound.

## Requirement coverage

| Requirement | Owning task | Verification |
|---|---|---|
| M08-R01–R04, R09 | [M08-T01](tasks/M08-T01-event-model-and-redaction.md) | [M08-V01](tasks/M08-V01-observability-and-retention.md) |
| M08-R05–R08 | [M08-T02](tasks/M08-T02-query-retention-export-and-live-events.md) | [M08-V01](tasks/M08-V01-observability-and-retention.md), M13-V04 |

## Completion criteria

Correlated timelines, redaction, idempotency, concurrent query, cursor, retention, export, metrics, audit,
and live-delivery suites pass without credential or default content retention.
