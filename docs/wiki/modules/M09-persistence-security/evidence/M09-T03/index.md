# M09-T03 migration, backup, restore, and corruption evidence

- Task: [M09-T03](../../tasks/M09-T03-schema-backup-restore-and-corruption.md)
- Date: 2026-07-17
- Environment: macOS, Node v24.18.0 built-in SQLite online backup, isolated temporary stores
- Result: executed; M09-V02 accepted, M09-V01 awaits assembled M03–M08 transitions

## Implementation

- `src/storage/maintenance.mjs`: authenticated consistent backup, validation, restore transaction,
  v2-to-v3-to-v4 and v3-to-v4 migration, integrity/foreign-key checks, version rejection, and content-free errors.
- `src/storage/recovery.mjs`: fsynced restore journal and conservative restart recovery.
- `src/storage/store.mjs`: startup recovery before schema preflight and safe open-stage diagnostics.
- `scripts/m09-restore-crash.mjs` and `scripts/m09-migration-crash.mjs`: real process kill points.
- `test/m09-maintenance.test.mjs`: eleven implementation/integration/crash/corruption cases.
- [supported-version and backup contract](../../BACKUP_RESTORE_CONTRACT.md).

## Reproduced matrix

| Area | Result |
|---|---|
| Schema edges | v2→v3 supported with pre-backup; v1 and forward rejected unchanged |
| Migration interruption | transaction fault/SIGKILL rolls back before commit; committed v3 + v2 marker reconciles; marker-written state opens |
| Consistency | adjacent multi-table write appears entirely before or after the online backup snapshot |
| Manifest | owner-only bundle, SHA-256 length/hash, HMAC, schema/domain contract, credential/key index |
| Validation | quick/full integrity, foreign keys, wrong/missing key, tampered manifest, truncation, byte corruption |
| Restore | fresh and replacement targets reproduce snapshot, not later source writes |
| Restore interruption | prepared/old-moved/new-installed roll back; verified commits, under injected faults and real SIGKILL |
| Credential verification | every restored AES-GCM envelope authenticates before commit |
| Safety | partial/symlink/incomplete rollback targets fail without deleting active bytes |
| Full state | populated accounts, credentials/OAuth, authorization/refresh, scheduler health/admission/decision/evaluation/fairness, conversation mapping/recovery/usage-link/migration-link, sequenced migration transitions, conversation/binding/turn/request/attempt, quota/usage, decision, migration, event/audit, setting, idempotency, lease, snapshot, and retention relations retained |

Stale crash locks were removed only after the child exit was observed; production does not infer PID death
or automatically delete an ownership lock.

## Measurement

Command: `npm run m09:t03:measure` with 100 accounts and 100 encrypted credential envelopes.

- source/backup database: 385,024 bytes;
- manifest: 584 bytes;
- consistent backup: 21.628042 ms;
- validation: 2.090750 ms;
- validated restore including 100 credential decryptions: 56.279166 ms.

Command: `npm run test:m09` — 39 passed, 0 failed after independent verifier cases.

All stores, bundles, keys, corrupt copies, journals, locks, and child processes are synthetic and removed.
No retained account credential or external OAuth endpoint is used.
