# M02 protocol contract

Contract ID: `grok-cli-pool-protocol/v1-draft`
Observation baseline: Grok CLI 0.2.93 (`f00f96316d4b`), macOS 26.1, Node v24.18.0, 2026-07-17
Status: production v1 adapter accepted for the Grok CLI 0.2.93 wrapper row; M13-V04 accepted

## Contract authority

This document separates accepted wire behavior from unresolved external facts. M02-E03/E04/E05 established
the implementation gates and M02-V01 accepted the assembled production adapter. Mock behavior is never
labelled as real-upstream evidence; actual-pool measurements are labelled separately from external upstream
observations.

## Observed request groups

| Group | Observed paths | Current contract |
|---|---|---|
| Model request | `/responses` | Forward under the accepted field policy after the versioned wrapper identity passes validation. |
| Discovery/configuration | `/models`, `/settings`, `/feedback/config` | Auxiliary traffic; preserve accepted safe fields and classify separately from model attempts. |
| Session auxiliary | session `signals`, `turn-deltas` paths | Session UUID may appear after model traffic; it is evidence metadata, not an accepted pre-request routing key. |
| Trace/archive auxiliary | `/traces`, `/bundle/archive` | Auxiliary/background until a versioned row proves stronger turn correlation. |

New, continue, resume, fork, cancellation, and non-stream flows are supported for the accepted wrapper row.
Real-upstream tool-bearing behavior remains conditional; unknown paths are not silently promoted.

## Request forwarding actions

| Field class | Action |
|---|---|
| Client `authorization`, cookies, and proxy authorization | remove; never forward or record |
| Client account token-auth marker | remove and replace with the selected account's fixed upstream marker |
| Selected-account authorization | inject at the last responsible boundary; never emit in normalized events |
| `host`, `connection`, `content-length`, `transfer-encoding` and other hop-by-hop/conflicting framing fields | remove and let the HTTP client establish transport framing |
| Accepted safe extension headers and query fields | forward without semantic rewriting |
| Unknown credential-like or compatibility-significant fields | reject or mark incompatible; do not guess |
| Prompt, response, tool argument, and tool result content | forward where the wire contract requires it but exclude from default evidence and events |

## Response and streaming actions

- Preserve accepted status, safe response headers, content type, SSE bytes, and event order.
- Remove hop-by-hop and conflicting response framing/encoding fields.
- Do not fabricate terminal events for malformed, truncated, cancelled, or disconnected streams.
- Classify output boundary as `no-output`, `partial-output`, or `side-effect`; after output or a side-effect
  boundary, M02 emits facts only and never decides replay or migration.
- Treat 429 as `rate-limit-or-exhaustion` unless an independently accepted discriminator is present.
- Actual-proxy buffer, backpressure, abort-latency, and cleanup guarantees are accepted by M02-V01 under
  the unchanged E05 thresholds.

## Normalized event envelope

Every event contains these content-free fields:

| Field | Contract |
|---|---|
| `contractVersion` | Exact M02 contract ID. |
| `eventId` | Unique immutable event identity. |
| `eventType` | One of the versioned event types below. |
| `observedAt` | Observation timestamp with clock source. |
| `requestId` | Stable client request identity. |
| `attemptId` | One upstream attempt; absent only before an attempt exists. |
| `turnId` | Pool-visible logical turn identity when established; otherwise explicit `unknown`. |
| `conversationId` | Pool-visible logical conversation identity when established; never the implicit string `default`. |
| `clientVersion` / `upstreamVersion` | Observed value plus detection source, or explicit `unknown`. |
| `compatibility` | `supported`, `conditional`, `unsupported`, or `unknown`, with reason code. |

Versioned event types:

- `protocol.request.observed`, `protocol.attempt.started`, `protocol.response.headers`;
- `protocol.stream.boundary`, `protocol.stream.completed`, `protocol.cancelled`, `protocol.disconnected`;
- `protocol.error.normalized`, `protocol.compatibility.changed`;
- `protocol.conversation.signal`, `protocol.usage.observed`.

`protocol.usage.observed` additionally carries source, observation time, unit, quality
(`authoritative`, `derived`, `estimated`, or `unknown`), token categories when present, and explicit unknown
fields. It never fabricates missing usage.

M02-T01 implements this envelope in `src/protocol/adapter.mjs`. Event data rejects prompt, response body,
tool argument/result, direct account, credential, and key fields. A stable source-observation ID produces
the same usage event ID so M08 can ingest retries idempotently. M01 creates the immutable content-free
context defined by `grok-pool-request-context/v1`.

## Conversation-correlation gate

The observed auxiliary UUID is not sufficient for account selection because it arrives after unkeyed main
requests. M02-E04 required exactly one versioned behavior for every supported flow:

1. use a reproducible existing pre-request signal;
2. inject a pool-owned identity through the supported wrapper/client configuration; or
3. record the flow as unsupported and return it to product review.

Merging unrelated conversations into a shared default identity is not a valid fallback.

M02-E04/M02-V02 accept the versioned wrapper contract for Grok CLI 0.2.93: the wrapper assigns or resolves a
logical conversation before client launch and injects `x-grok-pool-client-id`,
`x-grok-pool-conversation-id`, `x-grok-pool-turn-id`, and an optional
`x-grok-pool-parent-conversation-id`, plus detected client version and operation, through a loopback proxy.
The client ID is atomically persisted and stable across wrapper processes. New/concurrent sessions are distinct;
resume/continue preserve identity; fork creates a new identity linked to the source. Forged inputs are
replaced and unresolved/conflicting inputs fail rather than using `default`.

The client's native `x-grok-session-id` cannot replace this contract: targeted observation found an empty
value on an early model request and a later different value within the same logical conversation.

## Actual-proxy transport gate

M02-E05/M02-V02 accepted `unsupported` for the then-current legacy `pool.mjs` transport. Status, safe headers, bytes, order,
8/32/64 MiB digests, boundary fixtures, and eventual descriptor cleanup passed, but the 64 MiB RSS delta
and 100-run cancellation p99 violated their predeclared bounds. Production streaming support therefore
requires M02-T02 backpressure and cancellation work; passing wire cells are not a narrower acceptance.

M02-T02 subsequently replaced that rejected loop with `grok-pool-stream-lifecycle/v1`: fetch cancellation
is linked before dispatch, `write(false)` pauses reads until drain, request/idle deadlines are distinct,
and SSE observation has a finite frame bound. M02-V01 independently reproduced the actual-path gates:
64 MiB RSS was 24,510,464 bytes above control, regression slope was 0.2075855152, cancellation p99 was
22.163709 ms, descriptor delta was -4, and wire matched exactly. The replacement production transport is
accepted; the historical legacy-transport rejection is retained as superseded evidence.

## Compatibility behavior

- CLI 0.2.93 is supported only through the accepted versioned wrapper contract and accepted flow cells.
- A detected unverified client or upstream version is unsupported until its row is executed and accepted.
- An undetectable possible version change produces an explicit compatibility warning and observation date;
  it never inherits support silently.
- The canonical row-level results live in `docs/wiki/testing/COMPATIBILITY_MATRIX.md`.
