# M10-T05 — Typed Dashboard snapshot and analytics API

Status: draft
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

## Completion condition

The generated client can retrieve and validate one internally described Dashboard snapshot across all
known/zero/unknown/partial states, source totals reconcile, and M13-V06 accepts the HTTP contract.
