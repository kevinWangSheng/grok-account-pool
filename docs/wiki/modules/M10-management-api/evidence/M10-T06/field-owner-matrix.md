# M10-T06 field-owner matrix

Every operator field maps exactly one owning module's facts; M10-T06 only projects. No
lifecycle, scheduling, or accounting formula is recomputed in the management layer.

## List row (`listOperatorAccounts` → `OperatorAccountRow`)

| Field | Owner | Source |
|---|---|---|
| `id` (pseudonym) | M03 | `AccountService.pseudonym` (HMAC handle) |
| `label` | M03 | `accounts.label` |
| `administrativeState` | M03 | `accounts.administrative_state` |
| `authorizationState` | M03 | `accounts.authorization_state` via `OAuthLifecycleService.authorizationStatus` |
| `schedulerState` | M04 | `scheduler_health.state` via `SchedulerQueryService.describeAccount` |
| `healthState` | M03/M04 | stored `health_state` with live scheduler cooldown surfaced by the existing M10-T02 rule |
| `capacityClass` | M07 | `AccountingQueryService.accountSnapshot.capacity` (latest capacity-classified quota observation) |
| `load.active` / `load.limit` | M04 | `schedulerActiveCount` + per-account limit in the scheduler candidate evaluation |
| `priority`, `weight` | M03 | `accounts.priority`, `accounts.weight` |
| `plan.class/source/quality/freshness/observedAt` | M03 | `account_authorization_metadata` (`plan_class`, `plan_source`, `quality`, `freshness_state`, `observed_at`) |
| `attentionReason` | derived from owner states only | authorization lifecycle failure (`authorization-*`), enabled-but-excluded (first scheduler exclusion reason from M04), degraded health (`health-*`); no new policy |
| `revision` | M03 | `accounts.version` as `revision-N` (matches If-Match mutation precondition) |
| `updatedAt` | M03 | `accounts.updated_at` |
| row/page `observedAt`, page `snapshotId`, `nextCursor`, `total` | M10 | one projection observation time plus existing signed snapshot/cursor primitives from M10-T02 |

## Detail (`getOperatorAccount` → `OperatorAccountDetail`)

| Block | Owner | Source |
|---|---|---|
| row fields | as above | as above |
| `profile` (planClass/planSource/profileSource/capabilities/capabilitiesSource/quality/freshness/observedAt/freshUntil) | M03 | `account_authorization_metadata`; `null` when never observed (distinct from stale/partial) |
| `capabilities` (values/source/quality/freshness/observedAt) | M03 | explicit projection of authorization metadata; missing stays `[]` + `unobserved/unknown` |
| `authorization` (state/credentialPresent/authorizedAt/refreshedAt/freshUntil/accessTokenExpiresAt/tokenType/expiryQuality/lastErrorClass) | M03/M09 | OAuth metadata plus `OAuthLifecycleService.credentialExpiry`; vault access remains inside M03 and returns expiry metadata only, never token material |
| `capacity` | M07 | accounting capacity projection (class/quality/freshness/observedAt/source/resetAt) |
| `quota[]` | M07 | latest-per-metric quota windows incl. unit/source/quality/freshness/freshUntil/resetAt |
| `tokens` | M07 | active-leaf usage totals per category + observationCount + qualities/freshness sets |
| `requests` (requests/attempts/failedAttempts) | M02/M08 | `RequestManagementQuery.accountSummary` owner projection over attempts |
| `scheduling` (+`whyNotServing`) | M04 | full `describeAccount` candidate evaluation (eligible/reasons/weights/capacity treatment/scheduler health) |
| `bindings.preview[]/previewLimit/total/truncated/counts` | M05 | `SessionManagementQuery.accountBindings`; preview is hard-bounded to 20 unreleased rows, total/truncated are exact, counts retain all states including released |
| `recentFailures.consecutive` | M04 | `SchedulerQueryService.describeAccount.schedulerHealth.consecutiveFailures` |
| `recentFailures.items[]` (≤5) | M02/M08 | bounded `RequestManagementQuery.accountSummary.recentFailures` owner projection |
| `related.requests/sessions/usage/audit` counts/links | M02/M05/M07/M08 | exact owner-query counts; every descriptor carries the current opaque `account` filter supported by its public paginated collection |

## OAuth workflow (`getOperatorAuthorization` → `OperatorAuthorization`)

| Field | Owner | Source |
|---|---|---|
| `workflowId`, `status`, `revision`, `createdAt`, `expiresAt`, `completedAt` | M03 | `oauth_transactions` via existing `authorizationStatus` (incl. cancelled derivation and write-through expiry) |
| `method` | M03 | fixed `authorization-code-pkce` (the only accepted flow) |
| `countdownSeconds` | M10 | derived from owner `expiresAt` only while pending; `null` otherwise |
| `capabilities.launchUrl` | M03/M10 | one-time launch endpoint only while pending with a live launch record |
| `capabilities.manualCodeEntry` / `callback` | M03 | `completeWithCode` / `handleCallback` support |
| `actions[]` | M10 mapping | cancel (pending); retry (failed/expired/denied/cancelled); refresh/reauthorize (consumed with final account) |
| `finalAccount` | M03/M08/M09 | `ManagementObservabilityService.oauthFinalAccount` resolves durable callback-audit linkage (`oauth.authorization-callback` payload `workflowId` → account handle) |
| `errorClass` | M10 mapping | failed → `exchange-or-commit-failed`, denied → `provider-denied`, expired → `authorization-expired` |

Never exposed anywhere: tokens, authorization codes, PKCE verifiers/challenges, OAuth state,
upstream identity hashes, raw account UUIDs (only `acct-`/`oauth-` HMAC handles).
