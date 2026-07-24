# M04 — Multi-account pool and scheduling

Status: T01/T02 executed and V01 accepted for scheduler/affinity behavior; T03 configurable Pool policy
executed with task-level review passed and awaits M13-V07; D04 remains outside scheduler-owned claims.

## Goal

Select and operate an arbitrary number of accounts with deterministic conversation affinity, explainable
capacity decisions, fair configurable scheduling, bounded concurrency, and restart-safe state.

## Scope

Included: eligibility, candidate construction, priority/weight/capacity/load policy, assignment, affinity,
manual selection, concurrency, drain, cooldown, circuits, probes, and selection explanation. Excluded:
account authorization (M03), session identity (M05), migration execution (M06), and quota production (M07).

## Requirements

- `M04-R01` Candidate construction shall combine authorization, administrative state, health, capability,
  quota quality, cooldown/circuit, concurrency, and manual constraints with an explicit reason per inclusion
  or exclusion.
- `M04-R02` New-conversation selection shall support arbitrary account counts and configurable priority,
  weight, capacity, and load without fixed slots or iteration-order identity.
- `M04-R03` Existing conversations shall use deterministic durable affinity until a valid lifecycle or
  accepted migration transaction changes the binding.
- `M04-R04` Assignment and concurrency admission shall be atomic across concurrent requests and restart.
- `M04-R05` Per-account and global limits, queues, timeouts, cancellation, and overload shall have bounded,
  observable behavior.
- `M04-R06` Disable, drain, remove, exhaustion, cooldown, circuit-open, recovery-probe, and manual selection
  shall have defined effects on new and bound conversations.
- `M04-R07` Scheduling shall be fair within predeclared tolerances, resist starvation, and expose the inputs,
  policy version, candidates, exclusions, chosen account, and reason for each decision.
- `M04-R08` Stale, estimated, or unknown capacity shall be handled by explicit policy and shall never be
  represented as authoritative availability.
- `M04-R09` Recovery target selection shall consume M06 eligibility constraints and shall not itself decide
  that replay or migration is safe.

## Requirement coverage

| Requirement | Owning task | Verification |
|---|---|---|
| M04-R01, R02, R07–R09 | [M04-T01](tasks/M04-T01-eligibility-and-selection-policy.md) | [M04-V01](tasks/M04-V01-scheduler-and-affinity.md) |
| M04-R03–R06 | [M04-T02](tasks/M04-T02-affinity-concurrency-and-health.md) | [M04-V01](tasks/M04-V01-scheduler-and-affinity.md), M13-V04 |
| M04-R01, R02, R05–R09 configurable Pool policy/decisions | [M04-T03](tasks/M04-T03-configurable-pool-policy-and-decisions.md) | [M13-V07](../M13-testing-release/tasks/M13-V07-full-product-parity-acceptance.md) |

## Executed evidence

- [M04-T01](evidence/M04-T01/index.md) implements deterministic explainable eligibility and weighted
  selection through 10,000 accounts with independently reproduced lifecycle/capacity and fairness oracles.
- [M04-T02](evidence/M04-T02/index.md) implements transactional affinity/admission/decision state, bounded
  queues, limits, health/circuits/probes, restart, and actual-process crash rollback.
- [M04-V01](evidence/M04-V01/index.md) independently accepts the complete scheduler-owned eligibility,
  fairness, arbitrary-count, affinity, admission, health, restart, and crash matrix.
- [Policy contract](POLICY_CONTRACT.md) fixes capacity treatment and predeclared performance/fairness gates.
- [M04-T03](evidence/M04-T03/index.md) executes versioned Pool policy validation/activation/rollback,
  policy-owned limits and overrides, complete immutable decision replay, and decision analytics. Fresh
  adversarial review passed the repaired per-account limit, pre-side-effect replay, multi-reason and assembled
  active-policy cases; M13-V07 acceptance remains open.

These results do not infer D04 cross-account ownership or M06 replay/migration safety.

## Completion criteria

Account-count, eligibility, fairness, concurrency, affinity, drain, cooldown, circuit, restart, and recovery
target matrices pass with durable explainable outcomes and no fixed account-count assumption.

Full-product completion additionally requires M04-T03/M13-V07 acceptance of versioned validation,
activation, conflict, rollback, restart and aggregate-decision reconciliation through the Pool product area.
