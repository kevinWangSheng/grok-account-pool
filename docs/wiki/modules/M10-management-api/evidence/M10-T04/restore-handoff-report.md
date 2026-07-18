# M10-T04 lifecycle restore handoff report

## Protocol

1. `restoreExecutor` validates its input and atomically writes a mode-0600 journal in `pending-response`.
2. The API returns the safe handoff ID and pending phase while the current application remains available.
3. Only the HTTP response `finish` event acknowledges the handoff and permits coordinator execution.
4. The coordinator invokes the application's full shutdown path, verifies `stopped`, and clears the live
   application reference before calling M09 `restoreBackup`.
5. It starts a replacement application through the injected production start factory and publishes that
   reference only after runtime readiness is true.

The public status omits the backup bundle path and data directory. The internal journal retains the bundle
path because a process restart must be able to finish the authorized operation.

## Executable evidence

`test/m10-maintenance-orchestrator.test.mjs` uses real `Phase2Store`, real authenticated M09 backups, and
real `restoreBackup`:

- execution before response acknowledgement is rejected while the original writer remains ready;
- the observed success sequence is exactly `shutdown`, `restore`, `start`, and restored data replaces the
  post-backup mutation;
- tampered backup validation restarts the unchanged prior database and records terminal recovered failure;
- two injected replacement-start failures leave durable `restart-failed`; `resume()` starts the restored
  database and proves the restore function ran exactly once;
- the response hook invokes no coordinator method before the response emits `finish`.

Focused result: 4 passed, 0 failed, 0 skipped. M09 plus T04 integration result: 49 passed, 0 failed, 0 skipped.

## Production composition boundary

- Construct one orchestrator with closures over the active application reference and the same application
  configuration/start function used at initial boot.
- Inject `orchestrator.restoreExecutor` into `ManagementMaintenanceService`.
- Treat `{ pending: true, handoffId, phase }` as an accepted pending operation; do not persist `succeeded`
  until the coordinator's terminal status is observed.
- After writing the confirmation response, call
  `acknowledgeRestoreAfterResponse(response, orchestrator, handoffId, { onError })`.
- On process boot, call `resume()` after the start factory and application reference exist. A
  `pending-response` handoff stays inert because there is no proof the prior response was delivered;
  `restart-failed` resumes only application startup.
- Reconcile the journal's terminal status by `restoreId` into the newly opened maintenance catalog. The old
  service/store is closed during restore and must never be used by the finish callback to write success.
