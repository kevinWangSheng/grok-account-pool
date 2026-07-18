# M05-E02 wrapper identity and context follow-up evidence

- Task: [M05-E02](../../tasks/M05-E02-wrapper-identity-and-context.md)
- Date: 2026-07-17
- Client: Grok CLI 0.2.93 through the accepted wrapper contract
- Fixture: four real client processes per run, local synthetic Responses upstream, two isolated runs
- Result: D02 `supported-wrapper`; D03 `conditional-complete-cumulative-text-no-compaction`; D04 unchanged

## Procedure

1. Reconcile the independently accepted M02-E04/M02-V01 pre-request identity matrix with D02.
2. In a temporary mode-0700 Grok home, run new, resume, fork, and source-after-fork processes with synthetic
   user/assistant canaries and fixed source/fork UUIDs.
3. Inspect bodies only in server memory. Persist only input lengths, lifecycle roles, known-canary presence,
   and pass/fail relations.
4. Remove the entire temporary root and repeat from a new root.

Command, executed twice:

- `npm run m05:e02:smoke`

Both runs completed four of four processes with exit code 0 and the same structural matrix. Body digests
changed because normal request metadata is volatile; the asserted lifecycle and canary-presence relations
did not.

## Observed context matrix

| Flow | Input items | Required current context | Required inherited context | Excluded context | Result |
|---|---:|---|---|---|---|
| new source | 5 | user A | none | B/C/D | pass |
| resume source | 7 | user B | user A + assistant A | fork/current-future turns | pass |
| fork source | 9 | user C | user/assistant A and B | none from later source | pass |
| source after fork | 9 | user D | source user/assistant A and B | fork-only user/assistant C | pass |

The wrapper conversation ID was the source on new/resume/source-after-fork and a distinct fork ID on fork;
only fork carried the source parent. Combined with M02-V01 concurrency/restart/continue evidence, this
resolves stable local D02 identity for the supported wrapper row.

## Limits and challenged alternatives

- This proves cumulative client-supplied context for the accepted uncompressed text flow: exact synthetic
  prior user and assistant canaries were present, not merely a growing array length.
- It does not prove tool-result completeness, compaction fidelity, external upstream retention, or
  cross-account ownership. Those classifications remain explicit `unknown` and cannot authorize replay.
- A later source continuation excluded both fork-only canaries, ruling out a single merged history.
- Every invocation was a new process using persisted session state, so the result is not process-memory-only.

## Redaction and cleanup

The canaries were generated constants, not user content. The evidence stores only booleans, lengths, roles,
and version labels. A temporary 0600 copy of the retained login forced the local CLI proxy path; it was not
logged or sent to an external upstream. Both temporary homes, session databases, wrapper registries,
processes, sockets, and login copies were removed.

## Decision

- Accept D02 as `supported-wrapper` for Grok CLI 0.2.93: stable client/conversation/turn/parent identity is
  available before selection across concurrency, process restart, resume, continue, and fork.
- Accept D03 conditionally as `complete-cumulative-text-no-compaction` for the observed wrapper text flows.
  Tool-bearing, compacted, malformed, and ownership-dependent reconstruction stays `unknown`/fail-closed.
- Keep D04 blocked because only one authorized account is present and synthetic accounts cannot establish
  external account ownership.
