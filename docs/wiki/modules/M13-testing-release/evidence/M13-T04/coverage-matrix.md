# M13-T04 simulated coverage-audit matrix

This is the complete row set consumed by `auditManagementCoverage` for the current reviewed contract. Every
row is explicitly `simulated`: it proves the reusable audit rejects missing links; it is not evidence that
the M10 endpoint or M11 workflow exists or passed against an assembled backend.

| Requirements | Operation/event | Backend owner | M11 consumer | Surface / page / workflow | States | Verifier / evidence |
|---|---|---|---|---|---|---|
| M10-R01,R02; M11-R01,R03,R12,R14 | `GET /compatibility` `getCompatibility` | M01,M02 | T01,T04 | global shell / Compatibility / inspect API-product compatibility | loading,conditional,dependency-failure,terminal | `test/m13-phase3-harness.test.mjs` / `coverage-report.json` |
| M10-R03; M11-R01,R03 | `GET /protection` `getProtection` | M01,M09 | T01 | global shell / Application shell / bootstrap request protection without exposure | loading,forbidden,retrying,terminal | same |
| M10-R01,R02; M11-R01 | `GET /openapi.json` `getOpenApi` | M10 | T01 | global shell / Application shell / load and validate canonical schema | loading,conditional,dependency-failure,terminal | same |
| M10-R01,R02; M11-R01,R14 | `GET /registry` `getEndpointRegistry` | M10 | T01-T04 | global shell / Application shell / validate endpoint-owner-consumer compatibility | loading,partial,conditional,terminal | same |
| M10-R01,R03,R12; M11-R01,R02 | `GET /transport/health` `getTransportHealth` | M01,M10 | T01 | global shell / Application shell / inspect management transport separately | loading,stale,dependency-failure,terminal | same |
| M10-R12; M11-R02,R12 | `GET /health` `getHealth` | M01,M08 | T01,T04 | health-readiness / Health / inspect readiness and dependencies | loading,partial,stale,dependency-failure,terminal | same |
| M10-R05; M11-R04 | `GET /dashboard` `getDashboard` | M01,M03,M04,M07,M08 | T02 | dashboard / Dashboard / inspect reconciled pool summary | loading,empty,partial,stale,unknown | same |
| M10-R04,R06; M11-R05 | `GET /accounts` `listAccounts` | M03,M04,M07 | T02 | accounts / Accounts / filter and page arbitrary counts | loading,empty,partial,stale,unknown | same |
| M10-R06; M11-R05 | `GET /accounts/{accountId}` `getAccount` | M03,M04,M05,M07,M08 | T02 | accounts / Account detail / inspect capability, quota, binding and reasons | loading,partial,stale,unknown,terminal | same |
| M10-R06; M11-R05 | `PATCH /accounts/{accountId}` `updateAccount` | M03,M04,M09 | T02 | accounts / Account detail / change controls and reconcile | validation,forbidden,conflict,retrying,terminal | same |
| M10-R06; M11-R05 | `DELETE /accounts/{accountId}` `removeAccount` | M03,M09 | T02 | accounts / Account detail / scoped removal | destructive-confirmation,forbidden,conflict,terminal | same |
| M10-R06; M11-R06 | `POST /oauth/authorizations` `startAuthorization` | M03,M08,M09 | T02 | oauth / Authorization / start and recover authorization | loading,retrying,validation,conflict,terminal | same |
| M10-R04,R07; M11-R07 | `GET /requests` `listRequests` | M01,M02,M04,M06,M07,M08 | T03 | requests / Requests / search, page, export, causal timeline | loading,empty,partial,stale,unknown | same |
| M10-R04,R08; M11-R08 | `GET /sessions` `listSessions` | M02,M04,M05,M06,M07,M08 | T03 | sessions / Sessions / inspect binding, lineage, turn and recovery | loading,empty,partial,stale,unknown | same |
| M10-R04,R08; M11-R08 | `GET /migrations` `listMigrations` | M04,M05,M06,M08,M09 | T03 | migrations / Recovery / inspect migration and manual action | loading,empty,partial,conflict,terminal | same |
| M10-R09; M11-R09 | `GET /usage` `getUsage` | M03,M07,M08 | T02,T03 | usage / Usage-quota / quality-attributed analytics and table | loading,empty,partial,stale,unknown,conditional | same |
| M10-R04,R07; M11-R12 | `GET /audit` `listAuditEvents` | M08,M09 | T04 | audit / Audit / filter redacted audit events | loading,empty,partial,stale,unknown | same |
| M10-R10; M11-R10 | `GET /settings` `getSettings` | M01,M09 | T04 | settings / Settings / inspect source, defaults and write-only fields | loading,partial,stale,unknown,conditional | same |
| M10-R10; M11-R10 | `PATCH /settings` `updateSettings` | M01,M09 | T04 | settings / Settings / validate and reconcile concurrent edits | validation,forbidden,conflict,retrying,terminal | same |
| M10-R11; M11-R11 | `GET /backups` `listBackups` | M01,M09 | T04 | backup-restore / Backups / inspect bounded history | loading,empty,partial,stale,unknown | same |
| M10-R11; M11-R11 | `POST /backups` `createBackup` | M01,M09 | T04 | backup-restore / Backups / create and reconcile progress | loading,conflict,retrying,dependency-failure,terminal | same |
| M10-R11; M11-R11 | `POST /restores/preflight` `preflightRestore` | M01,M09 | T04 | backup-restore / Restore / validate and show scoped effect | loading,validation,conflict,dependency-failure,destructive-confirmation | same |
| M10-R11; M11-R11 | `POST /restores` `confirmRestore` | M01,M09 | T04 | backup-restore / Restore / one-time confirm and interruption recovery | destructive-confirmation,forbidden,conflict,retrying,terminal | same |
| M10-R12; M11-R12 | `GET /diagnostics` `getDiagnostics` | M01,M02,M08,M09 | T04 | compatibility-diagnostics / Diagnostics / inspect and download redacted data | loading,partial,stale,dependency-failure,terminal | same |
| M10-R13; M11-R13 | `GET /events` `subscribeEvents`; `snapshot.ready`,`resource.changed`,`stream.gap`,`stream.overflow` | M08 | T01-T04 | live-state / Global-domain live / resume and reconcile duplicate,gap,overflow | loading,disconnected,retrying,stale,terminal | same |

Negative self-tests remove an operation row, owner, event list, and evidence reference and verify that each
omission fails the audit. An assembled M13-V05 run must replace these simulated rows with actual verifier and
accepted evidence references rather than reusing this fixture result.
