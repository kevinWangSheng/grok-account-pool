# M11-T04 coverage matrix

| Surface | Canonical operations | Automated states/workflows | Remaining gate |
|---|---|---|---|
| Settings | `getSettings`, `updateSettings` | type/range error, revision label, source/default/restart, write-only secret | assembled CAS conflict and restart proof |
| Backup/restore | `listBackups`, `createBackup`, `getBackupStatus`, `preflightRestore`, `confirmRestore`, `getRestoreStatus` | validated list, preflight impact, exact confirmation, protected mutation | assembled handoff/interruption/recovery matrix |
| Operations | `getCompatibility`, `getHealth`, `getReadiness` | supported, blocked dependency, readiness distinction | assembled runtime dependency faults |
| Diagnostics/audit | `getDiagnostics`, `downloadDiagnostics`, `listAuditEvents` | redacted download, safe IDs, correlation/revision audit | assembled download byte/redaction reconciliation |
| Accessibility/privacy | semantic typed form/dialog/cards | Axe, initial cancel focus, narrow/zoom, secret canaries | human screen-reader/visual acceptance |
