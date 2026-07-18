# M02-T02 — Streaming, backpressure, and cancellation transport

Status: accepted
Module: M02
Requirements: M02-R02, M02-R04, M02-R05, M02-R08, M02-R10
Depends on: M02-E05 accepted by M02-V02; M02-T01 request adapter; reviewed M01 stream lifecycle interface
Verified by: M02-V01, M13-V04

## What to build

Implement the production SSE/non-stream transport that preserves accepted bytes and event order, applies
backpressure, propagates cancellation/disconnect, classifies output boundaries, and releases all resources.

## Scope

Included: response headers, SSE framing, slow producer/consumer, abort propagation, deadlines, malformed
and truncated streams, output/tool/terminal boundaries, transport errors, and cleanup. Excluded: replay,
migration, scheduling, durable state, and conversation identity.

## Expected behavior

- Forward accepted streaming bytes and event order without whole-response buffering.
- Stop upstream work on accepted cancellation/disconnect boundaries within the E05 threshold.
- Emit content-free stream-boundary, cancellation, disconnect, completion, and normalized-error events.
- Never fabricate completion, replay a turn, or duplicate a tool/side-effect event.
- Satisfy the accepted memory, handle/socket, and repeated-cleanup thresholds.

## How to verify

Run the direct/proxy control matrix and all E05 failure/resource fixtures through the production transport;
repeat the 64 MiB stream and 100-run cancellation/cleanup measurements with deterministic seeds.

## Verification cases

Success, slow producer, slow consumer, before headers/content, partial text, tool/side-effect, terminal,
malformed, duplicate terminal, upstream/client disconnect, timeout, 4xx/429/5xx, concurrent streams,
shutdown during stream, and repeated cleanup.

## Required evidence

Wire/event diff, resource/latency distributions, output-boundary matrix, normalized events, cleanup report,
redaction scan, environment/commands, and `evidence/M02-T02/index.md`.

## Cleanup and rollback

Remove fixture/proxy processes, temporary captures/ports/state, and restore declared real-account state.

## Result update

Update M02/M01/M06/M08 stream contracts, `PROTOCOL_CONTRACT.md`, compatibility rows, and Phase 2 coverage.

## Completion condition

M02-V01 accepts every supported streaming/non-stream boundary and all accepted E05 resource,
cancellation, and cleanup thresholds.

## Executed result

Implemented on 2026-07-17. The actual proxy now uses bounded backpressure and linked cancellation; the
unchanged E05 64 MiB, 100-run cancellation, exact-wire, and cleanup gates all pass. Contract, boundary,
event, and threshold evidence: [M02-T02](../evidence/M02-T02/index.md). M02-V01 independently reproduced
the unchanged gates and accepted the assembled transport.
