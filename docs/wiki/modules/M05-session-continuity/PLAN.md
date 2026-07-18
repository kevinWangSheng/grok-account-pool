# M05 — Session and conversation continuity

Status: T01/T02 executed; V01/V02 accepted with conditional real D04 text portability.

## Goal

Maintain truthful, durable logical-conversation identity and account affinity across turns, client
restart, service restart, resume, fork, completion, and recovery.

## Scope

Included: local route identity, upstream identity, lifecycle, account binding, turn state, context
completeness, ownership, usage linkage, migration history, restart recovery, and concurrency control.

Excluded: selecting an account (M04), performing migration (M06), protocol parsing (M02), and storage
mechanics (M09).

## Requirements

- `M05-R01` Every supported logical conversation shall have a stable local route identity derived from
  accepted protocol evidence, not a global fallback shared by unrelated conversations.
- `M05-R02` The system shall persist mappings among local route identity, upstream conversation/session
  identities, client identity where required, and the bound account.
- `M05-R03` New, continue, resume, fork, completion, cleanup, and recovery shall have explicit state
  transitions and observable outcomes.
- `M05-R04` Account affinity shall remain deterministic until an accepted lifecycle or migration event
  changes it.
- `M05-R05` Concurrent turns and duplicate requests for one conversation shall be serialized, rejected, or
  safely coordinated according to an explicit policy.
- `M05-R06` Each turn shall record whether the available context is complete enough for replay or
  reconstruction and whether upstream state is account-owned.
- `M05-R07` Restart recovery shall not invent completed turns, lose accepted bindings, or expose partially
  committed state as healthy.
- `M05-R08` Session usage totals and migration history shall be traceable to request and accounting events
  without storing prompt or response bodies by default.

## Domain state and interfaces

The required model includes logical conversation, upstream identity, account binding, turn attempt,
context-completeness classification, lifecycle state, and migration reference. M05 consumes normalized
M02 signals and exposes transactional state operations to M04 and M06 through M09.

The [logical-identity intake contract](LOGICAL_IDENTITY_CONTRACT.md) is reviewed for M02-T03. It accepts
the local wrapper identity/operation facts from D01 while leaving D02-D04 context, ownership, persistence,
binding, and lifecycle decisions explicitly under M05 evidence and implementation gates.

## Failure behavior

Ambiguous identity never silently merges unrelated conversations. Missing or conflicting mappings produce
an explicit recoverable or terminal state. Partial writes are recovered transactionally.

## Accepted decisions and evidence

- [M05-E01](evidence/M05-E01/index.md) verifies local state/restart invariants and accepts bidirectional
  cross-account continuation as conditionally portable for cumulative uncompressed text wrapper flows.
- [M05-E02](evidence/M05-E02/index.md), combined with M02-V01, accepts D02 `supported-wrapper` identity and
  D03 `complete-cumulative-text-no-compaction` context for Grok CLI 0.2.93. Tool/compaction context remains
  unknown and fail-closed.
- [M05-T02](evidence/M05-T02/index.md) executes durable wrapper identity, lifecycle, mapping, concurrency,
  affinity, and truthful context/ownership state. [M05-T01](evidence/M05-T01/index.md) executes restart/crash
  recovery plus usage/migration linkage. [M05-V01](evidence/M05-V01/index.md) and
  [M05-V02](evidence/M05-V02/index.md) independently accept the module within the conditional D04 contract.

The prototype `default` bucket is not an accepted conversation identity.

## Requirement coverage

| Requirement | Owning tasks | Verification |
|---|---|---|
| M05-R01–R06 | [M05-E01](tasks/M05-E01-conversation-identity-and-context.md) | M13-V01 |
| M05-R01, R03, R05, R06 follow-up | [M05-E02](tasks/M05-E02-wrapper-identity-and-context.md) | [M05-V02](tasks/M05-V02-conversation-lifecycle-and-affinity-state.md), M13-V04 |
| M05-R01–R06 production behavior | [M05-T02](tasks/M05-T02-conversation-lifecycle-and-affinity-state.md) | [M05-V02](tasks/M05-V02-conversation-lifecycle-and-affinity-state.md), M13-V04 |
| M05-R07, R08 | [M05-T01](tasks/M05-T01-durable-session-recovery.md) | [M05-V01](tasks/M05-V01-durable-session-recovery.md) |

## Completion criteria

Every supported conversation flow has deterministic identity and state transitions, bindings survive
restart, concurrent behavior is proven, and migration/accounting consumers receive complete truthful
state.
