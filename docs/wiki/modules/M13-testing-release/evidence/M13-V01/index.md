# M13-V01 verifier report

- Date: 2026-07-17
- Result: pass with explicit blocked conclusions
- Commands: `npm test`, `npm run evidence:check`, real CLI 0.2.93 matrix through the local proxy

## Reproduction

- 25/25 automated tests passed, including supported SSE, conditional 429, unsupported version, malformed
  stream, cancellation, output/tool boundaries, OAuth misuse/rotation, identity/restart, accounting, and
  migration crash recovery.
- Coverage found 48 accepted requirements and 30 relevant task packets with no ownership/verifier defects.
- Secret scanning found no prohibited classes in checked evidence. Raw structural captures stayed ignored.

## Adversarial challenges

| Claim | Alternative explanation | Resolution |
|---|---|---|
| session UUID identifies the turn | UUID appears only on later auxiliary calls | D01/D02 rejected as stable pre-request contract |
| growing input array is complete context | shape growth can omit or transform content | D03 remains inconclusive |
| auxiliary 403 proves cross-account ownership | unknown session creation/timing can also produce 403 | D04 remains inconclusive |
| 429 means exhausted | transient rate/concurrency restriction is observationally equivalent | D07 requires a discriminator |
| serialized mock rotation proves upstream rotation | mock proves local transaction behavior only | D08 real transitions remain blocked |
| mock reconstruction proves real migration | upstream account ownership was not exercised | D06 real cells remain blocked |

## Verification decision

M02-E03 and M07-E01 are verified and accepted with their named conditions. M02-E01, M02-E02, M03-E01,
M05-E01, and M06-E01 executed but are explicitly blocked/inconclusive. M02-E02's local mock boundaries are
reproducible, but current evidence does not measure streaming memory or cancellation propagation through
the actual pool proxy. Their Phase 2 dependencies remain closed. This satisfies the Phase 1 rule that
unknown behavior must be represented rather than fabricated; it does not claim blocked capabilities work.
