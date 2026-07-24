# M08-T03 execution evidence

- Task: `M08-T03` — Dashboard operational analytics
- Execution date: 2026-07-21
- Candidate: executed current local worktree; fresh task-level review passed; no commit or acceptance claim
- Environment: macOS arm64, Apple M4 (10 cores, 16 GiB), Node v24.18.0, SQLite through `node:sqlite`
- Dataset: deterministic `dashboard-scale-20260719-v1`; 100 accounts, 100,000 logical requests,
  300,000 attempts, 10,000 sessions, 30 retained days
- Verifier: `M13-V06` remains responsible for independent verification and acceptance

## Procedure and commands

The implementation was exercised with frozen UTC time, isolated SQLite directories, independent SQL and
fixture expectations, a separate concurrent writer, restart/reopen checks, a real v4-to-v5 migration fixture,
an intentional `NOT INDEXED` negative control, and an uncontended F06 scale run. Every normative F06 warmup
and sample first performs a request state transition to force aggregate-cache invalidation while SQLite/OS
pages remain warm. Exact commands and results are in [commands.txt](commands.txt).

## Artifacts

- [metric-definitions.md](metric-definitions.md) — fixed formulas, source ownership and null semantics.
- [domain-result-contract.md](domain-result-contract.md) — exact M08 domain result supplied to M10.
- [source-reconciliation.md](source-reconciliation.md) — canonical fixture and independent SQL equality.
- [boundary-percentile-session-matrix.md](boundary-percentile-session-matrix.md) — edge, percentile and
  active-session cases.
- [snapshot-concurrency.md](snapshot-concurrency.md) — one-snapshot behavior and cache invalidation.
- [query-plan-index-report.md](query-plan-index-report.md) — production plans and missing-index control.
- [performance.json](performance.json) — raw F06 environment, samples, profiles, plans and memory readings.
- [performance-report.md](performance-report.md) — threshold judgment and explicitly retained cold-path risk.
- [privacy-report.md](privacy-report.md) — prohibited-field and identifier scan result.
- [commands.md](commands.md) — reproducible command log and cleanup statement.
- [commands.txt](commands.txt) — plain-text exact command/result handoff.
- [verification-report.json](verification-report.json) — machine-readable checks and pending review state.

## Redactions and cleanup

No live account, credential, prompt, response, tool payload, email, label or direct account identifier was
used. Fixture UUIDs are synthetic. The scale database lived in a mode-0700 temporary directory and was
removed in `finally`; only aggregate measurements and query-plan text were retained. No runtime store or
accepted evidence was modified or deleted.

## Observed result and conclusion

All task-owned DSH-U08/DSH-DB-003 cases pass, source totals reconcile, the missing-index control is detected,
and the declared 20-sample forced-miss p95 bound passes for every timeframe. Unchanged cache-hit results are
reported separately and are not used for the gate. Fresh task-level review passed the repaired packet, so the
task is `executed`; this bundle does not claim `verified` or `accepted` before M13-V06.
