# M04-V01 evidence — scheduler and affinity verification

Result: accepted on 2026-07-17.

- Independent enumeration reproduced 960 lifecycle/capacity eligibility combinations.
- Independent weighted selection produced the declared 1:2:7 shares over 100,000 selections.
- The 10,000-account p99 was 4.537709 ms against the predeclared 50 ms limit.
- A 100-account load held global active work at 32 and per-account work at four, then released every row.
- Three actual SIGKILL assignment checkpoints rolled back binding, admission, decision, and fairness state.
- Restart, FIFO queue, timeout, cancellation, overload, drain/disable, cooldown, circuit, and half-open
  probe cases pass in `test/m04-scheduler-runtime.test.mjs` and `test/m04-scheduler-verifier.test.mjs`.

D04 ownership and replay/migration safety are not scheduler claims; manual/recovery selection continues to
consume those eligibility facts without bypassing them.
