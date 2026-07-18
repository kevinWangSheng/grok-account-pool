# M03 — Account and OAuth management

Status: M03-T01/T02 and V01/V02 accepted, including destructive real D08 verification.

## Goal

Provide the complete lifecycle of an arbitrary number of user-owned Grok accounts while preserving token
correctness, authorization truth, and safe administrative control.

## Scope

Included: OAuth PKCE, callback state, account identity and deduplication, reauthorization, token caching
and rotation, lifecycle controls, plan/capability metadata, and authorization health.

Excluded: credential encryption implementation (M09), scheduling policy (M04), quota accounting (M07),
and management presentation (M10/M11).

## Requirements

- `M03-R01` The system shall authorize accounts with PKCE and validate callback state, single use, expiry,
  redirect identity, and authorization errors.
- `M03-R02` The account model shall support zero, one, two, and arbitrary larger account sets without
  fixed account slots.
- `M03-R03` Reauthorizing the same upstream identity shall update the existing account transactionally and
  shall not create a duplicate identity.
- `M03-R04` Access-token refresh shall be deduplicated per account; rotated refresh tokens shall be durably
  committed before being considered active.
- `M03-R05` Revoked, expired, malformed, or rejected credentials shall move the account into an explicit
  authorization state and shall not remain scheduler-eligible.
- `M03-R06` Enable, disable, drain, remove, label, priority, and weight operations shall have defined state
  transitions, validation, audit events, and effects on active sessions.
- `M03-R07` Account profile, plan, capabilities, authorization time, refresh time, and error state shall
  preserve source and freshness.
- `M03-R08` Removal and reauthorization shall define credential deletion, cached-token invalidation,
  binding handling, and recovery behavior.

## Domain state and interfaces

Authorization state is distinct from administrative state and scheduler health. M03 supplies normalized
account identities and authorization eligibility to M04, token access to M02, and lifecycle events to M08.
Credentials are persisted only through M09.

## Failure behavior

OAuth and refresh failures are typed and scoped to the affected account. Token responses and credentials
are never returned in management errors or logs. Partial token rotation must recover without losing the
last valid durable credential state.

## Accepted decisions and evidence

- [M03-E01](evidence/M03-E01/index.md) verifies controlled callback, deduplication, serialized rotation,
  interruption, and revocation rules plus the real disposable-account revoke/reject/reauthorize matrix.
- [M03-T01](evidence/M03-T01/index.md) and [M03-V01](evidence/M03-V01/index.md) accept arbitrary-count
  administrative controls with CAS/idempotency, binding-safe drain/disable/remove, pseudonymous immutable
  audits, and restart. Removal records but does not falsely complete the future credential-cleanup effect.
- [M03-T02](evidence/M03-T02/index.md) executes PKCE/OIDC callback security, atomic identity deduplication,
  encrypted pending state, coalesced/durable refresh, SIGKILL recovery, metadata freshness, key rotation, and
  cleanup against controlled providers. [M03-V02](evidence/M03-V02/index.md) independently accepts the
  complete lifecycle with real D08 evidence.

One prototype authorization is evidence that a path existed, not coverage of the OAuth lifecycle.

## Requirement coverage

| Requirement | Owning tasks | Verification |
|---|---|---|
| M03-R01, R03, R04, R05, R07, R08 discovery | [M03-E01](tasks/M03-E01-oauth-and-token-lifecycle.md) | M13-V01 |
| M03-R02, R06 | [M03-T01](tasks/M03-T01-account-model-and-controls.md) | [M03-V01](tasks/M03-V01-account-model-and-controls.md) |
| M03-R01, R03–R05, R07, R08 production behavior | [M03-T02](tasks/M03-T02-oauth-token-and-authorization-lifecycle.md) | [M03-V02](tasks/M03-V02-oauth-token-and-authorization-lifecycle.md), M13-V04 |

## Completion criteria

All account lifecycle transitions, token rotation and recovery cases, arbitrary-count behavior, audit
events, and management effects pass component, integration, and required real-account verification.
