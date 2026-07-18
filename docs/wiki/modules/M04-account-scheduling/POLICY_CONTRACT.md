# M04 scheduler policy and runtime contract

Contract ID: `grok-pool-scheduler-policy/v1` and `grok-pool-scheduler-runtime/v1`
Status: T01/T02 executed and M04-V01 accepted; conditional real D04 text portability is a downstream M05/M06 fact

## Selection policy

- Strict priority selects the highest eligible tier. Within that tier, normalized service count divided by
  effective weight provides deterministic smooth weighted fairness.
- Effective weight combines configured weight, explicit capacity quality/freshness, and current load.
  Fresh authoritative availability has multiplier 1; derived 0.8; estimated 0.6; stale/missing/unknown 0.25.
- Unknown or stale capacity may participate conservatively but remains labelled `conservative-unknown`.
  Exhaustion, ambiguous rate-limit/exhaustion, concurrency restriction, authorization invalidity, plan
  restriction, and upstream overload are excluded.
- Manual selection and recovery selection never bypass lifecycle, capability, capacity, health, or M06
  recovery-eligibility constraints.
- Every evaluated account retains inclusion/exclusion reasons, capacity source quality/freshness, configured
  and effective weight, load, policy version, and final reason in the admission transaction.

## Runtime

- A first admission atomically creates the durable conversation binding, active/queued admission, decision,
  per-account evaluations, and fairness counter. Existing bindings override new selection and are never
  silently reassigned.
- Default tested limits are configurable; tests cover per-account/global limits, bounded FIFO queue,
  deadline timeout, cancellation, overload rejection, release/promotion, and restart.
- Drain preserves bound work and blocks new selection. Disable/remove block admission. Health transitions
  are healthy → cooldown → circuit-open → single half-open probe → healthy/circuit-open with CAS versions.
- M04 selects recovery targets only; M06 owns replay/migration safety.

## Predeclared thresholds

- Large candidate fixture: 10,000 accounts.
- Selection latency: 100 measured post-warmup samples, p99 ≤ 50 ms.
- Fairness: 100,000 selections, absolute share error ≤ 0.5 percentage points.
- No oversubscription: active global and per-account row counts never exceed configured limits.
- Queue: fixed maximum cardinality and per-item deadline; no unbounded in-memory waiter list.
