# M10-T06 verification matrices

Test source: `test/m10-t06-account-operator.test.mjs` (11 repair tests, all passing in the latest focused run).
Assembled HTTP runs go through the real management transport, so every 200 response is
additionally validated against the canonical OpenAPI schema (a drift fails closed with 500).

## Count matrix (operator list)

| Accounts | Result |
|---|---|
| 0 | `total: 0`, `items: []` |
| 1 | `total: 1` |
| 2 (duplicate labels) | `total: 2`, both rows listed, search distinguishes |
| 10 | `total: 10` (checked incrementally during registration) |
| 100 | `total: 100`; 10×10 signed-cursor pages with zero duplicates and zero gaps |

## State matrix

| Dimension | Values exercised | Evidence |
|---|---|---|
| administrative | enabled (default), disabled (filter), removed (excluded unless filtered) | list filter tests; existing M10-T02 mutation matrix unchanged |
| authorization | authorized, reauthorization-required/invalid/revoked (attention mapping) | unit attention tests + OAuth journey |
| scheduler health | unknown (no row), cooldown (row with cooldownUntil) | bindings/failures test |
| capacity | unknown (no observations), quota-exhausted (authoritative zero quota) | detail test |
| plan/profile | missing (`profile: null`, quality `unknown`), stale authoritative pro | detail test |
| bindings | active + released mix; counts {active:1, released:1, total:2} | detail test |
| recent failures | 1 failed attempt (failureClass `upstream-429`), consecutive=1 | detail test |

The focused suite additionally executes the full Cartesian product of 4 administrative × 6 authorization ×
5 account-health × 8 capacity states: 960 distinct accounts, with exact typed round-trip for every
combination. Scheduler health independently covers healthy, cooldown, circuit-open, half-open and absent/
unknown, including consecutive-failure ownership.

Unknown vs stale vs partial stay distinct: `profile: null` (never observed) ≠
`profile.freshness: 'stale'` ≠ `capacity.quality: 'unknown'`; known-zero quota
(`requests.remaining = 0`, authoritative) produces `quota-exhausted` and scheduler exclusion
with reason `capacity-quota-exhausted`, never a fabricated default.

## OAuth matrix (`getOperatorAuthorization`)

| Scenario | status | countdown | capabilities | actions | finalAccount | errorClass |
|---|---|---|---|---|---|---|
| started | pending | >0 number | launchUrl set, manual+callback true | launch, complete-manual, cancel | null | null |
| cancelled | cancelled | null | launchUrl null | retry | null | null |
| lapsed deadline | expired (write-through persisted) | null | launchUrl null | retry | null | authorization-expired |
| callback success | consumed | null | launchUrl null | refresh, reauthorize | acct-handle (durable audit linkage) | null |
| callback replay | — | — | — | 409 `oauth-state-replayed` (typed, redacted) | — | — |
| duplicate verified identity | consumed | null | launchUrl null | refresh, reauthorize | same acct-handle; exactly one account | null |
| provider denial | denied | null | launchUrl null | retry | null | provider-denied |
| exchange failure | failed | null | launchUrl null | retry | null | exchange-or-commit-failed |
| refresh success | consumed account | — | — | refresh remains available | same acct-handle | null |
| invalid-grant then reauthorize | reauthorization-required → consumed | — | — | reauthorize | same acct-handle | redacted typed refresh rejection |

Secrets scan: no `state=`, `code_challenge`, access/refresh tokens, raw account UUIDs, or
upstream identity hashes in any list/detail/OAuth payload.

## Source reconciliation (detail ↔ paginated source collections)

| Related block | Source of truth | Reconciliation |
|---|---|---|
| requests | `attempts` aggregate | count == seeded distinct requests/attempts/failed |
| sessions | `bindings` | count == binding rows (all states) |
| usage | M07 accounting snapshot | count == `usage.observationCount` |
| audit | `audit_events` | count == `listAudit(targetType:'account', target)` length |

## Generated-client and transport negatives (real loopback HTTP)

| Case | Result |
|---|---|
| malformed account handle (`not-a-handle`) | 400 `invalid-request` (path pattern) |
| unknown account handle | 404 `account-not-found` |
| malformed workflow handle | 400 `invalid-request` |
| unknown workflow handle | 404 `oauth-workflow-not-found` |
| unexpected query parameter (`?bogus=1`) | 400 `invalid-request` |
| concurrent PATCH same revision | exactly one 200, one 409 `compare-and-set-conflict`; detail reconciles to `revision-2` |
| generated-client missing path parameter | local `TypeError`; no request emitted |
| generated-client typed 404 | `ManagementApiError` preserving `account-not-found` problem |
| generated-client query encoding | `limit` and search text encoded and round-tripped |
| click-through account filters | requests/sessions/usage/audit links carry one opaque handle; every 2-row cursor page excludes the second account and total items equal detail counts |

## Boundedness, size, latency

- `recentFailures.items` capped at 5 (service bound, max 50 hard limit at store layer);
  schema declares `maxItems: 50`.
- `bindings.preview` has OpenAPI `maxItems: 20`; a 25-binding assembled fixture returns 20 items,
  `total: 25`, `truncated: true` and exact per-state counts while the related session pages return all 25.
- Quota windows are bounded by distinct metric/scope/model keys (latest-per-key projection).
- Largest formally measured payload: 100-account operator page = 50,685 bytes; full detail = 2,589 bytes.
  Twenty assembled loopback list samples produced p95 = 25.023 ms in the declared `test:m10` run,
  below the predeclared execution bounds of 256 KiB list, 64 KiB detail and 2,000 ms p95.
- List pagination reuses the M10-T02 signed snapshot cursors (no duplicate/missing rows).
