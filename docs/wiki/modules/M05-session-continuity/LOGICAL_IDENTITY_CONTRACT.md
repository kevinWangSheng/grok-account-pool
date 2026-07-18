# M05 logical-identity intake contract

Contract ID: `grok-pool-logical-identity/v1`
Status: D02 wrapper identity, D03 uncompressed text context, and conditional D04 text portability accepted

## Accepted intake

M02-T03 supplies four wrapper-generated UUIDs/operations before account selection:

| Field | Meaning |
|---|---|
| client ID | Stable wrapper installation identity, persisted mode 0600. |
| conversation ID | Stable local route identity; never `default`. |
| turn ID | New for each wrapper-managed client turn/process invocation. |
| operation | `new`, `resume`, `continue`, or `fork`. |
| parent conversation ID | Required only for fork and distinct from the new conversation. |

M02 validates and emits these content-free facts. M05 later owns durable creation, transitions, binding,
concurrency, completion, and conflict decisions. Auxiliary upstream session paths may be correlated to the
validated local context but cannot create or overwrite a binding by themselves.

## Accepted identity and context classification

M02-V01 and M05-E02 resolve D02 for Grok CLI 0.2.93 wrapper flows: the wrapper identity remains stable
across concurrent processes and restart, resume/continue preserve the source, and fork creates a distinct
conversation with an explicit parent before selection.

M05-E02 resolves D03 conditionally for uncompressed text flows. Resume and fork requests contain exact
prior user and assistant turns plus the current user turn; continuing the source after a fork excludes the
fork-only user and assistant turns. M05 records this as `complete-cumulative-text-no-compaction`.

Tool-result completeness, compacted histories, malformed/truncated histories, and upstream-only state
remain `unknown`. The two-account D04 follow-up accepts bidirectional cumulative uncompressed text
continuation for Grok CLI 0.2.93. Unknown context/ownership cannot authorize automatic replay or
reconstruction.
