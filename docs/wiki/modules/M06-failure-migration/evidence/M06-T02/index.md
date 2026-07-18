# M06-T02 durable migration and reconstruction evidence

- Result: `executed` for controlled portable-context fixtures; real cross-account acceptance pending D04/D06.
- Implementation: `src/recovery/migration-service.mjs`, migration transition history, and atomic binding commit.
- Crash fixture: `scripts/m06-migration-crash.mjs`.
- Tests: `test/m06-migration-service.test.mjs`.

`proposed → eligible → reconstructing → ready → committed` has monotonic durable sequence/history and a
bounded attempt count. Reconstruction returns only a structural proof; unsafe context, ownership, output,
or side effects move to manual action. Failures/restart preserve the source binding. An active turn blocks
commit. Binding, migration state, and history commit atomically. SIGKILL after binding/migration/history
writes restores source+ready; only a kill after the committed transaction exposes target+committed.

No real account-A/account-B reconstruction was run, and no controlled fixture result upgrades D04/D06.
