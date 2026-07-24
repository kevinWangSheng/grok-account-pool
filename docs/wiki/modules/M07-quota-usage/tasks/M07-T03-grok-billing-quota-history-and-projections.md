# M07-T03 — Grok billing, quota history, and eligible projections

Status: executed
Module: M07
Requirements: M07-R01, M07-R02, M07-R03, M07-R06, M07-R07, M07-R08
Depends on: M07-E03 accepted by M07-V03 with at least one supported/conditional quota window; M07-T01/T02 accepted; M09 persistence contracts
Verified by: M13-V06
Test plan: [DSH-U07/DB](../../../DASHBOARD_TEST_PLAN.md#m07-unitintegration)

## What to build

Implement provider-scoped collection and normalization of the exact M07-E03/V03-accepted CLI billing/rate-limit
signals, persist quota-window history, expose current/history aggregates, detect reset boundaries, and
produce depletion/pace only when declared prerequisites are satisfied.

## Fixed domain model

Each observation carries account, provider/channel, metric, unit, scope, period kind, limit/remaining/
used-percent where accepted, period start, resetAt, source, quality, freshness, observedAt and raw-observation
correlation. Unsupported fields remain absent; unknown accepted fields are null, never zero.

The three domains remain separate:

- `subscription-credit`: billing period/credit consumption;
- `upstream-rate-limit`: request/token limit and remaining window;
- `local-token-usage`: response usage already owned by M07-T01/T02.

No projection may combine units across these domains.

## Scope and implementation locations

- Add provider normalization/collection below `src/accounting/`; keep HTTP/credential mechanics behind the
  runtime provider boundary rather than inside the ledger.
- Extend `src/storage/schema.mjs` and `src/storage/store.mjs` only if the accepted observation cannot be
  represented losslessly by `quota_observations`. Any schema change must include forward migration,
  pre-migration backup compatibility, restart and rollback tests.
- Extend `src/accounting/query-service.mjs` and reconciliation code with current window, history, aggregate,
  reset detection and projection eligibility.
- Wire bounded refresh on account authorization/refresh, periodic observation, explicit management refresh,
  and post-response header ingestion as supported by M07-E03/V03. Deduplicate concurrent refresh per account.
- Do not add UI or management HTTP response shaping in this task.

## Expected behavior

- Partial weekly/monthly success persists successful windows and records unavailable reasons for failures.
- Freshness is based on source/window semantics and collection cadence, not page refresh time.
- A reset creates a new period/history observation and never overwrites the prior period.
- Authoritative source data wins over derived data; a projection never changes scheduler capacity by itself.
- Depletion requires valid remaining or used/limit, resetAt and at least two ordered observations in the same
  period. Pace additionally requires a meaningful total capacity and accepted schedule semantics.
- Projection output includes prerequisite results, sample count, method, confidence and unavailable reason.
- Free/unknown/forbidden/non-billing accounts remain serviceable according to existing scheduler rules unless
  an accepted capacity signal says otherwise.

## How to verify

Use a programmable upstream, fake clock and isolated SQLite. Replay sanitized M07-E03 structures plus
independently authored negative payloads. Independently recompute every aggregate and projection from rows.

Commands expected after implementation:

```text
npm run check
npm run test:m07
npm run test:m09
npm test
npm run evidence:check
```

## Verification cases

- Supported weekly/monthly shapes; one-window-only partial success; absent config; schema drift.
- 401 refresh once, 403/404 unsupported, 429 without scheduler poisoning, retryable 502/503/504 once,
  timeout and malformed payload.
- Negative/non-finite/over-100 percent according to accepted semantics, reversed period timestamps, clock
  skew, duplicate observation and late correction.
- Zero/one/two/many accounts; mixed plan/provider states; concurrent refresh deduplication.
- Restart, migration, backup/restore and history retention.
- Same-period monotonic progression, accepted corrections, reset rollover and stale transition.
- Projection with 0/1/2/many samples; zero burn; reset already elapsed; mixed reset times; missing capacity;
  confidence downgrade; authoritative-current precedence.
- Secret/body/account-identity redaction in event, error, log, export and evidence paths.

## Required evidence

Schema/migration report if applicable, normalized field matrix, failure/partial matrix, source-row aggregate
diff, reset timeline, projection prerequisite/accuracy report, concurrency/restart/backup results, redaction
scan, commands and `evidence/M07-T03/index.md`.

## Cleanup and rollback

All automated tests use temporary stores/clocks/upstreams. Remove probe timers and temp stores. A schema
migration failure restores the generated pre-migration backup; never use `git reset` or delete user data.

## Result update

Update M07 accepted decisions/coverage, M10 quota schema input contract, M04 capacity input notes and the
research capability matrix with only verified fields.

Readiness update 2026-07-21: M07-V03 accepted the clean E03 source contract. Implementation may consume
ordered billing-period metadata, provider-scoped subscription labels and the explicitly conditional
history/on-demand/cost/rate-limit shapes. Unknown units remain provider-raw unknown; cost ticks are not USD;
reset headers and plan-specific exhaustion are unavailable; projections still require multiple ordered
same-period observations and every prerequisite declared above. Product acceptance remains M13-V06.

## Execution record 2026-07-24

Built this session:

- Management-refresh trigger wired as a domain service method: `AccountManagementService.refreshQuota`
  (`src/accounts/management-service.mjs`) resolves the pseudonymous handle, calls the collector with trigger
  `management-refresh`, and returns a sanitized per-route summary (no raw account id, no bodies). Threaded through
  `src/management/runtime-services.mjs` and `src/runtime/application.mjs`. No HTTP route/contract op added, per
  the task's prohibition on response shaping.
- Fixed a latent collector defect: `#ingestRoute` iterated `normalized.metrics` for every route, but the
  `user-subscription` normalizer returns no `metrics` array — any successful subscription-tier response threw
  inside the ingest transaction. Now `normalized.metrics ?? []` (`src/accounting/grok-quota.mjs`). This would
  have failed in production, not only tests.
- New `test/m07-t03-quota.test.mjs` (28 tests): normalizer shapes/negatives/drift, route classification
  (401-refresh-once, 403/404, 429, 502-retry-once, timeout, malformed), partial success, concurrency dedup,
  header ingestion, idempotency + late correction, restart, monotonic progression, reset rollover, stale
  transition, projection (0/1/2 samples, zero-burn, reset-elapsed, missing-capacity, precedence, pace),
  aggregates, management-refresh trigger recording, redaction scan, and an in-file v5→v6 migration test with
  pre-migration backup.

Verification: `npm run check` (exit 0); `node --test test/m07-t03-quota.test.mjs` (28/28);
`npm run test:m07` (52/52); `npm run test:m09` (41/41); `npm test` (399/400).

Executed-flip withheld: the single full-suite failure is `test/m01-gateway.test.mjs:346`, which asserts
`health.schemaVersion === 5` while the working tree's `currentSchemaVersion` is 6 (the M07-T03 quota-window
bump). That assertion is stale collateral of the already-landed v6 schema change, read from
`src/runtime/lifecycle.mjs:78`; none of this session's edits touch that path. Corrected 2026-07-24 (`test/m01-gateway.test.mjs` now asserts
`currentSchemaVersion`); the full suite is 400/400 and Status is `executed`. M13-V06 product acceptance remains open.

Evidence: `evidence/M07-T03/index.md`.

## Completion condition

Accepted Grok quota signals survive ingestion, partial failure, correction, restart and reset; source rows
reconcile exactly to current/history queries; projections appear only with satisfied prerequisites; M13-V06
accepts the domain behavior.
