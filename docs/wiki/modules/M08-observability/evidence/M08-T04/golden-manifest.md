# M08-T04 golden manifests and source reconciliation

Two independent frozen-clock manifest families reconcile the historical report query against
retained source truth; both are automated and re-runnable.

## Manifest A — Dashboard/Reports parity (frozen T0 = 2026-07-20T00:00:00.000Z)

Test: `test/m08-report-analytics.test.mjs` — "RPT parity: preset 1d/7d/30d reports are identical
to the Dashboard summary at one frozen clock".

Fixture: one account, one active-bound session hosting every request turn; five requests on
2026-07-19 (success x3 incl. one retry, failure x2 incl. one missing duration and multi-attempt
failure classes), one request on 2026-07-18, one request per day 2026-06-20..2026-07-17.

Expectation (independently asserted by `test/m08-dashboard-analytics.test.mjs` against the same
formulas): for every preset, `report.summary.{requests,topError,latency,tokens}`,
`report.series` (sans `partial`), `report.comparison.{canCompare,earliestRetainedAt,previous}`
are deep-equal to `OperationalAnalyticsQuery.summary({ timeframe })` at the same frozen clock.
Scale-level parity is re-verified on the 100,000-request dataset by
`scripts/m08-t04-measure.mjs` (`parity` section, all true).

## Manifest B — custom-range independent SQL oracle (FP-F04 style)

Test: "RPT reconciliation: custom-range totals, series and distributions equal independent SQL".

Fixture: two accounts, 100 requests over a custom 14.5-day range (2026-07-05T06:00Z to
2026-07-19T18:00Z), 10% failures, alternating serving accounts, `grok-4` model usage on
successful requests only.

Oracle (independent SQL over the authoritative ledgers, not the operational facts):

- `requests.total/failed/attempts` = direct `requests`/`attempts` counts in `[from,to)`;
- `tokens.input` = sum of active correction leaves (`NOT EXISTS` superseding correction);
- `accountsActive.count` = `count(DISTINCT attempts.account_id)` in range;
- every daily series bucket = an independent per-day `requests` count;
- account distribution rows + unattributed sum = 100; model distribution = 90 `grok-4`
  requests + 10 unattributed; latency p50/p95 = nearest-rank over the known duration vector.

Result: PASS (14/14 tests, see verification-report.json).

## Boundary and retention matrix

| Case | Coverage | Result |
|---|---|---|
| preset 1d/7d/30d aligned windows | parity test | identical to Dashboard, buckets never partial |
| custom hourly range, row exactly at `from` / at `to` / at `to-1ms` / before `from` | range test | half-open inclusion/exclusion exact |
| non-UTC offset timestamp (`-07:00`) | range test | normalized to canonical UTC bucket |
| partial first/last buckets | range tests | `partial: true` only on boundary buckets |
| leap day (2024-02-29) daily range | range test | 30 buckets, leap bucket correct |
| default bucket selection | range test | hour for <= 2d ranges, day above |
| retention truncation (`earliestRetainedAt` inside range) | retention test | `coverage.truncated=true`, `coveredFrom=earliestRetainedAt` |
| previous-range insufficiency | retention/comparison tests | `canCompare=false`, `previous=null` |
| previous equal range with retained history | comparison test | independent SQL oracle equality |
| unknown usage (null token counts), correction chains | token test | observed-only-unknown = null, unobserved = 0 |
| zero terminal requests | retention test (empty store) | `errorRate=null`, `latency=null`, known-zero tokens |
| concurrent uncommitted ingestion | snapshot test | one consistent snapshot; sections agree |
| retry/migration across accounts | distribution test | one attribution per serving account; attempts never inflate requests |
| unattributed rows | distribution tests | account/model unattributed explicit with reason |
| distribution bounding | fold test | top-2 rows + `other` fold, `truncated=true`, `groups=3` |
| validation | validation test | typed errors: preset/conflict/range/width/bucket |

## Privacy scan

Test: "RPT privacy: reports carry no content, credential, or account-identifying material".

- `assertContentFree` passes over the fully serialized report for preset and custom ranges.
- Serialized output contains no raw account UUIDs; accounts appear only as `acct-*` pseudonyms.
- No `prompt|responseBody|credential|Bearer|email|refresh-token` pattern appears in output.
- Fixture UUIDs are synthetic; the scale database lived in a mode-0700 temporary directory and
  was removed in `finally`.
