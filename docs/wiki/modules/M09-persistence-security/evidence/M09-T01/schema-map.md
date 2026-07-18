# M09-T01 schema and invariant map

| Tables | Primary invariants | Repository operations |
|---|---|---|
| `schema_migrations` | positive unique version; exact contract ID | open/preflight only |
| `accounts`, `credential_references`, `credential_envelopes` | arbitrary rows; hashed upstream identity unique; general records exclude values; encrypted envelope and reference share monotonic generation | account CAS; M09-T02 vault-only envelope generation CAS |
| `conversations`, `bindings` | wrapper IDs; parent cannot self-reference; one current binding; context/ownership explicit including unknown | create/update CAS, bind/rebind CAS |
| `turns`, `requests`, `attempts` | foreign-key graph; unique attempt ordinal; conditional state transitions; content excluded | create and compare-from transition |
| `quota_observations`, `usage_observations` | source identity idempotency; full attempt/account/conversation/model attribution; freshness/reset/capacity; single-successor immutable corrections; unknown has NULL value | exact ingest/conflict, bounded filtered pages |
| `decisions`, `migrations` | versioned reason/outcome; source/target distinct; bounded attempts; context/ownership retained | create, migration CAS |
| `events` | immutable event identity; causal FK; request sequence uniqueness; content-free JSON | exact idempotent ingest, bounded timeline |
| `audit_events` | append-only triggers; pseudonymous target; content-free JSON | append and bounded query |
| `settings` | secret-free JSON; version CAS | insert/update CAS |
| `idempotency_records`, `entity_leases` | key maps to one semantic result; entity owner changes by CAS | exact dedupe/conflict, lease CAS |
| `query_snapshots`, `retention_runs` | signed-cursor snapshot high-water/expiry and bounded deletion history | create/get snapshot, bounded protected retention |

All tables are SQLite `STRICT`, foreign keys are enabled, journal mode is WAL, synchronous mode is FULL,
the database and schema marker live in a mode-0700 directory, and the main database file is mode 0600.
