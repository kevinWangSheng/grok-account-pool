# M04-T03 concurrency, restart and crash results

Executed on 2026-07-21 with isolated temporary SQLite stores.

## Concurrent activation and decision

- Two activation intents started from activation sequence 0. Exactly one appended revision/activation/audit
  state; the other returned `policy-revision-conflict`. The resulting active sequence and history length were
  both one.
- An admission captured revision 1, then the test committed revision 2 from inside a policy-service boundary
  before candidate evaluation continued. The decision selected with revision-1 overrides and limits, and both
  the returned and immutable stored decision recorded revision 1. The service read the active policy once;
  revision 2 was active for the next decision.

## Restart

An activated policy, immutable version list, active pointer, activation audit and a bound conversation were
closed and reopened. Revision 1, its fairness seed and prior history matched before restart; the next bound
decision retained durable affinity and recorded revision 1.

## Actual-process crash matrix

`scripts/m04-policy-crash.mjs` was SIGKILLed at four transaction checkpoints:

1. after version insert;
2. after active-pointer update;
3. after activation insert;
4. after audit append.

Each checkpoint ran once on an empty policy store and once while revision 1 was already active (eight child
process kills). Reopening showed either the complete pre-existing state or no policy state; no killed attempt
left a partial version, pointer, activation or audit. A new activation then succeeded at the next expected
revision. Related M04 regression also SIGKILLed scheduler assignment at all three existing assignment write
checkpoints and recovered without partial binding, admission, decision or fairness state.

SQLite triggers were challenged directly, outside the store's read-only verification helper. UPDATE and DELETE
against both policy version and activation history failed with `pool-policy-immutable`.

Command result: `test/m04-pool-policy.test.mjs` passed 20/20; the related M04/M09 command passed 57/57.
