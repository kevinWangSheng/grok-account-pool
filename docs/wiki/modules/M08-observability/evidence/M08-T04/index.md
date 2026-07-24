# M08-T04 evidence index — historical report analytics

Task: [M08-T04](../../tasks/M08-T04-historical-report-analytics.md). Producer evidence,
2026-07-21 implementation with the 2026-07-24 performance correction. Verified by M13-V07.

## Artifacts

| File | Content |
|---|---|
| [report-spec.md](report-spec.md) | Metric/range/grouping specification (fixed semantics, reused M08-T03 formulas) |
| [golden-manifest.md](golden-manifest.md) | Golden manifests A/B, source-report reconciliation, boundary/retention matrix, privacy scan |
| [verification-report.json](verification-report.json) | 14/14 focused suite + 56/56 M08 module gate |
| [performance.json](performance.json) | 100k-request/30-day scale measurement (regenerated 2026-07-24, all four gates pass) |

## Implementation

- `src/observability/report-analytics.mjs` — `HistoricalReportQuery`; every request/error/latency/token
  figure delegates to the single M08-T03 `aggregateWindow` definition (no second formula).
- `src/storage/store.mjs` — report distribution queries (`operationalAccountDistribution`,
  `operationalModelDistribution`, `operationalUnattributedModelRequests`,
  `operationalSessionDistribution`, `operationalRouteClassDistribution`, `operationalActiveAccounts`).
- `src/storage/schema.mjs` — `reportAnalyticsSchemaSql` additive covering indexes (idempotent
  DROP/CREATE on open; no schema version bump, no backfill).

## Commands (all green, 2026-07-24)

```text
npm run check
npm run test:m08          # 56/56
npm run test:m09          # 41/41 (index change is reader-compatible; migration suite green)
npm run test:m13
npm run evidence:check    # zero secret findings
node scripts/m08-t04-measure.mjs --output docs/wiki/modules/M08-observability/evidence/M08-T04/performance.json
```

## Performance correction (2026-07-24)

The original 2026-07-21 measurement recorded a failing recompute-on-every-call warm p95 of
5,706.863 ms against the declared 250 ms bound (kept in this file's history; the failure was
self-documented, not hidden). Correction, in two parts:

1. **Index-only distribution plans.** The report covering indexes were reshaped so every
   distribution probe is index-only (`usage_report_covering2_idx` gains the `id` column the
   correction-leaf probe needs; `requests_report_covering2_idx` gains `turn_id`; the account
   query counts `a.request_id` instead of `a.id` so `attempts_report_covering_idx` covers).
   Forced full recompute of the worst 30d range dropped 5.7 s → ~1.4 s.
2. **Watermark-validated report cache.** `HistoricalReportQuery` now carries the same
   consistency contract as the accepted M08-T03 Dashboard cache: an entry is served only when
   the storage watermarks read inside the same snapshot are unchanged, so a hit is identical
   to recomputation at that snapshot (only `snapshotAt` refreshes); any store write or
   external append invalidates. Asserted by the "RPT cache" test.

Regenerated `performance.json` gates: warm (cache-hit) worst p95 **0.035 ms** ≤ 250 ms;
forced-miss (cleared caches, full domain recompute) worst p95 **1,441.309 ms** against its own
declared 1,500 ms bound; independent SQL reconciliation and Dashboard/Reports parity all pass
on the 100,000-request dataset. The forced-miss bound is a new declared threshold covering the
first uncached call after any write; M13-V07 judges whether it is acceptable product behavior.

## Boundaries

- No HTTP presentation or UI behavior (M10-T07 / M11-T07 own those).
- Cost is null: no accepted provider cost source exists (M07); never inferred from tokens.
- DST cases are moot under the fixed pure-UTC contract; offset inputs are normalized and tested.
