# M09 schema migration, backup, and restore contract

Contract ID: `grok-pool-backup/v1`
Status: M09-T03 executed; M09-V01/V02 accepted

## Supported schema policy

- Current first-boot/runtime schema: v4.
- Automatic migration: v2 to v3 to v4, or v3 to v4. v3 creates the separated credential-envelope relation;
  v4 adds encrypted OAuth transactions, authorization metadata, durable refresh operations, and scheduler
  health/admission/decision/fairness state. It also adds hashed conversation mappings, active-turn
  serialization, recovery records, and session links.
- v1 is truthfully rejected as too old because no released v1-to-v2 migration contract exists. A forward
  version is rejected without opening it for mutation.
- Migration creates an authenticated consistent v2 rollback bundle before the database transaction.
- Failure before SQLite commit rolls back. If the database commit is durable while the marker is older,
  the next migration run verifies the v4 contract and advances only the marker.

## Backup bundle

An owner-only bundle directory contains mode-0600 `database.sqlite`, `schema.json`, and `manifest.json`.
The manifest fixes backup ID/purpose/time, schema/domain contract, byte length, SHA-256, credential and
OAuth-transaction counts, both referenced key-version sets, and authentication-key version. Its unsigned canonical JSON is HMAC-SHA-256
authenticated by the separately stored active master key.

SQLite's online backup API creates one consistent database snapshot. Validation checks bundle/file type and
permissions, manifest authentication, byte hash/length, marker, migration contract, `quick_check`, full
`integrity_check`, foreign keys, and both encrypted-envelope counts/key versions. Master-key files are never
copied into the database bundle.

## Restore transaction

Restore requires exclusive writer ownership and validates the whole bundle before touching active files.
It stages private files and records these fsynced journal phases:

1. `prepared`: stage complete, original active files untouched.
2. `old-moved`: original active pair moved to rollback names.
3. `new-installed`: validated backup pair installed but not yet accepted.
4. `verified`: schema opens and every credential and pending OAuth envelope authenticates with the external key provider.

Restart at phases 1–3 restores the old pair; restart at phase 4 keeps the verified new pair and removes the
rollback. An absent/incomplete rollback pair, partial active pair, symlink target, corrupt journal, or stale
schema fails closed. A killed process leaves the writer lock by design; an operator may remove it only after
independently establishing that the recorded owner process is dead.

Restore does not include the key directory and does not overwrite an existing backup target. It never
claims remote revocation, SSD physical erasure, or recovery without all referenced key versions.
