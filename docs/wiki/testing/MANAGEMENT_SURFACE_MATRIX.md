# Management surface ownership matrix

Status: reviewed Phase 3 baseline mapped to `contracts/management-v1.openapi.json`; runtime paths remain
subject to M10-T01 conformance and M10-V01 acceptance.

| User surface | M11 owner | M10 owner | Backend owners | Required capabilities |
|---|---|---|---|---|
| Global shell/status | M11-T01 | M10-T01/T04 | M01, M02, M08 | API compatibility, health/degraded/live status, routing and recovery |
| Dashboard/pool | M11-T02 | M10-T02 | M01, M03, M04, M07, M08 | consistent summaries, capacity, health, traffic, errors, freshness |
| Accounts/account detail | M11-T02 | M10-T02 | M03, M04, M05, M07, M08 | arbitrary-count list/detail, lifecycle, controls, quota, usage, bindings, reasons |
| OAuth/reauthorization | M11-T02 | M10-T02 | M03, M08, M09 | start/callback/cancel/deny/expiry/replay/dedup/reauthorize/audit |
| Requests/request timeline | M11-T03 | M10-T03 | M01, M02, M04, M06, M07, M08 | search/page/export and causal attempt/stream/error/retry/migration/usage timeline |
| Sessions/session detail | M11-T03 | M10-T03 | M02, M04, M05, M06, M07, M08 | identity, fork, binding, turn, context/ownership, recovery and usage |
| Migrations/recovery | M11-T03 | M10-T03 | M04, M05, M06, M08, M09 | history, eligibility, source/target, outcome, interruption, manual action |
| Usage/quota analytics | M11-T02/T03 | M10-T02/T03 | M03, M07, M08 | account/model/session/time aggregates, quality, freshness, trends, unknowns |
| Settings | M11-T04 | M10-T04 | M01, M09 | schema/source/default, validation, concurrency, restart, write-only secrets, audit |
| Backups/restore | M11-T04 | M10-T04 | M01, M09 | history/create/preflight/confirmation/progress/failure/recovery/audit |
| Compatibility/diagnostics | M11-T04 | M10-T04 | M01, M02, M08, M09 | versions, supported/conditional/blocked, dependencies, redacted download |
| Health/readiness | M11-T01/T04 | M10-T04 | M01–M09 | healthy/ready/degraded/incompatible/blocked/unavailable and actionable details |
| Audit | M11-T04 | M10-T03/T04 | M08, M09 | mutation/security timeline, filters, correlation, retention and redaction |
| Live management state | M11-T01 plus each page | M10-T04 | M08 plus owning modules | scoped events, cursor resume, duplicate/gap/backpressure/reconcile |

Every row must map to canonical endpoint/event schemas and positive, negative, privacy, accessibility, and
assembled browser cases before M13-V05 acceptance.
