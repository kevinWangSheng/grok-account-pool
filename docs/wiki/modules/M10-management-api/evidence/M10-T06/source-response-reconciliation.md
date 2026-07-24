# M10-T06 source-response reconciliation

The operator projection composes owner service DTOs. M10 does not read SQLite or reproduce owner formulas
for the T06 detail path.

| Operator response | Owner response | Executed reconciliation |
|---|---|---|
| list account state, revision and label | `AccountService.list` | 0/1/2/10/100 pagination plus the 960-state Cartesian fixture preserve exact rows, revisions and duplicate labels |
| scheduler eligibility/load/reason/health | `SchedulerQueryService.describeAccount` | detail fields equal owner evaluation; authoritative zero quota yields `capacity-quota-exhausted`; cooldown carries its exact state and consecutive failures |
| plan/profile/capabilities | `OAuthLifecycleService.authorizationStatus` | missing, stale authoritative and partial derived metadata remain distinct; source/quality/freshness/observation time round-trip |
| credential expiry | `OAuthLifecycleService.credentialExpiry` | missing credential stays unknown; authorized credential exposes only expiry/type/quality, never token values |
| quota/token/capacity | `AccountingQueryService.accountSnapshot` | latest-per-key quota windows and active-leaf token totals are passed through; known zero and unknown value remain distinct |
| request/failure summary | `RequestManagementQuery.accountSummary` | seeded 1 request / 2 attempts / 1 failure and bounded latest failure equal the owner aggregate |
| bindings and session count | `SessionManagementQuery.accountBindings` | active + released fixture reconciles exact counts; a 25-unreleased fixture returns 20 preview rows, total 25 and `truncated:true` |
| audit count and final OAuth account | `ManagementObservabilityService.accountAuditSummary/oauthFinalAccount` | account mutation count equals the owner audit query; consumed workflow resolves the final opaque account from durable callback audit linkage |

The assembled HTTP tests invoke the production M10 transport with isolated real owner services and stores.
Successful responses are validated against the canonical OpenAPI schemas by the transport; malformed and
unknown resources fail with typed problems. A two-account fixture follows every cursor page from each
related descriptor at page size 2. Request/session IDs, usage account handles and audit target pseudonyms
contain only the selected account, and final page counts equal the detail summaries. The 25-session account
also proves that the public paginated collection remains complete while the embedded preview stays bounded.

Conclusion: the projection is source-owned and bounded. Independent cross-product acceptance remains with
M13-V07.
