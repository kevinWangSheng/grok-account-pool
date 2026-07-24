# M10 management API/event contract baseline

Status: canonical v1 contract with 45 M10-V01-accepted baseline operations plus post-baseline
`getCliConnection` (M10-T02) and three in-progress M10-T06 account-operator operations.
Version: `v1`, schema revision `1.0.0`
Artifact: [`contracts/management-v1.openapi.json`](../../../../../contracts/management-v1.openapi.json)

## Purpose

The reviewed baseline has been formally revised into the canonical v1 artifact. M10-T01 implements its
versioned transport, compatibility/protection/schema/registry/transport-health endpoints, shared typed
errors, validation, pagination cursor, limits, origin/request protection, mutation context, audit hooks,
and route separation. Domain endpoints remain explicit executable boundaries owned by M10-T02–T04 and the
M10-T06 operator extension.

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
- `/operator/accounts`, `/operator/accounts/{accountId}` and
  `/operator/oauth/authorizations/{authorizationId}` provide typed bounded account/OAuth projections. They
  compose M03–M08 owner-query DTOs, expose only opaque handles and safe credential-expiry metadata, and do
  not duplicate lifecycle, scheduling or accounting formulas in M10.

## Review boundary

M10-T01 evidence proves only the executable transport foundation. M10-T06 is in a repair/re-review loop;
its post-baseline operations are not accepted merely because the generated registry contains 49 operations.
M13-V07 still owns immutable-candidate UI/cross-product verification and acceptance.
