# M10-T08 — Activity investigation API

Status: draft
Module: M10
Requirements: M10-R03, M10-R04, M10-R07, M10-R08, M10-R09, M10-R12, M10-R13
Depends on: M08-T05 executed with task checks passing; accepted M05/M06 query contracts remain authoritative
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Expose strong, versioned list/detail/correlation contracts for Requests, Sessions, Migrations and Audit so an
operator can follow one incident end to end through the generated management client.

## Scope

- Define typed summaries, details, filters, cursor metadata, relation links and partial-data envelopes.
- Extend the M10-T04 typed event catalog with Activity resource changes and snapshot-invalidation mappings;
  M10-T04 continues to own SSE transport/order/resume/gap/backpressure/reconciliation.
- Reuse M08 projections and M05/M06 resource identities; do not recreate domain state in the API layer.
- Preserve current route compatibility or publish explicit redirects/adapters with a removal policy.
- Exclude raw prompt/response bodies, credentials and unrestricted event-stream dumps; typed bounded resource
  events remain included.

## Expected behavior

- List filters and detail links round-trip without silently changing the selected time window or identity.
- Correlated resources expose stable IDs and relation availability/reason; missing data is not coerced to zero.
- Invalid filters, cursors and identifiers return typed problem responses with request correlation IDs.
- OpenAPI, runtime validators and generated TypeScript client remain in lockstep.

## How to verify

- Contract tests for positive, empty, partial, invalid and schema-drift responses.
- Integration tests against M08 causal fixtures and concurrent ingestion.
- Generated-client compile/type tests and compatibility checks for preserved old routes.
- Assembled loopback HTTP tests without direct repository or database access.

## Verification cases

- Request-to-attempt/session/migration/account/usage/audit traversal and reverse links.
- Deep link after refresh; deleted/retained resource; expired/tampered cursor; unknown enum.
- Filter combinations, pagination stability and bounded large-result behavior.
- Redaction canaries in JSON, error bodies, headers, logs and downloaded exports.

## Required evidence

OpenAPI diff, generated-client diff, contract matrix, compatibility matrix, assembled HTTP results, redaction
report and `evidence/M10-T08/index.md`.

## Cleanup and rollback

Remove generated fixtures and isolated stores. Roll back additively or retain a compatibility adapter; never
leave a generated client inconsistent with the served schema.

## Result update

Update M10 coverage and contract notes; unblock M11-T08; link accepted evidence into M08 and M13-V07.

## Completion condition

The generated client can list, filter, deep-link and causally traverse every Activity resource through the
assembled public API with deterministic typed errors, compatibility and redaction guarantees.
