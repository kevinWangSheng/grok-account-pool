# M07-E02 evidence — Grok CLI billing and rate-limit discovery

- Date: 2026-07-21
- Result: **provenance unresolved; M07-E02 remains in progress and field decisions are not acceptable**
- Task: `docs/wiki/modules/M07-quota-usage/tasks/M07-E02-grok-cli-billing-and-rate-limit-discovery.md`
- Authorization: explicit user authorization 2026-07-20 recorded in the task file (3 billing/user GETs
  + at most 1 minimal `/responses`).
- Structured execution result: [`verification-report.json`](verification-report.json)
- Reproducible command log: [`commands.txt`](commands.txt)
- Offline error/body classification: [`classification-matrix.json`](classification-matrix.json)

## Retained-lineage anomaly and fail-closed repair

Two private retained lineages exist. The original-attempt records from the 03:53Z window internally
correlate with the original sanitized bundle and record one credential refresh. The 03:55Z raw-wrapper
records internally correlate with their local sanitized draft and record zero refreshes. The three GET
bodies match across the lineages, but the `responses-minimal` bodies, capture timestamps and refresh
counters do not. Existing evidence cannot establish whether the raw-wrapper lineage is a duplicate
representation or another live execution. Therefore the actual upstream request total and authorization
compliance are not provable.

Default `--reanalyze-local` now detects this conflict and fails closed before writing. The explicit offline
command `--reanalyze-local --lineage original-attempt` regenerates an independent sanitized artifact set
from the original attempt captures and verifies four-route status/hash/bytes/timestamp correlation with the
original bundle. It copies no body, identity or credential-path values. `field-matrix.json` is consistently
attributed to that original lineage and retains normalized, deduplicated field paths/types, but this
attribution does not select a uniquely authoritative execution or accept any field decision. See
[`provenance-anomaly.json`](provenance-anomaly.json).

## Environment

- Repo commit: `58bed3f2e2bdf33253d68cfc529ee5fae2c275e3`
- Grok CLI: `grok 0.2.106 (bde89716f679) [stable]` (accepted client version per `src/protocol/adapter.mjs`)
- Provider host: `cli-chat-proxy.grok.com` (`/v1`)
- Account class: `cli-oauth-subscription`; no account identity or pseudonym is copied into the regenerated
  original-lineage sanitizer output.

## Procedure

1. Built `scripts/m07-e02-grok-billing-discovery.mjs`: default dry-run; live mode requires both
   `--live` and `M07_E02_LIVE_ACK=I-AUTHORIZE-READONLY-PROBE`; budget enforced per route.
2. Dry-run verified: zero upstream requests, zero credential reads/prints, no evidence directory created.
   Live mode without the env acknowledgement refused (exit 2, zero upstream requests).
3. Local prerequisite: the data directory schema marker was v4 vs runtime v5, so the existing
   `migrateStore` maintenance path was run first (v4→v5, pre-migration backup created under
   `.local/migration-backups/`). No upstream call involved.
4. The original-attempt lineage records one refresh and one response per planned route; each retained
   record is internally correlated to the original sanitized bundle. This is a statement about that
   lineage, not proof of the total upstream execution count.
5. The separately retained raw-wrapper lineage records the same three GET body correlations but a different
   `responses-minimal` body and refresh counter. Both lineages are retained; neither is deleted or silently
   chosen as proof of authorization compliance.
6. Raw captures (status + headers + body) were written only under ignored task-scoped local evidence
   storage with mode 0600. Sanitized facts (field paths/types, presence flags,
   period semantics, header classification, body hashes) were extracted; the script self-scan
   (secret classes, email pattern, raw account UUID) passed before any repo artifact was written.
7. `scripts/evidence-check.mjs` secret-class scanner was run over the repo evidence after writing
   (see `redaction-report.json`).

## Observed per endpoint

| Route | Status | Content type | Key structure (types only) |
|---|---|---|---|
| GET `/billing?format=credits` | 200 | application/json | `config.currentPeriod.{type,start,end}` (strings, weekly ~7d, start<end); `config.onDemandCap.val`, `config.onDemandUsed.val`, `config.prepaidBalance.val` (finite non-negative numbers); `config.isUnifiedBillingUser` (boolean); `config.topUpMethod` (string); `config.billingPeriodStart/End` (monthly) |
| GET `/billing` | 200 | application/json | `config.monthlyLimit.val`, `config.used.val`, `config.onDemandCap.val` (finite non-negative numbers); `config.billingPeriodStart/End` (monthly ~28–31d, start<end); `config.history[]` (length 3) with `billingCycle.{year,month}`, `includedUsed/onDemandUsed/totalUsed.val` |
| GET `/user?include=subscription` | 200 | application/json | identity fields (`userId`, `email`, names — raw only, never copied); `subscriptionTier` (string present); `hasGrokCodeAccess`, `codingDataRetentionOptOut` (booleans); team/org fields null |
| POST `/responses` (minimal) | 200 | application/json | five token classes under `usage` + `num_sources_used`, `num_server_side_tools_used`, `context_details.{input,output}_tokens`, **`usage.cost_in_usd_ticks` (number, present)**; headers `x-ratelimit-limit-requests/tokens`, `x-ratelimit-remaining-requests/tokens` (integers), `x-zero-data-retention` (boolean); no reset header |

## Conclusions (exact per-field outcomes in `field-matrix.json`)

- **supported**: weekly period (`currentPeriod` start/end/type, weekly ~7d); monthly period; plan
  (`subscriptionTier` presence, not capacity); capability booleans; request/token rate-limit
  limit+remaining headers (integer, /responses-scoped); `x-zero-data-retention`; five usage token classes.
- **conditional**: on-demand cap/used, prepaid balance, monthly limit/used, billing history (presence
  authoritative; unit semantics unverified); resetAt (derived from `currentPeriod.end` only under the
  accepted weekly period semantic); `usage.cost_in_usd_ticks` (present on CLI OAuth — single
  non-streaming sample; stability + tick semantics need a follow-up budget); usage extras.
- **unsupported**: `creditUsagePercent` (absent — grok2api/sub2api hypothesis contradicted for this
  account class); weekly credit total/remaining; rate-limit reset header; USD cost fields on billing GETs.
- **inconclusive**: 429 exhaustion discriminator (never observed; deliberately not triggered).

## Research-report hypothesis comparison

- Confirmed: `/billing` monthly limit/used/period; `/user?include=subscription` plan; limit/remaining
  rate-limit header names (M07-E01 names re-observed).
- Contradicted: `creditUsagePercent` on `/billing?format=credits` is absent for this account class; the
  endpoint instead returns `currentPeriod` + on-demand/prepaid/billing-period fields.
- Upgraded: `usage.cost_in_usd_ticks` is present on the CLI OAuth channel (research report marked it
  unobserved / discovery-required) — presence is now real-observation, stability still conditional.

## Cleanup

- No temporary processes left running (probe is a single short-lived process; store lease released).
- The minimal `/responses` call used `store: false`; no upstream conversation is expected to persist.
- Raw captures remain in the task-defined ignored private evidence storage pending successful M07-V02
  verification; delete only after that source-decision verification passes and records cleanup. The
  pre-migration DB backup remains under
  `.local/migration-backups/` (local data safety, unrelated to upstream state).
- No upstream mutation was requested or observed; no rollback needed.
