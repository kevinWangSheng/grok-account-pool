# M02-E01 — Grok request and conversation matrix

Status: blocked
Module: M02
Requirements: M02-R01, M02-R02, M02-R03, M02-R08, M05-R01, M05-R03
Depends on: EXECUTION.md evidence rules; testing/VERSION_FIXTURES.md; M13-T01 evidence harness
Verified by: M13-V01
Evidence harness: [accepted M13-T01 evidence](../../M13-testing-release/evidence/M13-T01/index.md)

## Question

What complete request sequence and identity signals does each supported Grok CLI conversation flow use,
and which signals are stable enough to form the M02 protocol contract and M05 logical identity?

## Scope

Included: clean startup, new conversation, three-turn continuation, two concurrent new conversations,
resume, fork, completion/exit, tool-bearing turn when available, and auxiliary session/trace calls.

Excluded: cross-account migration behavior and scheduler implementation.

## Execution procedure

1. Record OS, Node, Grok CLI and observed upstream versions plus the protocol-observer revision.
2. Use fresh isolated client state and one authorized test account.
3. Capture a clean startup and one new text-only conversation for at least three turns.
4. Run two new conversations concurrently and interleave their turns.
5. Exit and resume one conversation; fork one conversation and continue source and fork independently.
6. Run one tool-bearing turn if the client supports it.
7. Produce a redacted ordered call matrix containing method, templated path, query shape, header names,
   body shape, candidate identity hashes, response type, and SSE event names.
8. Repeat the matrix on every declared supported CLI version.

## Verification cases

- Each flow has a complete, ordered request/response sequence with no unexplained capture gaps.
- Candidate identity fields remain stable within one logical conversation and differ where expected.
- Concurrent conversations are distinguishable without prompt or response body retention.
- Resume and fork behavior identify whether identities are reused, linked, or replaced.
- Auxiliary calls are correlated with the correct turn or classified as global/background traffic.
- Repeating a flow produces the same contract or a documented conditional difference.

## Outcome rules

- `supported`: stable signals distinguish every required flow and are reproducible across supported versions.
- `conditional`: signals differ under named versions or flows but each condition has a deterministic contract.
- `unsupported`: at least one required flow cannot be distinguished or forwarded truthfully.
- `inconclusive`: capture or fixtures cannot rule out competing identity models.

## Required evidence

- `evidence/M02-E01/index.md`;
- redacted protocol-event files or derived reports;
- versioned request/call matrix;
- candidate-signal comparison and conclusion;
- commands and fixture-reset procedure.

## Cleanup and rollback

Remove isolated client state and raw captures after producing the redacted evidence. Do not remove or
reauthorize the real account unless the run changed its credential state.

## Result update

Update M02 accepted protocol decisions, M05 identity requirements, compatibility matrix, and downstream
M02/M05 implementation tasks. Supersede the prototype `default` routing assumption.

## Completion condition

The accepted evidence determines the request matrix and conversation-signal contract for every declared
supported flow and version, or explicitly proves a product limitation that requires a planning decision.

## Execution note

Executed 2026-07-17 with the updated observer across new, continue, concurrent, resume, fork, source-after-
fork, cancellation, and tool-bearing flows. Evidence is [M02-E01](../evidence/M02-E01/index.md). The result
is `inconclusive` for a stable pre-request conversation key. M13-V01 challenged and blocked D01;
[M02-E04](M02-E04-pre-request-conversation-correlation.md) owns the narrower follow-up.
