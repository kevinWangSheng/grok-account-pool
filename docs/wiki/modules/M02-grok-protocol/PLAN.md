# M02 — Grok protocol and client integration

Status: production protocol adapter accepted for Grok CLI 0.2.93 through the versioned wrapper; M13-V04 assembled Phase 2 acceptance accepted.

## Goal

Define and implement a versioned, observable protocol contract that lets every supported Grok CLI flow
pass through the pool without changing client-visible semantics.

## Scope

Included: client configuration, request and auxiliary-call matrix, headers and bodies, conversation
signals, SSE events, cancellation, disconnects, errors, version detection, and compatibility reporting.

Excluded: account selection policy (M04), durable conversation state (M05), retry and migration decisions
(M06), and storage implementation (M09).

## Requirements

- `M02-R01` The product shall declare the supported Grok CLI versions and detect the observed client and
  upstream protocol version when the protocol exposes them.
- `M02-R02` The proxy shall preserve the method, path, query, supported headers, body semantics, status,
  response headers, and streaming event order for every supported flow except explicitly owned credential
  substitution and observability fields.
- `M02-R03` The protocol contract shall identify every signal that creates, continues, resumes, forks, or
  terminates a logical conversation, including signals spread across auxiliary requests.
- `M02-R04` The implementation shall stream SSE without unbounded buffering and shall propagate client
  cancellation and disconnect to the upstream request.
- `M02-R05` Upstream HTTP, protocol, malformed-stream, timeout, cancellation, and disconnect outcomes shall
  be classified into typed signals consumed by M06 and M08.
- `M02-R06` Credential-bearing and hop-by-hop headers shall be removed or replaced according to an
  explicit forwarding allow/deny contract; sensitive values shall not enter protocol evidence.
- `M02-R07` Unsupported or changed protocol behavior shall produce a truthful compatibility result rather
  than silently claiming support.
- `M02-R08` The protocol contract shall cover new, continue, resume, fork, cancellation, and tool-bearing
  turns for both successful and failed responses.
- `M02-R09` The supported client configuration or Grok CLI wrapper shall establish a stable pool-visible
  client and logical-conversation identity before account selection; when the upstream request does not
  expose one, the product shall inject or derive one through an explicitly verified client integration
  contract rather than merging unrelated conversations into a default identity.
- `M02-R10` The protocol contract shall cover both streaming and non-streaming responses, including status,
  headers, body framing, completion, cancellation, and error behavior.
- `M02-R11` Protocol-exposed usage and token observations shall be normalized with their source, timestamp,
  unit, quality, request/attempt identity, and explicit unknown fields for M07 consumption.

## Interfaces and state

M02 emits the normalized request, response, stream, cancellation, compatibility, conversation-signal, and
usage events defined in [PROTOCOL_CONTRACT.md](PROTOCOL_CONTRACT.md). It does not own durable bindings.
Event identities must allow M05, M06, M07, and M08 to correlate one client turn without retaining prompt
or response bodies by default.

## Failure behavior

Malformed or unknown behavior is classified and surfaced. M02 never chooses a different account or
replays a request. If forwarding fidelity cannot be guaranteed, it fails explicitly with a compatibility
diagnostic.

## Accepted decisions and evidence

- [M02-E01](evidence/M02-E01/index.md) executed all declared 0.2.93 flows but could not identify a stable
  conversation key on the main request; auxiliary ownership varied between runs. M13-V01 rejected this as
  a production identity contract, so D01 remains blocked and [M02-E04](tasks/M02-E04-pre-request-conversation-correlation.md)
  owns the follow-up.
- [M02-E02](evidence/M02-E02/index.md) established a deterministic mock output-boundary/error taxonomy, but
  M13-V01 kept the task blocked because actual-proxy memory, backpressure, and cancellation propagation
  were not measured. [M02-E05](tasks/M02-E05-actual-proxy-streaming.md) owns the follow-up. A 429 remains
  ambiguous without a stronger exhaustion signal.
- [M02-E03](evidence/M02-E03/index.md) accepted the conditional forwarding contract for CLI 0.2.93 and
  fail/warn behavior for detected/undetectable version changes.
- [M02-E04](evidence/M02-E04/index.md) and [M02-V02](evidence/M02-V02/index.md) accepted the
  `supported-wrapper` pre-request identity contract for Grok CLI 0.2.93. Concurrent conversations are
  distinct, resume/continue persist, fork links a new identity to its source, and invalid inputs never use
  a shared default. Dynamic in-process TUI session switching remains outside this versioned launch contract.
- [M02-E05](evidence/M02-E05/index.md) and [M02-V02](evidence/M02-V02/index.md) accepted `unsupported` for
  the current proxy transport: wire fidelity and descriptor cleanup pass, but 64 MiB RSS and 100-run
  cancellation p99 exceed their predeclared bounds. M02-T02 owns the required production correction.
- [M02-V01](evidence/M02-V01/index.md) accepted the assembled M02-T01/T02/T03 production integration.
  The replacement transport passes exact 8/32/64 MiB wire, unchanged memory/cancellation/cleanup gates,
  identity and compatibility negatives, non-stream/stream/error/usage behavior, and the real Grok wrapper
  matrix. The earlier E05 rejection remains the truthful result for the replaced legacy transport.

## Risks and unresolved decisions

- The unwrapped client still does not expose a stable pre-request identity; supported flows must use the
  accepted wrapper launch contract.
- The CLI may change private or undocumented protocol behavior between releases.
- Real-upstream tool-bearing behavior remains conditional until its observation row is accepted; the local
  side-effect/output-boundary contract is verified and does not authorize replay.
- The supported client version requires the accepted wrapper; unwrapped identity remains unsupported.

## Requirement coverage

| Requirement | Owning tasks | Verification |
|---|---|---|
| M02-R01, R02, R03, R08 | [M02-E01](tasks/M02-E01-request-and-conversation-matrix.md) | M13-V01 |
| M02-R04, R05 | [M02-E02](tasks/M02-E02-stream-cancellation-and-errors.md) | M13-V01 |
| M02-R06, R07 | [M02-E03](tasks/M02-E03-compatibility-and-forwarding-contract.md) | M13-V01 |
| M02-R03, R08, R09 | [M02-E04](tasks/M02-E04-pre-request-conversation-correlation.md) | [M02-V02](tasks/M02-V02-follow-up-protocol-evidence.md) |
| M02-R02, R04, R05, R08, R10 | [M02-E05](tasks/M02-E05-actual-proxy-streaming.md) | [M02-V02](tasks/M02-V02-follow-up-protocol-evidence.md) |
| M02-R01, R02, R05–R07, R10, R11 production behavior | [M02-T01](tasks/M02-T01-production-protocol-adapter.md) | [M02-V01](tasks/M02-V01-production-protocol-adapter.md), M13-V04 |
| M02-R02, R04, R05, R08, R10 production behavior | [M02-T02](tasks/M02-T02-streaming-and-cancellation-transport.md) | [M02-V01](tasks/M02-V01-production-protocol-adapter.md), M13-V04 |
| M02-R01–R03, R08, R09 production behavior | [M02-T03](tasks/M02-T03-client-conversation-integration.md) | [M02-V01](tasks/M02-V01-production-protocol-adapter.md), M13-V04 |

## Completion criteria

All requirements have accepted evidence or an accepted explicit unsupported outcome and implementation
coverage; the supported compatibility matrix passes through the assembled service; actual-proxy stream
resource/cancellation thresholds pass; unrelated conversations never collapse into one implicit default
identity; unknown versions fail or warn according to the accepted contract.
