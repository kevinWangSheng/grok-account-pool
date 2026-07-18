# M10-T04 lane evidence — settings, maintenance, diagnostics, audit, and live services

Date: 2026-07-17  
Status: `in-progress`; owning services and lifecycle restore handoff executed, shared contract/HTTP integration pending.  
Environment: local macOS, Node.js 24.4.1, temporary v4 SQLite stores and backup directories.  
Fixture kind: real local persistence and services with synthetic content-free data.

## Commands

```text
node --check src/storage/settings-service.mjs
node --check src/storage/maintenance-service.mjs
node --check src/observability/management-service.mjs
node --check src/management/domains/t04-service.mjs
node --check src/runtime/maintenance-orchestrator.mjs
node --test --test-concurrency=1 test/m10-t04-services.test.mjs
node --test --test-concurrency=1 test/m10-maintenance-orchestrator.test.mjs
node --test --test-concurrency=1 test/m09-*.test.mjs test/m10-t04-services.test.mjs test/m10-maintenance-orchestrator.test.mjs
npm run check
npm run evidence:check
```

## Implemented lane

- M09-owned typed settings bundle with defaults/source attribution, validation, bundle CAS, idempotency,
  restart reporting, transactional safe-setting/audit commit, and injected write-only secret storage.
- M09-owned durable safe-ID backup/restore catalog; real consistent backup creation and validation; signed,
  expiring, scoped restore confirmation; status/audit/idempotency; explicit restart-orchestrator delegation.
- Restore without an injected lifecycle restart orchestrator returns durable `blocked` with
  `runtime-restart-orchestrator-required`; it never reports success or calls restore against a live writer.
- M08-owned general audit pagination and durable event replay backed by SQLite, followed by bounded live-hub
  delivery with explicit retention/backlog gaps.
- T04 composition for settings, backups, restore status, compatibility, health/readiness, diagnostics,
  audit, events, diagnostic download, and candidate HTTP handler bindings.
- A durable response-finish restore handoff which keeps the confirming connection alive, refuses execution
  before acknowledgement, closes the application and releases the writer lease before calling M09 restore,
  rebuilds the same application after restore, recovers the prior state on restore failure, and resumes an
  already-restored state after restart failure without replaying restore.

## Results and artifacts

- Focused service tests: 5 passed, 0 failed, 0 skipped.
- Focused lifecycle restore tests: 4 passed, 0 failed, 0 skipped.
- M09 + T04 service + lifecycle integration regression: 49 passed, 0 failed, 0 skipped.
- [settings-transition-matrix.md](settings-transition-matrix.md)
- [maintenance-and-restore-matrix.md](maintenance-and-restore-matrix.md)
- [restore-handoff-report.md](restore-handoff-report.md)
- [live-diagnostics-report.md](live-diagnostics-report.md)
- [verification-report.json](verification-report.json)

## Privacy and cleanup

API-facing DTOs expose safe operation/backup/restore/audit/event IDs and pseudonyms only. Backup paths,
data directories, keys, confirmation keys, secret setting values, credential records, manifest
authentication, and raw account identifiers are absent. Diagnostic downloads are content-free JSON with a
bounded safe filename. Tests close stores and remove every temporary backup and database directory.

## Remaining integration boundary

- Mainline must add/reconcile the complete T04 OpenAPI schemas/routes and regenerate the shared client.
- Mainline must bind handler candidates and SSE streaming to the shared management transport.
- Mainline must inject `orchestrator.restoreExecutor` into `ManagementMaintenanceService`, preserve the
  returned pending handoff instead of prematurely marking it succeeded, and attach
  `acknowledgeRestoreAfterResponse` only after the confirmation response has been prepared.
- Process startup must call `orchestrator.resume()` after its application reference/start factory are ready.
- M10-V01 remains the independent verification owner.
