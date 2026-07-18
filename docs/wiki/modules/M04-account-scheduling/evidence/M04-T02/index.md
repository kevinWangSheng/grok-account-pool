# M04-T02 affinity, concurrency, and health evidence

- Result: `executed` for the durable local runtime.
- Implementation: `src/scheduling/service.mjs`, schema/store scheduler relations, and
  `scripts/m04-admission-crash.mjs`.
- Tests: `test/m04-scheduler-runtime.test.mjs`.

## Results

- Competing first-turn claims converge on one binding; replay is idempotent; existing affinity wins.
- Binding, admission, decision, all candidate evaluations, and fairness state share one SQLite transaction.
- SIGKILL after binding, admission, and fairness-state writes recovers with zero partial rows.
- 100 accounts and 100 admissions held global active count at 32, per-account count at ≤4, queued 68,
  and eventually released all 100 without orphan rows.
- FIFO promotion, deadlines, cancellation, bounded overload, drain/disable, restart, cooldown, exponential
  circuit opening, one half-open probe, and success/failure probe paths pass.
- Backup/restore and v3→v4 migration include scheduler health, admissions, decisions, evaluations, and
  service counters.

M04-V01 remains pending assembled M05/M06 behavior and real D04 evidence; these controlled results do not
claim upstream cross-account portability or replay safety.
