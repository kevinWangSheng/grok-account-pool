# M10-T02 — Dashboard, pool, account, OAuth, and capacity APIs

Status: executed
Module: M10
Requirements: M10-R05, M10-R06, M10-R09
Depends on: M10-T01; executable M03 account/OAuth, M04 pool/control, M07 quota/usage, M08 event, and M09 transaction/audit contracts
Verified by: M10-V01, M13-V05

## What to build

Implement dashboard/pool snapshots and arbitrary-count account/OAuth/control/capacity resources and
mutations through their owning backend services.

## Scope

Included: summaries, accounts, detail, profile/capability, authorization/refresh, OAuth start/callback/cancel,
reauthorize, enable/disable/drain/remove, priority/weight, quota/reset, usage, bindings, eligibility/health,
selection/capacity explanations, conflicts, and audit. Excluded: request/session/migration collections.

## Expected behavior

- Dashboard summaries use a documented snapshot/freshness model and reconcile to detail/aggregate sources.
- Account collections support 0/1/2/10/100 and arbitrary larger sets with stable pagination/filter/sort.
- Mutations delegate to M03/M04, respect lifecycle/concurrency/idempotency/preconditions, and return the
  committed state plus audit correlation.
- OAuth never exposes codes, state, tokens, cookies, or direct credential material to general API clients.
- Quota/capacity values preserve authoritative/derived/estimated/unknown quality and never conflate
  ambiguous 429 with exhaustion.

## How to verify

Exercise the complete account/state/count matrix through real HTTP against executable backend services and
programmable OAuth/upstream fixtures. Compare dashboard totals, account details, mutation transitions,
audit events, source-quality fields, and concurrent outcomes.

## Verification cases

Empty/large pool; every account state; OAuth success/deny/expiry/replay/cancel/duplicate/reauthorize;
concurrent control edits; stale precondition; idempotent repeat; drain/remove conflicts; missing/stale/unknown
quota; eligibility/capacity reasons; dependency degraded/unavailable; canary scans.

## Required evidence

Endpoint/schema coverage, count/state matrix, dashboard reconciliation, OAuth/control transition matrix,
concurrency/idempotency results, quality/freshness checks, audit records, redaction scan, commands, and
`evidence/M10-T02/index.md`.

## Cleanup and rollback

Use synthetic accounts and disposable real accounts only where policy requires them; remove callbacks,
temporary state, sessions, servers, and restore declared retained account state.

## Result update

Update M10/M11 account/dashboard contracts, Phase 3 coverage/readiness, and backend interface findings.

## Completion condition

M10-V01 accepts every dashboard/account/OAuth/control/capacity row at all required fixture sizes with
transactional, audited, privacy-safe outcomes.

## Execution result

The owning account, OAuth, scheduling, and accounting query facades, T02 handler adapter, canonical
contract/registry/client rows, durable cancelled-workflow representation, and atomic account-removal/
credential-cleanup coordination are composed through the production HTTP runtime. Focused and assembled
HTTP/OAuth/control verification passed; M10-V01 accepted the task evidence.
