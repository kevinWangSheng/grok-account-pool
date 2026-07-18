# M09-T01 schema, repositories, and transactions evidence

- Task: [M09-T01](../../tasks/M09-T01-schema-repositories-and-transactions.md)
- Date: 2026-07-17
- Environment: macOS, Node v24.18.0 built-in SQLite, isolated temporary data directories
- Result: executed; independent M09-V01 remains coupled to M09-T03 recovery verification

## Reviewed inputs

- [writer/schema-version contract](../../WRITER_SCHEMA_INTERFACE.md)
- [Phase 2 domain schema contract](../../DOMAIN_SCHEMA_CONTRACT.md)
- accepted D02 wrapper identity and D07 source-quality rules
- explicit `unknown` representation for unresolved D04 ownership and D08 rotation/revocation behavior

No unknown external behavior is encoded as a positive ownership, portability, revocation, or replay default.

## Implementation

- `src/storage/schema.mjs`: complete strict relational schema, foreign keys, checks, unique/idempotency
  constraints, indexes, immutable audit triggers, and schema contract/version. M07 completion advanced the
  first-boot schema to v2; M09-T02 advanced it to v3 for the separated encrypted-envelope relation. Neither
  structural addition is treated as backward-compatible with an older marker.
- `src/storage/store.mjs`: writer-gated SQLite open/preflight, WAL/FULL durability, bounded repositories,
  transactions, compare-and-set state, semantic idempotency, explicit errors, content/credential rejection,
  restart, checkpoint, and owner-only files.
- `scripts/m09-store-holder.mjs`: real second-process writer contention fixture.
- `scripts/m09-crash-writer.mjs`: synchronous kill point inside a real uncommitted SQLite transaction.
- `test/m09-storage.test.mjs`: 15 component/integration cases.
- [schema map](schema-map.md): relation-to-invariant/repository coverage.

## Verification results

| Area | Evidence | Result |
|---|---|---|
| Schema completeness | all named domain/mechanics tables plus migrations and indexes, including the later v3 vault envelope | pass |
| Account cardinality | exact 0, 1, 2, 10, and 100 row checkpoints; bounded pagination | pass |
| Writer authority | mode 0700/0600; second real process rejected; release/reopen succeeds; lease loss blocks mutation | pass |
| Preflight | partial database/marker and old/forward versions rejected without replacement | pass |
| Transactions | injected exception after every one of six request-graph writes rolls all tables back | pass |
| Crash recovery | SIGKILL at each of six in-transaction checkpoints; restart observes zero invented partial rows | pass |
| Constraints/CAS | unique identity/ordinal, foreign keys, state checks, stale account/binding/migration/lease updates | pass |
| Idempotency | exact event/quota/usage/operation duplicate accepted; changed semantics rejected | pass |
| Unknown quality | unknown numeric quota/usage rejected rather than converted to zero or silently ignored | pass |
| Privacy | credential/content key and value canaries rejected; credential table stores opaque vault references only | pass |
| Audit | direct UPDATE and DELETE rejected by database triggers | pass |
| Restart | committed account survives close/reopen; schema contract remains exact | pass |

The first M09 run exposed an `INSERT OR IGNORE` defect: SQLite ignored a CHECK violation and made an invalid
unknown-valued observation look like a duplicate. The implementation now explicitly compares full semantic
identity and returns `idempotency-conflict` for mismatches; the strengthened cases pass.

## Commands

- `npm run check`
- `npm run test:m09` — 15 passed, 0 failed
- `npm test`
- `npm run evidence:check`
- `npm run phase1:audit`

## Cleanup and redaction

All stores, WAL files, lock files, child processes, crash fixtures, and synthetic records use temporary
directories and are removed. Synthetic hashes, UUIDs, pseudonyms, and canaries are not retained outside
the test/evidence definitions. No retained account store or credential was read by M09 tests.

## Conclusion

M09-T01 implements the complete Phase 2 representation, bounded repository, transaction, CAS,
idempotency, single-writer, constraint, restart, and secret-separation mechanics. It is `executed`; M09-V01
will independently accept it together with the later migration/corruption recovery work in M09-T03.
