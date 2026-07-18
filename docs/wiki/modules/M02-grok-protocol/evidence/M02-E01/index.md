# M02-E01 interim evidence

- Task: [M02-E01](../../tasks/M02-E01-request-and-conversation-matrix.md)
- Date: 2026-07-17
- Result: inconclusive; executed and pending M13-V01

## Environment and procedure

- macOS Darwin 25.1.0 arm64, Node v24.18.0, Grok CLI 0.2.93 (`f00f96316d4b`).
- One retained authorized account; identifiers excluded. Unique UUID sessions, disabled memory/subagents/web
  search, and an isolated temporary working directory.
- Ran three-turn, concurrent, resume, fork/source, and tool-bearing headless flows through the local proxy.
- Extended response observation, regression-tested it, and ran a response-structure fixture.
- Deleted all six exact test sessions and the exact temporary directory after deriving sanitized results.

## Sanitized observations

- The first run contained 103 requests across 11 CLI turns: `/models` 1, `/settings` 26,
  `/bundle/archive` 1, `/feedback/config` 11, `/responses` 22, session `signals` 11,
  `turn-deltas` 11, and `/traces` 20.
- Main `/responses` calls had no observed session-route identity and used the prototype `default` bucket.
  Session UUIDs appeared on later `signals` and `turn-deltas` paths.
- Each turn produced two `/responses` calls. Updated capture showed function-call SSE event types on one and
  output-text event types on the other; both completed with HTTP 200.
- Resume preserved its UUID. Fork used a new UUID while its source continued under the original UUID.
- Two exact-output fixtures returned duplicated text. This needs reproduction and alternative-explanation
  review; it is not yet a product conclusion.

## Redactions

Raw structural JSONL remains ignored under `.local/`. This bundle excludes account identity, credentials,
prompts, response text, thoughts, and raw event data.

## Conclusion and remaining work

The current prototype cannot assign the main model request using `/sessions/:id` alone because that signal
arrives on auxiliary calls after unkeyed `/responses` traffic.

The updated full run then exercised 12 turns and recorded 112 requests: 27 `/responses`, 12 `signals`, 10
`turn-deltas`, 22 traces, and five distinct session-route hashes. All 27 main `/responses` calls remained
`default` and had no candidate identity paths. Auxiliary session calls were 200 in the first run but 403 in
the full rerun, so the evidence cannot distinguish creation timing, client credential ownership, or another
unobserved upstream identity. Input arrays grew structurally across continuation turns, but shape-only
evidence cannot prove content completeness. D01 is therefore inconclusive rather than supported.
