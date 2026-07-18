# M06 — Failure handling and account migration

Status: T01/T02 executed; V01 accepted with conditional real text portability and fail-closed unknowns.

## Goal

Classify failures and recover or migrate conversations without duplicating output, tool calls, external
side effects, or hidden state loss.

## Scope

Included: failure taxonomy, retry boundaries, replay safety, recovery probes, migration eligibility,
conversation reconstruction, transaction state, bounded attempts, outcomes, and audit history.

Excluded: raw protocol parsing (M02), selection policy (M04), source conversation state (M05), and quota
measurement (M07).

## Requirements

- `M06-R01` Authorization, ownership, quota exhaustion, transient rate limit, timeout, network, upstream
  server, malformed stream, cancellation, and client disconnect shall have distinct typed outcomes.
- `M06-R02` Retry and migration decisions shall depend on failure class, output boundary, replay safety,
  context completeness, account ownership, attempt count, and side-effect state.
- `M06-R03` Before client-visible output, replay may occur only when the turn is proven replay-safe and the
  target account can reconstruct all required context.
- `M06-R04` After client-visible output begins, the same turn shall never be silently replayed.
- `M06-R05` Tool calls and other external side effects shall never be automatically duplicated.
- `M06-R06` Migration shall be a durable transaction with source, target, reason, attempts, state,
  timestamps, outcome, and linked request/turn identities.
- `M06-R07` Retry and migration attempts shall be bounded and shall expose a truthful recoverable or
  terminal result when continuation is unsafe.
- `M06-R08` Account cooldown, invalidation, and recovery probes shall be driven by typed evidence rather
  than treating every 429 or 5xx as the same capacity failure.

## Migration state

At minimum: `proposed`, `eligible`, `reconstructing`, `ready`, `committed`, `failed`, and `manual-action`
with idempotent recovery after process interruption.

## Failure behavior

Unclassified failures default to no automatic replay. Failed migration does not destroy the source
binding or conceal partial output. The client and management API receive the accepted recovery state.

## Accepted decisions and evidence

- [M06-E01](evidence/M06-E01/index.md) accepts the safe-default replay/crash matrix and the real
  bidirectional cumulative-text portability predicate; no tool, compacted, output-bearing, side-effect, or
  unknown cell defaults to automatic migration.
- [M06-T01](evidence/M06-T01/index.md) executes the typed Cartesian fail-closed decision engine.
- [M06-T02](evidence/M06-T02/index.md) executes durable bounded reconstruction/migration with atomic binding
  commit and crash recovery. [M06-V01](evidence/M06-V01/index.md) independently accepts the bounded matrix.

## Requirement coverage

| Requirement | Owning tasks | Verification |
|---|---|---|
| M06-R01–R08 discovery | [M06-E01](tasks/M06-E01-replay-and-migration-boundaries.md) | M13-V01 |
| M06-R01–R05, R07, R08 production decisions | [M06-T01](tasks/M06-T01-failure-and-recovery-decision-engine.md) | [M06-V01](tasks/M06-V01-failure-retry-and-migration.md), M13-V04 |
| M06-R03–R07 durable migration | [M06-T02](tasks/M06-T02-durable-migration-and-reconstruction.md) | [M06-V01](tasks/M06-V01-failure-retry-and-migration.md), M13-V04 |

## Completion criteria

The full failure matrix passes with deterministic retry decisions, no duplicated output or side effects,
durable migration history, bounded recovery, and explicit unsupported cases.
