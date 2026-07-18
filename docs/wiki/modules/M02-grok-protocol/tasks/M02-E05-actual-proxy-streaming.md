# M02-E05 — Actual-proxy streaming, backpressure, and cancellation

Status: accepted
Module: M02
Requirements: M02-R02, M02-R04, M02-R05, M02-R08, M02-R10
Depends on: accepted M02-E02 mock taxonomy; M13-T01 programmable upstream; current pool proxy path
Verified by: M02-V02

## Question

Does the actual pool proxy preserve streaming and non-streaming wire behavior with bounded resources,
backpressure, prompt cancellation propagation, and complete cleanup at every accepted output boundary?

## Scope

Included: actual pool HTTP path, success, slow producer, slow consumer, non-stream response, cancellation
before headers, cancellation before content, partial text, tool/side-effect, terminal event, malformed event,
upstream disconnect, client disconnect, timeout, 4xx/429/5xx, and repeated cleanup. Real-upstream cases are
used only when they add externally observable facts not established by the programmable upstream.

## Predeclared thresholds

- Across 8 MiB, 32 MiB, and 64 MiB streamed responses, peak RSS growth attributable to the proxy at 64 MiB
  must be no more than 32 MiB above the direct/control-run delta, and the measured RSS-versus-payload slope
  must be no more than 0.25 bytes per payload byte.
- Client cancellation or disconnect must close the programmable upstream connection within 500 ms at p99
  across at least 100 deterministic runs on the recorded execution machine.
- After 100 cancel/disconnect cycles, active proxy sockets, timers, and request handles must return to the
  recorded idle baseline plus at most two transient handles within five seconds.
- Successful proxy output must match the fixture status, safe headers, bytes, and event order exactly.

Threshold changes require a documented planning review before execution; failed runs do not retroactively
weaken them.

## Execution procedure

1. Run direct-to-fixture and through-pool control cases with identical deterministic seeds.
2. Measure RSS, heap, buffered bytes where observable, socket/handle counts, first-byte time, total time, and
   upstream-close latency.
3. Inject every named boundary and compare client-visible status, headers, bytes/events, normalized outcome,
   and cleanup.
4. Repeat cancellation/disconnect cases for the declared sample count and report min/median/p95/p99/max.
5. Update the streaming section of `PROTOCOL_CONTRACT.md` with only accepted results.

## Verification cases

- Streaming memory remains within the declared bound and grows independently of full payload size.
- Slow clients apply backpressure without reordering, truncation, or unbounded accumulation.
- Cancellation/disconnect meets the abort-latency threshold before and after each output boundary.
- Non-stream behavior preserves framing and typed errors.
- Malformed/truncated streams never fabricate completion.
- Output/tool boundaries match the accepted taxonomy and M02 never makes replay decisions.
- Repeated success/failure/cancel cycles satisfy the resource-cleanup threshold.

## Outcome rules

`supported` requires every fidelity and threshold case to pass. `conditional` names the exact version or
boundary condition. `unsupported` records a reproducible contract violation. `inconclusive` names the
measurement or fixture gap and keeps dependent implementation blocked.

## Required evidence

Direct/proxy wire diff, resource and latency report, failure matrix, deterministic seeds, environment,
commands, redaction report, cleanup results, and `evidence/M02-E05/index.md`.

## Cleanup and rollback

Stop fixture/proxy processes, remove temporary ports/state/captures, restore any scoped real-account state,
and verify no test sockets or processes remain.

## Result update

Update D05, M02/M06 accepted decisions, `PROTOCOL_CONTRACT.md`, M02-T02, M01-T02,
PHASE2_READINESS.md, MODULES.md, and PROGRESS.md.

## Completion condition

M02-V02 accepts the actual-proxy wire, resource, cancellation, boundary, and cleanup evidence for the
declared compatibility row.

## Executed result

Outcome `unsupported` for the current proxy transport accepted by M02-V02 on 2026-07-17. Wire fidelity and cleanup
passed, while the predeclared memory/backpressure and cancellation thresholds failed. Exact measurements
and boundary evidence are in [M02-E05 evidence](../evidence/M02-E05/index.md) and
[M02-V02](../evidence/M02-V02/index.md). Thresholds were not weakened.
