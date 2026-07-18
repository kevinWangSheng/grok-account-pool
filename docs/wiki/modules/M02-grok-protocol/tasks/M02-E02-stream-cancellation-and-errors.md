# M02-E02 — Stream, cancellation, disconnect, and error behavior

Status: blocked
Module: M02
Requirements: M02-R02, M02-R04, M02-R05, M02-R08, M06-R01, M06-R04
Depends on: M02-E01 request matrix; programmable failure fixture from M13-T01
Verified by: M13-V01
Evidence harness: [accepted M13-T01 evidence](../../M13-testing-release/evidence/M13-T01/index.md)

## Question

What are the exact client and upstream behaviors at streaming, cancellation, disconnect, timeout, malformed
event, and HTTP failure boundaries?

## Scope

Exercise successful SSE, slow stream, client cancellation before headers, cancellation after partial
output, client disconnect, upstream disconnect, malformed event, idle timeout, 4xx, 429, and 5xx.

## Execution procedure

1. Replay an accepted representative request through a programmable mock upstream.
2. Inject each failure before response headers, after headers but before content, after partial text, and
   after a tool or terminal event where applicable.
3. Record upstream cancellation signal, client-visible status/events, buffered bytes, latency, and process
   resource behavior.
4. Repeat externally observable cases against the real upstream only where safe and reproducible.

## Verification cases

- Event order and bytes are preserved on a successful stream.
- Proxy memory does not grow with the entire stream body.
- Client cancellation/disconnect aborts upstream work within a declared bound.
- Partial output is distinguishable from no output.
- Malformed and truncated streams produce typed outcomes without fabricated terminal events.
- Each HTTP and transport failure maps to a stable normalized class.

## Outcome rules

Supported or conditional results require a deterministic output-boundary and error-class contract.
Unsupported means a required cancellation or fidelity guarantee cannot be provided. Inconclusive means the
fixture cannot reproduce or observe the boundary.

## Required evidence

Failure-injection matrix, redacted traces, memory/latency observations, client-visible output, automated
checks, and `evidence/M02-E02/index.md`.

## Cleanup and rollback

Stop fixture processes, clear temporary client state, and remove raw body captures.

## Result update

Update M02 forwarding/error requirements, M06 output-boundary rules, and create implementation and
regression tasks for accepted cases.

## Completion condition

Every named boundary has a reproducible normalized outcome and sufficient evidence for M02 and M06 design.

## Execution note

Executed and reviewed 2026-07-17. M13-V01 accepted the deterministic mock output/error taxonomy but kept
the task blocked because actual-proxy memory, backpressure, and cancellation propagation were unmeasured.
[M02-E05](M02-E05-actual-proxy-streaming.md) owns that narrower follow-up.
