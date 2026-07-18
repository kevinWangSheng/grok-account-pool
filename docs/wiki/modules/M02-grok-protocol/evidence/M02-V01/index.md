# M02-V01 independent production protocol verification

- Task: [M02-V01](../../tasks/M02-V01-production-protocol-adapter.md)
- Date: 2026-07-17
- Result: accepted M02-T01/T02/T03 production integration for Grok CLI 0.2.93 through the versioned wrapper

## Independent procedure

1. Run the complete M02 component and actual-path suite, including separately authored negative identity,
   forwarding, non-stream, stream-boundary, usage, compatibility, and cleanup cases.
2. Launch seven fresh Grok CLI processes against a synthetic upstream through the production pool and
   compare direct, concurrent new, resume, fork, source-after-fork, and continue behavior.
3. Reproduce the unchanged E05 8/32/64 MiB slow-consumer, 100-run cancellation, and descriptor thresholds
   on the assembled production path after a 1 MiB runtime warmup.
4. Run the full repository test, evidence, and Phase 1 consistency checks after updating only accepted
   Phase 2 state.

Commands:

- `npm run check`
- `npm run test:m02:followup`
- `npm run m02:e04:smoke`
- `npm run m02:e05:measure`
- `npm test`
- `npm run evidence:check`
- `npm run phase1:audit`

## Reproduced results

- M02 suite: 26 passed, 0 failed.
- Wrapper/client matrix: all seven Grok processes exited 0; ten model requests and eight wrapper-observed
  requests preserved direct behavior. One stable client ID covered three distinct conversations and all
  four operations (`new`, `resume`, `continue`, `fork`); fork linked its parent and no default identity
  was accepted.
- Actual pool boundary: wrapper and client account-identity fields were consumed before upstream;
  selected authorization was present only at the upstream boundary. Missing, forged, conflicting, and
  unsupported-version identity inputs failed before account selection or upstream dispatch.
- Transport behavior: exact status, byte count, and SHA-256 matched direct control at 8, 32, and 64 MiB.
  Non-stream responses, safe headers, SSE order, tool boundaries, malformed/truncated streams, duplicate
  terminal markers, timeouts, cancellation, and partial disconnects retained their declared outcomes.
- Usage and events: source, quality, unknown fields, request/attempt identity, and stable duplicate
  observation IDs passed; content and credential fields were rejected from normalized events.
- Native identity challenge: `x-grok-session-id` was empty on an early model request and changed later in
  one logical conversation, so it cannot replace the pre-request wrapper identity.
- Full repository suite before acceptance-state update: 72 passed, 0 failed. Evidence validation reported
  51 requirements, 37 tasks, zero structural errors, and zero secret findings.

## Threshold reproduction

Thresholds were not changed from E05.

| Check | Threshold | Observed | Result |
|---|---:|---:|---|
| 64 MiB RSS above direct control | at most 33,554,432 bytes | 24,510,464 bytes | pass |
| 8/32/64 MiB RSS-vs-payload regression slope | at most 0.25 | 0.2075855152 | pass |
| cancellation/disconnect p99, 100 runs | at most 500 ms | 22.163709 ms | pass |
| descriptors after five seconds | baseline +2 | 20 to 16, delta -4 | pass |
| direct/proxy status, bytes, SHA-256 | exact | exact at all sizes | pass |

The attributable RSS observations were 12,222,464 bytes at 8 MiB, 18,530,304 bytes at 32 MiB, and
24,510,464 bytes at 64 MiB. Cancellation was observed 100/100 times (minimum 5.880625 ms, median
7.27625 ms, p95 21.139875 ms, p99 22.163709 ms, maximum 22.284625 ms).

## Redaction and cleanup

All model traffic was local and synthetic. A temporary mode-0600 copy of the retained Grok login forced
the CLI proxy path but was neither logged nor sent to an external upstream. Temporary roots, identity
registries, processes, sockets, stores, and login copies were removed. Evidence contains hashes and
structural observations, not credentials or prompt/response/tool content.

## Decision

Accept M02-T01, M02-T02, and M02-T03 for the declared Grok CLI 0.2.93 wrapper contract. The assembled
production adapter now supports the verified new/continue/resume/fork identity flows, non-stream and
stream transport, cancellation, typed outcomes, usage normalization, and compatibility enforcement.
Tool-bearing wire behavior remains version-conditional until a real upstream row is accepted; this does
not weaken the verified local side-effect/output-boundary behavior. M13-V04 remains the independent Phase 2
assembled-system gate.
