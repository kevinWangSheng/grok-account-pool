# Cross-module discovery register

This register tracks the external and cross-module facts owned by [Phase 1](PHASE1.md). A question is not
resolved by prototype behavior, assumption, or an unreviewed capture.

| ID | Question | Owning task | Blocks | Status |
|---|---|---|---|---|
| D01 | What request sequence represents new, continue, resume, fork, and tool-bearing flows? | [M02-E01](modules/M02-grok-protocol/evidence/M02-E01/index.md); [M02-E04](modules/M02-grok-protocol/evidence/M02-E04/index.md); [M02-V02](modules/M02-grok-protocol/evidence/M02-V02/index.md) | M02/M05 protocol and identity implementation | supported-wrapper for Grok CLI 0.2.93 launch contract; unwrapped signal remains unsupported |
| D02 | Which signals stably identify one logical conversation across concurrent flows and restart? | [M05-E01](modules/M05-session-continuity/evidence/M05-E01/index.md); [M05-E02](modules/M05-session-continuity/evidence/M05-E02/index.md); [M02-V01](modules/M02-grok-protocol/evidence/M02-V01/index.md) | M04 affinity; M05 persistence; M06 reconstruction | supported-wrapper for Grok CLI 0.2.93 pre-request client/conversation/turn/parent identity |
| D03 | Does the client provide complete, incremental, or upstream-only context at each turn? | [M05-E01](modules/M05-session-continuity/evidence/M05-E01/index.md); [M05-E02](modules/M05-session-continuity/evidence/M05-E02/index.md) | M06 replay and migration | conditional: complete cumulative prior user/assistant context for verified uncompressed text flows; tool/compaction/ownership cells unknown |
| D04 | Which conversation/session state is owned by the authorizing account? | [M05-E01](modules/M05-session-continuity/evidence/M05-E01/index.md) | M06 cross-account migration | conditional-portable: bidirectional cumulative uncompressed text wrapper continuation passed on Grok CLI 0.2.93; tool/compaction unknown and fail-closed |
| D05 | What happens at every SSE, cancellation, disconnect, timeout, and malformed-stream boundary? | [M02-E02](modules/M02-grok-protocol/evidence/M02-E02/index.md); [M02-E05](modules/M02-grok-protocol/evidence/M02-E05/index.md); [M02-V01](modules/M02-grok-protocol/evidence/M02-V01/index.md); [M02-V02](modules/M02-grok-protocol/evidence/M02-V02/index.md) | M02 forwarding; M06 output boundary | conditional taxonomy accepted; replacement production transport passes unchanged wire/memory/cancellation/cleanup gates |
| D06 | Which replay and migration cells are automatic, conditional, manual, terminal, or inconclusive? | [M06-E01](modules/M06-failure-migration/evidence/M06-E01/index.md) | M06 implementation; M04 failover | conditional matrix accepted: verified pre-output cumulative-text portability only; tool, compaction, post-output, side-effect, and unknown cells remain manual, terminal, or fail-closed |
| D07 | Which sources expose quota, reset, plan, token usage, rate limit, and exhaustion semantics? | [M07-E01](modules/M07-quota-usage/evidence/M07-E01/index.md) | M04 capacity; M07 accounting; M11 labels | conditional: available class plus explicit unknowns |
| D08 | What are the complete OAuth, rotation, concurrent refresh, revocation, and reauthorization transitions? | [M03-E01](modules/M03-account-oauth/evidence/M03-E01/index.md) | M03 implementation; M09 credential transactions | supported: server rotation observed; remote revoke 200; revoked refresh rejected as invalid_grant; same-identity browser reauthorization and refresh recovery passed |
| D09 | Which fields are forwarded, replaced, removed, rejected, or compatibility-significant? | [M02-E03](modules/M02-grok-protocol/evidence/M02-E03/index.md) | M01 gateway; M02 compatibility | conditional: CLI 0.2.93 only |

## Resolution rules

- `planned`: task exists but has not passed readiness review.
- `running`: task is in progress.
- `supported`, `conditional`, or `unsupported`: evidence has been verified and the module plan updated.
- `inconclusive`: the current task could not distinguish the answer; dependent work remains blocked and a
  narrower follow-up question is registered.

The register links to evidence instead of duplicating conclusions. When a result is accepted, update the
status and the owning module's `Accepted decisions and evidence` section in the same change.
