# M07-T01 quota/usage ledger evidence

- Task: [M07-T01](../../tasks/M07-T01-quota-usage-ingestion-ledger.md)
- Date: 2026-07-17
- Result: executed and accepted by M07-V01

## Implementation

- `src/accounting/ledger.mjs`: normalized ingestion, quality/unknown enforcement, full token-category
  preservation, capacity classification, transactional multi-category usage, and exact replay behavior.
- `src/accounting/observability.mjs`: M08 accounting-event adapter with request/attempt/conversation
  correlation and keyed account pseudonyms.
- `src/storage/schema.mjs` and `src/storage/store.mjs`: schema v2 attributed immutable ledger, unique
  correction successors, bounded filters/pages, and semantic conflicts.
- `test/m07-ledger.test.mjs`: classification, source matrix, retries/migration/cancellation, partial usage,
  corrections, arbitrary cardinality, and M08 event integration.

## Verified matrix

| Area | Result |
|---|---|
| Quality/freshness | all 4 qualities by all 3 freshness states; unknown numeric rejected |
| Token semantics | present input/output/reasoning/cached/total retained separately; absent categories not created |
| Attribution | attempt joined to request, account, conversation, model, and time across retry/migration |
| Idempotency | exact quota/usage replay returns existing row; changed semantics fail |
| Correction | source row remains immutable; one successor allowed; contradictory branch fails |
| Capacity errors | exhaustion, ambiguous 429, concurrency, authorization, plan, overload, available, unknown separate |
| Cardinality | 0/1/2/10/100 independent accounts with no fixed identity |
| Observability | content-free M08 quota/usage events use pseudonyms and complete accepted source fields |

The retained [classification and source contract](../../ACCOUNTING_CAPACITY_CONTRACT.md) is the source-
quality matrix and classification table. Test fixtures are the ledger samples; they contain only synthetic
UUIDs, hashes, metrics, and counts.

Command: `npm run test:m07`.

No real account or credential store is read. Temporary SQLite/WAL/lock fixtures are removed, and
`npm run evidence:check` scans retained evidence for secret classes.
