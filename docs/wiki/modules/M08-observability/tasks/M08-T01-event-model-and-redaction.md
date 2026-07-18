# M08-T01 — Event model, correlation, and redaction

Status: accepted
Module: M08
Requirements: M08-R01, M08-R02, M08-R03, M08-R04, M08-R09
Depends on: accepted D01, D05, D07, D09; M09-T01; reviewed M02 PROTOCOL_CONTRACT envelope; event contracts from M01–M07
Verified by: M08-V01

## What to build

Implement versioned request/attempt/selection/stream/failure/retry/migration/usage/audit events, correlation
and causal metadata, idempotent ingestion, account pseudonyms, and field-level redaction.

## Scope

Included: event schemas, causal/correlation identities, ingestion, pseudonyms, redaction, and audit events.
Excluded: query/UI presentation, business decisions, and storage implementation.

## Expected behavior

Generate every event type with missing/duplicate/late/out-of-order inputs, restarts, concurrent attempts,
and seeded secret/content canaries. Reconstruct timelines without prompt/response bodies; reject or redact
credentials, OAuth material, tool payloads, and direct account identifiers at every ingestion/error path.

## How to verify

Feed complete and adversarial event sequences with seeded canaries through isolated ingestion and compare
schemas, causal links, idempotency, pseudonyms, audit immutability, and retained fields.

## Verification cases

Cover every event type/version, missing/duplicate/late/out-of-order input, restart, concurrent attempts,
schema mismatch, and each forbidden credential/content field in normal and error paths.

## Required evidence

Schema/version catalog, correlation and idempotency tests, canary/redaction report, audit immutability result,
sample sanitized timelines, and `evidence/M08-T01/index.md`.

## Cleanup and rollback

Use synthetic canaries only; remove temporary event stores and exports.

## Result update

Update event consumers and M08 coverage. Complete when M08-V01 reproduces correlation, causal ordering,
idempotency, pseudonymization, audit, and zero forbidden-field retention.

## Completion condition

M08-V01 reproduces correlation, causal ordering, idempotency, pseudonymization, audit, and zero forbidden-
field retention.

## Accepted result

Accepted on 2026-07-17 by M08-V01. The full event catalog, protocol/audit normalization, correlation,
causality, exact idempotency, pseudonymization, restart, and all credential/content canaries pass. See
[M08-T01 evidence](../evidence/M08-T01/index.md).
