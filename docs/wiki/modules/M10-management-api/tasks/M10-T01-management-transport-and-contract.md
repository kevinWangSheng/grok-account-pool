# M10-T01 — Management transport, protection, and API contract

Status: executed
Module: M10
Requirements: M10-R01, M10-R02, M10-R03, M10-R04
Depends on: reviewed M01 management route/lifecycle/request-context interface; reviewed M09 audit/security interface; reviewed Phase 3 packet
Verified by: M10-V01, M13-V05

## What to build

Implement the versioned management HTTP/event namespace, canonical OpenAPI/schema artifact, request and
response validation, typed errors, correlation, request/origin protection, limits, pagination primitives,
audit hooks, and strict separation from model proxy traffic.

## Scope

Included: routing, schema/version negotiation, content types, validation, errors, correlation, protection,
security headers, CORS/origin policy, request limits, mutation preconditions/idempotency primitives,
pagination/cursor types, audit context, and compatibility metadata. Excluded: domain endpoints and M11.

## Expected behavior

- Unknown API versions, endpoints, schemas, unsafe methods/origins, expired/replayed protection material,
  invalid inputs, oversized requests, and limit conflicts fail with typed redacted responses.
- Model proxy and management routes cannot invoke each other's authentication, limits, handlers, or logs.
- Schema generation is deterministic and undocumented runtime response drift fails contract tests.
- Pagination primitives encode stable sort/snapshot state without exposing sensitive internal keys.
- Every accepted mutation context carries actor/request/idempotency/precondition/audit identities.

## How to verify

Run generated-schema validation and separately authored HTTP fixtures against a real server; mutate methods,
origins, protection material, versions, content types, schemas, sizes, cursors, preconditions, and route
namespaces. Scan errors, headers, logs, audit stubs, and evidence for canaries.

## Verification cases

Valid request/response/event; unknown/missing version; schema drift; invalid path/query/body/header; unsafe
method/origin; replay/expiry; oversized/over-limit request; cursor tampering; stale precondition; duplicate
idempotency key; route collision; partial dependency startup; shutdown; content/secret canaries.

## Required evidence

Canonical schema, endpoint/owner/consumer registry, contract-test output, protection/negative matrix,
route-separation proof, typed-error catalog, redaction scan, audit-context results, commands/environment, and
`evidence/M10-T01/index.md`.

## Cleanup and rollback

Use temporary ports, keys, protection material, stores, and audit sinks; stop servers and remove all state.

## Result update

Update M10/M11 schema dependencies, M01 route contract, M08/M09 audit contracts, Phase 3 readiness, and
coverage after M10-V01 acceptance.

## Completion condition

M10-V01 accepts the complete transport/schema/protection/error/pagination foundation with no route-policy
bypass, schema drift, secret finding, or unaudited mutation path.

## Execution result

Executed on 2026-07-17. The canonical v1 artifact, deterministic registry/client generation, lifecycle-
managed loopback server, transport validation/protection/error/cursor/limit/audit primitives, and focused
real-HTTP tests are recorded in [`evidence/M10-T01/index.md`](../evidence/M10-T01/index.md). Independent
verification and acceptance remain owned by M10-V01; T02–T04 domain endpoints deliberately remain
`endpoint-not-executable` until their owning services are integrated.
