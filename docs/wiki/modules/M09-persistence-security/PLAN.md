# M09 — Persistence and security

Status: M09-T01/T02/T03 executed; M09-V01/V02 accepted.

## Goal

Persist all authoritative backend state transactionally, protect credentials and key material, and recover
truthfully from interruption, schema change, corruption, backup, and restore.

## Scope

Included: schema, repositories, transactions, locks, migrations, encryption, key/file protection, safe
deletion, retention primitives, backup/restore mechanics, corruption detection, and one-writer enforcement.
Excluded: business policy (M03–M08), management APIs (M10), and operator command UX (M12).

## Requirements

- `M09-R01` The schema shall represent arbitrary accounts, authorization/admin/health states, sessions,
  bindings, turns, attempts, quota/usage, requests, decisions, migrations, audit events, settings, and schema
  versions without fixed account slots.
- `M09-R02` Cross-module invariants shall use explicit transactions, constraints, idempotency keys, and
  compare-and-set/locking semantics rather than process-memory timing.
- `M09-R03` Exactly one authoritative writer shall operate a data directory; lock loss or conflict shall
  fail safely and observably.
- `M09-R04` Refresh tokens, access-token caches, and key material shall be encrypted/protected at rest,
  separated from general query records, and never returned through generic repositories.
- `M09-R05` Key creation/loading, permissions, wrong/missing key, rotation, and recovery shall have explicit
  behavior that never silently destroys decryptable credentials.
- `M09-R06` Schema migrations shall be versioned, preflighted, transactional where possible, restart-safe,
  backed up when required, and reject unsupported downgrade/forward versions truthfully.
- `M09-R07` Backup shall capture a consistent durable snapshot; restore shall validate identity, schema,
  integrity, permissions, and credentials before replacing active state.
- `M09-R08` Corruption and partial writes shall be detected; recovery shall not invent completed turns,
  token rotation, assignments, usage, migrations, or audit events.
- `M09-R09` Retention, account removal, and safe deletion shall preserve required referential/audit records,
  remove credentials and caches, and record irreversible effects.
- `M09-R10` Persistence APIs shall expose bounded queries and explicit errors without leaking secrets in
  diagnostics, logs, backups, or test evidence.

## Requirement coverage

The [writer/schema-version interface](WRITER_SCHEMA_INTERFACE.md) fixes the M01/M09 boundary without
inventing evidence-conditioned domain fields. M01 owns the process lease and readiness response to lease
loss; M09-T01 will own durable schema, repositories, transactions, and migrations.

The [Phase 2 domain schema contract](DOMAIN_SCHEMA_CONTRACT.md) fixes every required relation and keeps D04
ownership plus D08 rotation/revocation as explicit unknowns. This unblocks representation, constraints,
transactions, bounds, and single-writer mechanics without unblocking credential behavior or migration.

## Executed decisions and evidence

- [M09-T01](evidence/M09-T01/index.md) implements the complete strict Phase 2 schema, bounded repositories,
  transactions, semantic idempotency, CAS/leases, immutable audits, owner-only single-writer SQLite, and
  restart/crash rollback. D04/D08 unknown fields remain explicit and do not unblock T02/T03 behavior.
- [M09-T02](evidence/M09-T02/index.md) implements AES-GCM credential envelopes, separate owner-only key
  source, generation CAS, optional refresh replacement, bounded cache, atomic key rotation, tamper/wrong-key
  failure, and logical deletion under the accepted local D08 boundary. Remote destructive behavior remains
  M03/M13-gated.
- [M09-T03](evidence/M09-T03/index.md) implements authenticated consistent backups, v2-to-v3-to-v4 and v3-to-v4 migration,
  restore journaling, integrity/corruption rejection, and real SIGKILL recovery. [M09-V02](evidence/M09-V02/index.md)
  independently accepts security/backup/restore.
- [M09-V01](evidence/M09-V01/index.md) accepts schema/transaction/restart/crash/corruption invariants after
  the assembled gateway exercised executable M03–M08 state and event transitions in the same v4 store.

| Requirement | Owning task | Verification |
|---|---|---|
| M09-R01–R03, R10 | [M09-T01](tasks/M09-T01-schema-repositories-and-transactions.md) | [M09-V01](tasks/M09-V01-transaction-and-recovery.md) |
| M09-R04, R05, R09 | [M09-T02](tasks/M09-T02-credential-encryption-and-key-lifecycle.md) | [M09-V02](tasks/M09-V02-security-backup-and-restore.md) |
| M09-R06–R08 | [M09-T03](tasks/M09-T03-schema-backup-restore-and-corruption.md) | [M09-V01](tasks/M09-V01-transaction-and-recovery.md), [M09-V02](tasks/M09-V02-security-backup-and-restore.md) |

## Completion criteria

Schema, transaction, contention, crash-point, encryption, key, permission, migration, backup, restore,
corruption, retention, and deletion matrices pass with no plaintext credential leakage or invented state.
