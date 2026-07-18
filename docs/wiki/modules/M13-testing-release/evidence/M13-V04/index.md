# M13-V04 evidence — Phase 2 backend acceptance

Result: accepted on 2026-07-18.

## Passing local packet

- Production application and gateway assemble M01–M09 over real loopback HTTP and a programmable upstream.
- Final full suite passed 229/229, evidence coverage passed 88 requirements / 52 tasks, and the Phase 1
  audit remained green. The independent M01 verifier passed a 100-request/10-account run.
- Component and verifier suites cover arbitrary account counts through 10,000, queue/load/fairness,
  exact streaming/backpressure, OAuth/credential state, sessions, accounting, events, v4 persistence,
  backup/restore, corruption, and actual SIGKILL recovery boundaries.

## Real-account packet

- D04/D06: two distinct authorized accounts passed new, same-account continuation, and bidirectional
  cross-account cumulative-text continuation on Grok CLI 0.2.93. M05-V01/V02 and M06-V01 are accepted.
- D08: the disposable second account refreshed with observed server rotation, was remotely revoked,
  rejected the revoked credential with 400 `invalid_grant`, deduplicated on browser reauthorization, and
  refreshed successfully with another observed rotation. M03-V02 is accepted.

## Final verification

- `npm test`: 229/229 passed.
- `npm run check`: passed.
- `npm run evidence:check`: 88 requirements / 52 tasks, no errors or secret findings.
- `npm run phase1:audit`: passed with 10 evidence bundles, 10 tasks, and 9 discovery entries.

All Phase 2 exit criteria are represented by accepted module and assembled evidence. Unknown tool-bearing
or compacted cross-account context remains explicitly fail-closed and is not represented as an automatic
migration guarantee.
