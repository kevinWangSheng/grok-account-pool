# M11-T02 coverage matrix

| Surface | Canonical operations | Automated states/workflows | Remaining gate |
|---|---|---|---|
| Dashboard/pool | `getDashboard`, `getPool` | totals, capacity, quality, freshness, partial/stale/unknown | assembled source reconciliation |
| Accounts | `listAccounts`, `getAccount` | empty, 3, large cursor, safe search, control metadata | 100+ production-backed fixture threshold |
| Controls | `updateAccount`, `removeAccount`, `refreshAccountAuthorization` | enable, drain, conflict rollback, exact remove confirmation | assembled owning-service audit reconciliation |
| OAuth | `startAuthorization`, `getAuthorizationStatus`, `launchAuthorization`, `completeAuthorization`, `cancelAuthorization`, `reauthorizeAccount` | start, reauthorize, protected UI boundary | real disposable-provider negative matrix |
| Accessibility | semantic cards/forms/dialog, quality text | Axe, keyboard focus, reduced motion, narrow and 200% zoom | human screen-reader/visual acceptance |
