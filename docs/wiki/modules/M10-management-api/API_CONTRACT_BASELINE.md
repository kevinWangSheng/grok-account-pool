# M10 management API/event contract baseline

Status: canonical v1 contract; M10-T01 transport foundation executed, domain runtime conformance remains owned by M10-T02–T04 and M10-V01.
Version: `v1`, schema revision `1.0.0`
Artifact: [`contracts/management-v1.openapi.json`](../../../../../contracts/management-v1.openapi.json)

## Purpose

The reviewed baseline has been formally revised into the canonical v1 artifact. M10-T01 implements its
versioned transport, compatibility/protection/schema/registry/transport-health endpoints, shared typed
errors, validation, pagination cursor, limits, origin/request protection, mutation context, audit hooks,
and route separation. Domain endpoints remain explicit executable boundaries owned by M10-T02–T04.

The generated endpoint registry and browser client are derived deterministically from this artifact. A mock
server conforming to it is still labelled `simulated`; it cannot satisfy M10-V01 or M13-V05.

## Stable contract decisions

- Management HTTP and events use `/api/management/v1`; model proxy routes never share handlers or policy.
- Production UI assets and management traffic use one loopback origin. Mutations additionally require the
  accepted request token, origin check, precondition where applicable, idempotency identity, and audit link.
- All collections are bounded and cursor based. The cursor represents declared snapshot/sort state and is
  opaque to browser clients.
- Errors use `application/problem+json` with stable code, status, correlation identity, retryability, and
  optional field details; secret/content values are prohibited.
- Events carry a version, opaque cursor, monotonic sequence, event type, occurrence time, and redacted
  resource payload. Gap/overflow requires snapshot reconciliation.
- Source quality and freshness remain explicit; unknown values do not become zero or healthy defaults.

## Review boundary

M10-T01 evidence proves only the executable transport foundation. It is not evidence for T02–T04 domain
behavior, stable domain pagination, owning-service transaction commits, or assembled management acceptance.
