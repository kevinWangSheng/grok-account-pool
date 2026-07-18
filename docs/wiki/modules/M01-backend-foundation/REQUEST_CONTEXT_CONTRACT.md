# M01 request-context contract

Contract ID: `grok-pool-request-context/v1`
Status: reviewed for M02-T01; later M01 tasks may extend only through a new version

## Purpose

M01 creates one content-free context at admission and passes it through M02-M09. Modules may attach their
own typed references but may not replace the stable request, turn, conversation, deadline, or route-class
identity. Prompt/response content and credentials are deliberately absent.

## Request context

| Field | Contract |
|---|---|
| `contractVersion` | Exact request-context contract ID. |
| `requestId` | UUID allocated once at admission. |
| `turnId` | Accepted wrapper turn UUID, or explicit `unknown` before M02-T03 validation. |
| `conversationId` | Accepted wrapper conversation UUID, or explicit `unknown`; never `default`. |
| `routeClass` | `model`, `model-auxiliary`, or future `management`. |
| `receivedAt` | ISO timestamp from the injected clock. |
| `deadlineAt` | ISO timestamp strictly later than `receivedAt`. |
| `clientVersion` | `{value, source}` with explicit `unknown` values. |
| `signal` | AbortSignal owned by M01 lifecycle/admission. |

## Attempt context

M01 or the assembled gateway derives an attempt context by adding one unique `attemptId` and an ordinal.
Selected-account references remain pseudonymous outside M03/M04/M09. A retry or migration creates a new
attempt; it never changes the request ID.

## Validation and failure

Unknown fields are allowed only when a later version declares them; callers cannot smuggle credentials or
content into metadata. Invalid UUIDs, `default` conversation identity, unknown route classes, expired
deadlines, or a non-AbortSignal signal fail before upstream dispatch. Diagnostics name the field/class but
do not echo its value.
