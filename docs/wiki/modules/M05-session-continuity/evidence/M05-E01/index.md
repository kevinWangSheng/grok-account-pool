# M05-E01 evidence

- Date: 2026-07-18
- Result: accepted conditional ownership/context contract for supported Grok CLI 0.2.93 wrapper flows

Five real CLI session UUIDs produced distinct stable auxiliary route hashes across continuation, concurrent,
resume, and fork flows. Main `/responses` remained unkeyed. Input array lengths increased across turns,
which supports a structurally cumulative hypothesis but cannot prove complete content from shape-only
evidence. Auxiliary calls alternated between all-200 and all-403 across two runs, leaving upstream ownership
ambiguous. A controlled state model verified distinct identities, duplicate rejection, fork parentage,
ownership mismatch, and restart restoration.

The 2026-07-18 D04 follow-up used two distinct authorized real accounts. It established one new and one
same-account continuation on each account, restarted the proxy with the deterministic account order
reversed, and then continued account A's conversation through account B and account B's conversation
through account A. All six Grok CLI processes exited successfully, produced JSON text, received a complete
`response.completed`, and observed no 401/403 ownership or authorization denial. Account order was restored
after the run; rotated refresh credentials remained atomically persisted.

D04 is therefore `conditional-portable` for bidirectional cumulative uncompressed text `/responses` flows
through the Grok CLI 0.2.93 wrapper. Tool-bearing or compacted context is not inferred to be portable and
remains fail-closed. Raw content-free protocol observations remain under ignored `.local/d04/`; the
sanitized matrix is [ownership-matrix.json](ownership-matrix.json).
