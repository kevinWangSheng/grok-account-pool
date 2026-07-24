# M10-T06 privacy, size and latency report

Execution environment: local macOS, Node.js v24.18.0, loopback HTTP, isolated temporary SQLite store, 100
synthetic accounts, 20 measured list requests after fixture creation.

| Measure | Observed | Execution bound | Result |
|---|---:|---:|---|
| 100-row operator list payload | 50,685 bytes | < 256 KiB | pass |
| operator detail payload | 2,589 bytes | < 64 KiB | pass |
| list latency p95 (20 samples) | 25.023 ms | < 2,000 ms | pass |
| binding preview | 20 rows from 25 unreleased | ≤ 20 rows | pass |
| recent failure items | ≤ 5 service bound | ≤ 50 schema hard bound | pass |

The focused privacy assertions scan list/detail/OAuth payloads for raw account UUIDs, upstream identity
hashes, access/refresh token markers, PKCE challenge and OAuth state query material. None appear. Operator
identities remain `acct-`/`oauth-` HMAC handles. Credential expiry/type are obtained inside the M03 OAuth
owner and expose metadata only.

All services, ports, vaults and temporary directories are closed/removed by test cleanup hooks. No live
account, credential or upstream request is used.
