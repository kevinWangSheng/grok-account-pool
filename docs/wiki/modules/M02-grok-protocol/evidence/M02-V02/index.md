# M02-V02 independent follow-up verification

- Task: [M02-V02](../../tasks/M02-V02-follow-up-protocol-evidence.md)
- Date: 2026-07-17
- Result: accepted E04 `supported-wrapper`; accepted E05 `unsupported` current transport

## Independent procedure

1. Run the nine E04/E05 component and actual-process tests from clean temporary roots.
2. Launch seven new real Grok processes against a newly created synthetic Responses service and repeat
   direct, concurrent new, resume, fork, source-after-fork, and continue flows.
3. Launch a new actual `pool.mjs` process with a new synthetic store/OIDC/upstream and independently repeat
   8/32/64 MiB slow-client streams, 100 cancellations, and the five-second descriptor check.
4. Compare conclusions with predeclared thresholds without using the implementation report as a pass oracle.
5. Run syntax, full-suite, planning coverage, evidence-secret, and Phase 1 state checks.

Commands:

- `npm run check`
- `npm run test:m02:followup`
- `npm run m02:e04:smoke`
- `npm run m02:e05:measure`
- `npm test`
- `npm run evidence:check`
- `npm run phase1:audit`

## Reproduced results

- Component/actual tests: 9 passed, 0 failed.
- E04: all seven client processes exited 0 with equivalent output; all eight wrapper model requests carried
  a turn ID and one of three correctly related conversation IDs. Concurrent IDs differed, resume/source
  persisted, fork linked its parent, and continue recovered the private cwd mapping.
- E05 wire: all three direct/proxy hashes and byte counts matched.
- E05 64 MiB RSS: 49,496,064 bytes above control, again over 33,554,432; slope 0.7375, again over 0.25.
- E05 cancellation: 100/100 observed; p99 756.31 ms, again over 500 ms.
- E05 cleanup: descriptors returned from 16 to 16.

## Alternative explanations challenged

- The E04 result is not an inferred upstream session ID: direct control had no injected identity, while
  the wrapper deterministically supplied one before local forwarding.
- A later targeted native-header check found `x-grok-session-id` empty on an early model request and
  changing within the same conversation; it therefore does not overturn the accepted wrapper requirement.
- The two concurrent client processes and independent wrapper restarts rule out one process-global default.
- E05 failures reproduced in a new process and store. Exact bytes and zero descriptor delta rule out a
  general fixture corruption or permanent-resource leak as the reason for rejecting the transport.
- Memory and cancellation failures are individually phase-blocking under the predeclared rules; passing
  wire and cleanup cells cannot convert them into a narrower supported result.

## Redaction and cleanup

Only local synthetic model traffic was used. A temporary mode-0600 copy of the retained Grok login enabled
the CLI-proxy code path but was never logged, persisted in evidence, or sent to a real upstream. All child
processes, sockets, stores, login copies, session files, and registries were removed.

## Decision

- Accept M02-E04 as `supported-wrapper` for the declared Grok CLI 0.2.93, one-session-per-wrapper-process
  launch contract. This resolves D01 for that contract; it does not claim an existing unwrapped signal.
- Accept M02-E05 as `unsupported` for the current proxy transport. M02-T02 must implement bounded
  backpressure and downstream cancellation propagation, then pass M02-V01/M13-V04 before support exists.
