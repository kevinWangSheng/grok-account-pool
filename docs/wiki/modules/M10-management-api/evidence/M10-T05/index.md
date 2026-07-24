# M10-T05 execution evidence (R2 batch 2)

- Task: `M10-T05` — Typed Dashboard snapshot and analytics API
- Execution date: 2026-07-24
- Candidate: executed current local worktree; no acceptance claim — `M13-V06` owns verification
- Environment: macOS arm64 (Darwin 25.1.0), Node per repo toolchain, SQLite through `node:sqlite`

## What shipped

- `src/management/domains/t02-dashboard.mjs` — snapshot composer (`grok-pool-dashboard-snapshot/v1`).
  M07/M08 own every formula; M10 validates, selects and maps. Pool-level "depletion" is a selection
  (earliest projected exhaustion among eligible accounts), never arithmetic.
- `src/management/domains/t02.mjs` — `getDashboard` takes `?timeframe=1d|7d|30d` (default `7d`,
  R2 addendum), rejects others with typed `dashboard-timeframe-invalid` (400). Async runtime health
  probe runs before the storage scope; all storage reads then execute inside ONE
  `store.readSnapshot` (made reentrant in `src/storage/store.mjs` — a nested readSnapshot joins the
  enclosing snapshot), so `snapshotId` binds account, operational and accounting reads at one boundary.
- `contracts/management-v1.openapi.json` — `Dashboard` schema fully typed (explicit properties,
  required arrays, `additionalProperties:false` on stable objects, type-array nullability), new
  components `MetricCell`, `TrendPoint`, `ComparisonPair`, `DashboardLatency`, `QuotaWindowView`,
  `DashboardQuotaAccount`, `DashboardProjectionRow`, `DashboardUnavailable`; new `Timeframe`
  parameter; operation annotations moved to `M10-T05` / consumer `M11-T05`. Registry + generated
  client regenerated deterministically (`npm run management:generate`, validated by
  `npm run management:contract`: 49 operations, registry and client in sync).
- M08-T03 result update executed inside this batch (same source rows, no new formula):
  `aggregateWindow` buckets now carry per-bucket `tokens` (same known-zero/null semantics as window
  totals) and `averageLatencyMs` (total_ms/eligible per bucket) feeding the snapshot `trends`.
- Account view (`AccountManagementService.#accountView`) resolves `plan`/`planQuality` with the R2
  fallback: OAuth id-token plan claim, else latest collected `provider.subscription.tier`
  observation (`store.latestQuotaLabel`).

## Verification

- `test/m10-t05-dashboard-snapshot.test.mjs` (4 tests): full composition over real Phase2Store +
  real `OperationalAnalyticsQuery` + real `AccountingLedger`/`AccountingQueryService`:
  - schema validation of the composed body against the generated contract for 1d/7d/30d
    (bucketCount 24/28/30) via `validateSchema` — zero errors; known zeros preserved
    (`requests.total === 0`, `errorRate === null`, trend zero points).
  - quota rows (limit 1000 / used 300 / usedPercent 30 / derived remaining 700), aggregate
    exclusions with reasons, plan fallback (`GrokPro` from tier observation, quality authoritative),
    projection prerequisites (eligible: 2 ordered samples → `linear-observed-rate`, depletion
    `2026-07-14T12:00:00.000Z`, pace absolute total 1000; source reconciliation against
    `quotaWindows`/`quotaProjection` verbatim).
  - negatives: invalid timeframe rejection; extra property / missing required / wrong quality enum /
    malformed timestamp all rejected by the schema; privacy scan (no raw account id, identity hash
    or identity string in the serialized body).
  - quota known + projection ineligible degrades into typed `prerequisites`/`unavailable`, with
    `depletion`/`pace` null — never fabricated.
- Degraded composition without operational/accounting dependencies covered in
  `test/m10-t02-domain.test.mjs` (typed `unavailable` entries `quota` + `requests`, null metrics
  with `quality.quality === 'unknown'`).
- Assembled HTTP: `npm run test:m10` 51/51; full `npm test` 404/404 including
  `m10-v01-management-api` dashboard-over-HTTP and `phase3` harness.

## Commands (all green on 2026-07-24)

```text
npm run management:generate && npm run management:contract
npm run check && npm test            # 404/404
npm run test:m10                     # 51/51
npm run evidence:check
```

## Cleanup

Isolated per-test SQLite stores under mkdtemp directories removed in `t.after`. No runtime store,
real pool data or accepted evidence touched.

## Post-walkthrough fix (2026-07-24, R2 batch 3 commit)

The owner's live walkthrough exposed an aggregation defect: the real billing route stores quota
windows with valid boundaries but **no provider period label** (`periodKind` null), and the
composer excluded those from `quota.aggregate` — the live Credits card/donut rendered empty while
per-account rows were populated. Fix: only a missing current window excludes an account;
periodKind-null windows aggregate under a null-labeled group (UI titles it "Observed window").
Regression test added (`DSH-API: a valid-boundary window with no provider period label ... still
aggregates`); `npm test` 405/405. Additionally the `getQuotaHistory` operation now declares its
already-implemented `Cursor`/`Limit` parameters (M11-T06 trend consumer); registry/client
regenerated and validated.
