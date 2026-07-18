# M11-T03 coverage matrix

| Surface | Canonical operations | Automated states/workflows | Remaining gate |
|---|---|---|---|
| Requests | `listRequests`, `getRequest`, `getRequestTimeline`, `exportRequests` | search, cursor, retention, success/retry/partial, content-free export | assembled large/concurrent dataset measurement |
| Sessions | `listSessions`, `getSession` | active, fork metadata, interrupted/restart, unknown ownership | assembled binding/source reconciliation |
| Recovery | `listMigrations`, `getMigration`, `recoverMigration` | succeeded, manual action, source-preserving recovery | assembled interruption/fault matrix |
| Usage | `getUsage`, `getUsageAnalytics`, `getQuotaHistory` | account/model rollup, source quality, unknown attribution, chart/table | assembled ledger reconciliation |
| Accessibility/privacy | semantic filters/cards/table and role-described chart | Axe, keyboard-scrollable table, narrow/zoom, content canaries | human screen-reader/visual acceptance |
