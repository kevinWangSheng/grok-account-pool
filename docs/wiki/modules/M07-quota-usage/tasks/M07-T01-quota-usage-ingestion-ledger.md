# M07-T01 — Quota/usage ingestion and accounting ledger

Status: accepted
Module: M07
Requirements: M07-R01, M07-R02, M07-R03, M07-R04, M07-R05
Depends on: M07-E01 accepted; M02-T01 usage/error signals; M03 account metadata; M08-T01 identities; M09-T01; accepted D07
Verified by: M07-V01, M13-V04

## What to build

Implement normalized quota/usage observations and an idempotent ledger attributed by request attempt,
account, model, session, time, metric/unit, source, freshness, and quality.

## Scope

Included: normalized observations, classification, attribution, and immutable/idempotent source ledger.
Excluded: scheduler policy, observability queries, aggregation/projection, and storage mechanics.

## Expected behavior

Ingest authoritative/derived/estimated/unknown, full/partial/missing, duplicate/late/contradictory, success,
retry, migration, cancellation, exhaustion, rate-limit, concurrency, authorization, and overload fixtures.
Preserve token categories without fabrication and distinguish every accepted capacity/error class.

## How to verify

Feed deterministic event histories through isolated storage and compare normalized ledger rows and classes
with the accepted source matrix.

## Verification cases

Cover every source/quality/freshness value, absent/partial token categories, duplicate/late/contradictory
events, retry/migration/cancellation, and each capacity/error class.

## Required evidence

Schema/source-quality matrix, idempotency and attribution tests, classification table, ledger event samples,
secret scan, and `evidence/M07-T01/index.md`.

## Cleanup and rollback

Use synthetic observations and isolated stores; restore any real account state after scoped source checks.

## Result update

Update M07 decisions and M04/M05/M08 interfaces. Complete when M07-V01 accepts source truth, attribution,
idempotency, token semantics, and unknown-preservation behavior.

## Completion condition

M07-V01 accepts source truth, attribution, idempotency, token semantics, and unknown preservation.
