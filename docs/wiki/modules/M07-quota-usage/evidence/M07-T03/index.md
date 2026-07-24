# M07-T03 evidence — Grok billing, quota history, and eligible projections

Execution date: 2026-07-24. Scope: the collection/normalization/persistence/query/projection surface
for the M07-E03/V03-accepted Grok CLI OAuth billing and rate-limit signals, plus the management-refresh
trigger, schema-migration compatibility, and redaction guarantees.

## Implemented surface (file:line)

- Normalizers + collector — `src/accounting/grok-quota.mjs`
  - `normalizeGrokBilling` (:81), `normalizeGrokBillingCredits` (:150), `normalizeGrokUserSubscription` (:177),
    `normalizeGrokRateLimitHeaders` (:190).
  - Route classification: 200/204 ok/empty, 401 refreshable, 403/404 unsupported, 429 rate-limit-or-exhaustion,
    502/503/504 retryable-once, other 5xx non-retryable, network/timeout/credential — `classifyRouteAttempt` (:206).
  - `GrokQuotaCollector` (:228): per-account in-flight dedup (`collectAccount` :298-304), bounded retry/refresh loop
    (`#collect` :306), route ingestion (`#ingestRoute` :278), response-header ingestion (`ingestResponseHeaders` :375).
  - Fix applied this session: `#ingestRoute` iterated `normalized.metrics` unconditionally; the
    `user-subscription` normalizer returns no `metrics` array, so any successful subscription-tier response
    threw inside the ingest transaction (`storage-operation-failed`). Now `normalized.metrics ?? []` (:281).
    This was a latent production defect, not test-only.
- Runtime provider boundary (HTTP/credentials only) — `src/runtime/grok-billing-probe.mjs` (sanitized
  `{ outcome, status, body }`; bodies never persisted or logged).
- Schema v6 — `src/storage/schema.mjs`: quota-window columns (`quotaWindowColumnMigrations` :488), collection-run
  table + covering index (`quotaWindowSchemaSql` :467), inline columns on `quota_observations` (:607-611).
- Store — `src/storage/store.mjs`: `recordQuotaObservation` idempotency (:1205-1216), `recordQuotaCollectionRun`
  (:1226, content-free `unavailable_fields_json` via `json()`), `listQuotaCollectionRuns` (:1249),
  `listQuotaObservations` provider/period filters (:1300).
- Forward migration with pre-migration backup — `src/storage/maintenance.mjs:324-331` (guarded ADD COLUMN,
  CREATE IF NOT EXISTS table/indexes, backup at :308-309).
- Reconciliation — `src/accounting/reconciliation.mjs`: `quotaWindows` (:149), `quotaCollectionStatus` (:129),
  `quotaAggregates` (:194), `projectSubscriptionCredit` (:228).
- Management query surface — `src/accounting/query-service.mjs:236-258`.
- Management-refresh trigger (new this session) — `AccountManagementService.refreshQuota`
  (`src/accounts/management-service.mjs`), wired through `src/management/runtime-services.mjs` and
  `src/runtime/application.mjs` (passes the live `activeQuotaCollector`). No routes/contract operations added,
  per the task doc's prohibition on HTTP response shaping.

## Normalized field matrix (accepted E03/V03 routes)

| Route | Metric | Unit | Scope | Windowed | Quality |
|-------|--------|------|-------|----------|---------|
| billing | subscription-credit.monthly.limit | provider-raw-unknown | account | yes (billingPeriod) | authoritative |
| billing | subscription-credit.monthly.used | provider-raw-unknown | account | yes | authoritative |
| billing | subscription-credit.monthly.used-percent | percent | account | yes | derived |
| billing | subscription-credit.on-demand.cap | provider-raw-unknown | account | no | authoritative |
| billing | subscription-credit.history.{included,on-demand,total}-used | provider-raw-unknown | account | cycle (resetAt null) | authoritative |
| billing-credits | subscription-credit.on-demand.{cap,used} | provider-raw-unknown | account | no | authoritative |
| billing-credits | subscription-credit.prepaid.balance | provider-raw-unknown | account | no | authoritative |
| user-subscription | provider.subscription.tier | label | account | no | authoritative |
| response-headers | upstream-rate-limit.{requests,tokens}.{limit,remaining} | requests/tokens | request | no (fresh_until = observedAt) | authoritative |

Units for subscription-credit leaves stay `provider-raw-unknown`; cost ticks are not USD; percent is derived
same-unit and only when 0..100. Unknown accepted fields are null with a reason, never zero.

## Failure / partial matrix (verified in test/m07-t03-quota.test.mjs)

| Upstream | Collector outcome | Observations |
|----------|-------------------|--------------|
| 200 valid | ok | ingested; run reason null (or `partial-fields` with `unavailableFields`) |
| one route 404, others 200 | per-route unsupported/ok | successful windows persisted; failed route records unavailable reason |
| 401 then 200 | authorization → ok | credential refresh invoked once, retried, then ingested |
| 403 / 404 | unsupported | no observation |
| 429 | rate-limit-or-exhaustion | no observation; no scheduler interaction (collector holds no scheduler ref) |
| 502 then 200 | upstream-server (retried-once) → ok | one retry, then ingested |
| timeout / network-error | timeout / network-error | no observation |
| 200 non-JSON | malformed (`body-json-parse`) | no observation |
| absent config / schema drift | malformed (`config-missing`) or `unavailableFields` | no partial fabrication |

## Reset timeline

Two same-period runs (used 100 → 300 over the July window) append two observations to the single July window;
`quotaWindows` reports one window whose latest metric wins (used-percent 30). A subsequent run in the August
period (start = prior resetAt) creates a second window: `windows.length === 2`, `windows[1].resetDetected === true`,
`windows[1].rolloverFrom === <July periodStart>`, and the July window's metrics are unchanged (immutable history,
never overwritten). Freshness transitions to `stale` once `fresh_until` (min of resetAt and observedAt + freshness
horizon) elapses at query time.

## Projection prerequisite table (projectSubscriptionCredit)

| Prerequisite | Rule | Unsatisfied reason |
|--------------|------|--------------------|
| window | current window with resetAt and valid boundaries exists | no-current-window |
| reset | resetAt > at | reset-elapsed |
| samples | ≥ 2 ordered numeric samples in the same period | insufficient-history |
| remaining | latest used-percent ≤ 100 | remaining-unknown |

Eligible output: `method` linear-constant-rate, `sampleCount`, `quality` (derived only if every input authoritative;
percent is `derived` so mixed inputs downgrade to `estimated`), `burnRatePercentPerHour`, `projectedExhaustionAt`
(null when it would fall after reset → reason `reset-precedes-exhaustion`, or on `zero-burn`), `pace` (schedule delta
plus absolute totals when a positive limit is known), and `doesNotOverrideCapacity: true`. Verified vector:
used 10%→30% over 24h ⇒ burn 0.8333%/h, remaining 70% ⇒ exhaustion 2026-07-14T12:00:00.000Z (before the Aug reset).

## Concurrency / restart / migration results

- Concurrency: two overlapping `collectAccount` calls for one account resolve to the same result; the probe is
  invoked exactly 3 times (one per route), not 6.
- Restart: after close/reopen of the SQLite store at the same dataDir, observation count is preserved and
  `quotaWindows` reconciles the same window (limit 1000).
- Migration: a fresh v6 store reduced to a v5 shape (quota-window columns dropped, `quota_collection_runs`
  dropped, marker rewound to 5) migrates via `migrateStore` to `currentSchemaVersion` with `fromVersion === 5`,
  a non-null encrypted pre-migration backup present on disk, and the quota columns + collection-run table
  restored afterward.

## Redaction

Injected `email`, `Bearer …`, `xai-…`, and `refresh_token` material in probe bodies never appears in the
serialized collector result, `quota_observations` rows, or `quota_collection_runs` rows (string scan asserts
absence). The store's `assertContentFree` guard rejects credential-like `unavailable_fields` (a `Bearer …`
reason throws `forbidden-value`) while constant reason strings pass. The `refreshQuota` service summary
carries the pseudonymous handle only; the raw account id is absent from its serialization.

## Commands run

| Command | Result |
|---------|--------|
| `npm run check` | exit 0 (syntax check of pool.mjs + all src/scripts .mjs) |
| `node --test test/m07-t03-quota.test.mjs` | 28 tests, 28 pass, 0 fail |
| `npm run test:m07` | 52 tests, 52 pass, 0 fail |
| `npm run test:m09` | 41 tests, 41 pass, 0 fail |
| `npm test` | 400 tests, 399 pass, 1 fail (see below) |

### Full-suite failure (pre-existing, out of scope)

`test/m01-gateway.test.mjs:346` asserts `health.schemaVersion === 5`, but the working tree's
`currentSchemaVersion` is 6 (the M07-T03 quota-window bump). `health.schemaVersion` is read from the schema
marker via `src/runtime/lifecycle.mjs:78`; none of this session's edits touch schema.mjs, lifecycle.mjs, the
marker path, or that test. The stale assertion is collateral of the (already-landed) v6 schema bump and belongs
to the runtime/schema workstream. Reported, not fixed, per task instruction.

## Open items

- M13-V06 product acceptance of the domain behavior remains open (out of scope for this task).
- `test/m01-gateway.test.mjs` schemaVersion assertion needs updating to 6 by the owning workstream.
- No HTTP/contract operation exposes `refreshQuota` yet; the task doc forbids adding one here. A future
  M10 task would surface it as a management operation.
