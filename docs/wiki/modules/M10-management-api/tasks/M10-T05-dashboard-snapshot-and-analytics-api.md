# M10-T05 — Typed Dashboard snapshot and analytics API

Status: executed (2026-07-24, R2 batch 2 — see "R2 batch 2 result update" below;
M13-V06 owns independent verification and acceptance)
Module: M10
Requirements: M10-R01, M10-R02, M10-R04, M10-R05, M10-R09, M10-R12, M10-R13
Depends on: M08-T03 executed; M07-T03 executed or an accepted unavailable quota capability; M10-T01–T04 executed
Verified by: M13-V06
Test plan: [DSH-API/RT](../../../DASHBOARD_TEST_PLAN.md#6-api-and-assembled-runtime-test-cases)

Live-event ownership: M10-T04 owns SSE transport, ordering, resume cursor, duplicate/gap/backpressure and
snapshot reconciliation. This task owns only typed Dashboard resource-event payload additions and snapshot
invalidation mappings required by M11-T05.

## What to build

Replace the weak Dashboard object with a generated, strongly typed snapshot contract that composes M08
operational analytics, M07 usage/quota/projection queries and account/runtime state at one declared
observation boundary. Provide timeframe selection and explicit unavailable/degraded sections.

## Canonical endpoint

Keep `GET /api/management/v1/dashboard`. Add query `timeframe=1d|7d|30d`, default `1d`. Do not create a
second private Dashboard endpoint. Recent request/event detail continues to use existing collection APIs.

The response must contain:

```text
snapshotId, observedAt, timeframe { key, from, to, bucketSeconds, bucketCount }
accounts { total, serving, attention, states, quality }
requests { total, lastHour, success, failed, errorRate, topError, latency, quality }
tokens { input, output, reasoning, cached, total, quality }
sessions { active, total, definition, activityTtlSeconds, quality }
trends { requests[], tokens[], errorRate[], latency[] }
comparison { canCompare, requests, tokens, errors, latency }
quota { accounts[], aggregate, quality }
projections { depletion, pace, prerequisites, quality }
unavailable[] { field, reason, requiredEvidence }
```

Every metric cell with uncertain origin uses the existing source/quality/freshness vocabulary and an
observation timestamp. Arrays use server-aligned bucket timestamps. The OpenAPI schema must use explicit
properties, required/nullability and `additionalProperties: false` for stable objects.

## Composition rules

- M08 and M07 own formulas. M10 validates/maps domain results but does not duplicate aggregation or
  projection calculations.
- `snapshotId` binds account, operational and accounting reads. If exact database snapshot composition is
  impossible, return the bounded observation times per section and mark the aggregate snapshot degraded;
  never present weakly consistent reads as exact.
- One failing optional quota/projection dependency does not erase operational metrics. It produces a typed
  unavailable entry. A failed required account/operational dependency returns the existing typed problem.
- Zero is preserved as known zero. `null` represents unavailable/unknown and always carries a reason or
  section quality.
- Account quota rows are pseudonymous and contain no email, credential, raw response or provider account ID.
- Contract/client generation remains deterministic and checked into the existing generated-client path.

## Scope and implementation locations

- Update `contracts/management-v1.openapi.json` and generated registry/client through existing scripts.
- Update `src/management/domains/t02.mjs` and `src/management/runtime-services.mjs` composition.
- Add focused M10 Dashboard contract/domain/HTTP tests; update fixtures only after the real schema exists.
- Do not implement upstream collection, domain formulas or UI presentation in this task.

## How to verify

```text
npm run management:generate
npm run management:contract
npm run check
npm run test:m10
npm test
npm run phase3:harness
npm run evidence:check
```

Use the generated client over real loopback HTTP against isolated executable domain services. Independently
compare the response with M07/M08 source query results at the recorded boundary.

## Verification cases

- Default/1d/7d/30d and invalid timeframe.
- Empty, zero-valued, normal, large and mixed-quality datasets.
- Operational known + quota unavailable; quota known + projection ineligible; stale/partial/degraded source.
- Bucket count/order/boundaries, previous comparison and all metric nullability.
- Same-source snapshot reconciliation and bounded concurrent ingestion.
- Schema drift, extra property, missing required property, wrong quality and malformed timestamp negatives.
- Generated-client parse/use, endpoint registry owner/consumer rows and backward incompatibility detection.
- Response/log/event privacy scan and payload-size/API-latency thresholds recorded by M13-T05.

## Required evidence

OpenAPI diff summary, generated-artifact determinism hash, positive/negative schema matrix, endpoint/client
coverage, HTTP captures with synthetic data, source reconciliation, degraded/partial matrix, privacy scan,
commands and `evidence/M10-T05/index.md`.

## Cleanup and rollback

Remove isolated servers/stores/ports and generated transient reports. If contract generation fails, restore
only task-generated artifacts through a scoped patch; never discard unrelated working-tree changes.

## Result update

Update M10 API baseline, endpoint registry, M11 consumer mapping, requirement coverage and Phase 3 extension
notes. Mark M11-T05 ready only after the generated client exposes the complete accepted schema.

## R2 parity addendum (2026-07-24)

Source: owner R2 walkthrough + field-level audit of codex-lb (local checkout, `dashboard-page.tsx`,
`utils.ts`, `app/modules/dashboard/*`). Decisions binding for execution:

- **One snapshot, not two.** codex-lb splits `/overview` + `/projections`; the packet's fixed decision
  (one snapshot identity) stands — `projections` is a section of the same response with
  `prerequisites` so the UI can render conditionally without a second call.
- **Timeframe default `7d`** (codex-lb default), options unchanged `1d|7d|30d`. Server bucket specs
  reuse M08-T03 `operationalTimeframes` (1d/1h×24, 7d/6h×28, 30d/1d×30 — same shape as codex-lb).
- **Trends per KPI**: `requests[]`, `tokens[]`, `errorRate[]`, `latency[]`. codex-lb's `cost[]` trend
  is not ported (no USD source). Token-per-bucket data already exists in
  `operationalRequestWindowStats` rows; folding it into `aggregateWindow` buckets is a bounded
  M08-T03 result-update executed inside this batch (no new formula, same source rows).
- **Comparison**: previous equal-length window, `canCompare` from retained-history reach (already in
  M08-T03 `summary()`); expose per-metric previous values for Requests/Tokens/Error-rate deltas.
- **No cost section.** codex-lb "Est. API Cost" card has no Grok equivalent (M07-E03/V03: only
  `cost_in_usd_ticks` presence, no conversion). The snapshot instead exposes the observed
  subscription-credit windows (below); the UI substitutes the card.
- **Quota section** from M07 `quotaWindows`/`quotaAggregates`: per-account rows are pseudonymous
  (pseudonym + label, matching the R2 batch-1 request-row precedent) with `periodKind` as observed
  (currently `monthly` on the real pool — never a hardcoded 5h/weekly pair), `limit`/`used`/
  `remaining` in provider-raw units with `unit`, derived `usedPercent` where computable, `resetAt`,
  source/quality/freshness. Aggregate mirrors codex-lb's pooled remaining/capacity but only over
  accounts with an observed window; excluded accounts are counted with reasons.
- **Projections** from M07 `quotaProjection` (`projectSubscriptionCredit`): needs ≥2 ordered
  observations per account — `prerequisites { satisfied, missing[] }` is mandatory in the response.
  Capacity recommendations are expressed as required additional credits; an account-equivalent form
  is allowed ONLY from observed tier→capacity pairs (2026-07-24 real-pool observations:
  GrokPro→monthly 15000, SuperGrokLite→monthly 5000, provider-raw units, quality derived) — never
  from a hardcoded plan table.
- **Burn-projection KPI card feed**: expose projection burn rate/exhaustion when eligible; the UI
  renders `--` otherwise (codex-lb behavior).
- codex-lb's hardcoded plan→capacity constant tables, warm-up and reset-credit fields are excluded
  (CODEXLB_FULL_PRODUCT_PARITY exclusions). Plan labels resolve with the R2 fallback: OAuth id-token
  plan claim, else the latest collected `provider.subscription.tier` observation (store
  `latestQuotaLabel`, added 2026-07-24 with the batch-1 addendum).

## R2 batch 2 result update (2026-07-24)

Executed exactly per the addendum. `GET /dashboard?timeframe=1d|7d|30d` (default `7d`, typed 400
`dashboard-timeframe-invalid` otherwise) returns one `grok-pool-dashboard-snapshot/v1` body:
`timeframe/accounts/requests/tokens/sessions/trends/comparison/quota/projections/unavailable`
plus retained `pool`/`runtime`. Composition lives in `src/management/domains/t02-dashboard.mjs`
(M10 maps owner results only; pool depletion is a selection of the earliest eligible projection).
Consistency: `store.readSnapshot` is now reentrant, so the handler composes M08 summary, account
views and M07 quota/projection reads inside ONE storage snapshot after the async runtime probe.
`accounts.serving` = scheduler-eligible; legacy `usage`/`capacity`/`operational` fields removed
(accepted backward-incompatible replacement; the only consumers — DashboardV3 and the fixture
server — moved in the same batch, legacy unrouted `Pool.tsx` patched minimally). The typed OpenAPI
schema (explicit required/nullability, `additionalProperties:false` on stable objects) plus new
`MetricCell`/`TrendPoint`/`ComparisonPair`/`DashboardLatency`/`QuotaWindowView`/
`DashboardQuotaAccount`/`DashboardProjectionRow`/`DashboardUnavailable` components regenerate a
deterministic registry/client (49 operations, in sync). Quota rows are pseudonymous
(handle + label + R2 plan fallback via `latestQuotaLabel`); projections carry mandatory
`prerequisites {satisfied, missing[]}`. Evidence: [evidence/M10-T05](../evidence/M10-T05/index.md)
(`test/m10-t05-dashboard-snapshot.test.mjs` — schema positive/negative matrix, timeframe matrix,
quota/projection reconciliation against M07 source queries, privacy scan; `npm test` 404/404).
M11-T05 became ready with the regenerated client and was executed in the same batch.

## Completion condition

The generated client can retrieve and validate one internally described Dashboard snapshot across all
known/zero/unknown/partial states, source totals reconcile, and M13-V06 accepts the HTTP contract.
