# M01 stream-lifecycle contract

Contract ID: `grok-pool-stream-lifecycle/v1`
Status: reviewed for M02-T02; M01-T01 will own assembled admission and shutdown

## Ownership

- M01 owns admission, the request deadline, service drain/shutdown cancellation, and the client socket.
- M02 owns the upstream fetch controller, response/stream deadline application, bounded byte transport,
  SSE boundary observation, and content-free protocol outcomes.
- M06 alone owns retry/replay/migration decisions. A transport result never implies replay.

## Lifecycle

1. Create the upstream AbortController before dispatch and link M01's AbortSignal plus client abort/close.
2. Enforce the request/header deadline until upstream headers arrive.
3. Forward accepted headers, then read one upstream chunk at a time.
4. After `downstream.write()` returns false, stop reading and wait for `drain`, abort, or close.
5. Reset the idle deadline only after a received chunk; no timer is allowed to outlive cleanup.
6. On cancel/disconnect/deadline, abort fetch and cancel the body reader immediately.
7. Finish only after upstream EOF and downstream end; release every listener/timer in `finally`.

SSE observation keeps at most one declared frame bound in memory, emits no content, never fabricates a
terminal event, and reports no-output, partial-output, or side-effect boundary facts.
