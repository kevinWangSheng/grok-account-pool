# M02-T02 implementation evidence

- Task: [M02-T02](../../tasks/M02-T02-streaming-and-cancellation-transport.md)
- Date: 2026-07-17
- Result: executed; M02-V01 acceptance pending T03 assembly

## Implementation

- M01 [stream-lifecycle contract](../../../M01-backend-foundation/STREAM_LIFECYCLE_CONTRACT.md)
- `src/protocol/transport.mjs`: fetch-before-header cancellation, bounded streaming, downstream drain,
  request/idle deadlines, reader cancellation, finite SSE frame parsing, output/tool/terminal facts,
  typed content-free events, and listener/timer cleanup.
- `pool.mjs`: actual proxy path now uses the production transport instead of reading upstream without
  respecting `res.write()` backpressure.
- `test/m02-transport.test.mjs`: boundary tracker, exact real HTTP SSE, content-free events, and idle timeout.

## Threshold reproduction

The production path was warmed with a 1 MiB stream before measurement so runtime initialization was not
misclassified as payload growth. Thresholds were unchanged.

| Check | Threshold | Observed | Result |
|---|---:|---:|---|
| 64 MiB RSS above direct control | at most 33,554,432 bytes | 7,012,352 bytes | pass |
| 8/32/64 MiB RSS-vs-payload regression slope | at most 0.25 | -0.0061 | pass |
| cancellation/disconnect p99, 100 runs | at most 500 ms | 12.14 ms | pass |
| descriptors after five seconds | baseline +2 | 20 to 16, delta -4 | pass |
| direct/proxy status, bytes, SHA-256 | exact | exact at 8/32/64 MiB | pass |

Before T02, the independently accepted E05 runs measured 47-49 MiB at 64 MiB and 756-759 ms p99.
The implementation changes the actual path rather than weakening those gates.

## Boundary verification

- Slow downstream pauses upstream reads until `drain`.
- Request and idle deadlines abort the upstream reader/socket and leave no terminal fabrication.
- Text, tool/function, semantic terminal, `[DONE]`, duplicate terminal, malformed, truncated, oversized
  frame, cancellation, client disconnect, and upstream disconnect have content-free classifications.
- `[DONE]` plus one semantic completion counts as one terminal outcome, while repeated semantic completions
  or repeated done markers are duplicates.
- M02 emits facts only; every normalized error says retry decisions are not owned by M02.

## Commands

- `npm run check`
- `npm run test:m02:followup` — 20 passed, 0 failed
- `npm run m02:e05:measure` — wire/memory/cancellation/cleanup all true

## Conclusion

T02 is implemented and its previously failing E05 thresholds now pass on the actual proxy path. It remains
`executed` until M02-V01 independently verifies the assembled T01/T02/T03 integration.
