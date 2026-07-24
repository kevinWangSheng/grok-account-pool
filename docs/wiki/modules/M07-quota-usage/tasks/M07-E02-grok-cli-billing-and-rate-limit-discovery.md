# M07-E02 — Grok CLI billing and rate-limit discovery

Status: in-progress
Module: M07
Requirements: M07-R01, M07-R02, M07-R03, M07-R05, M07-R06, M07-R08
Depends on: M07-E01 accepted; Grok CLI OAuth account in active state; current credential refresh path; explicit user authorization
Verified by: M07-V02
Test plan: [DSH-SRC](../../../DASHBOARD_TEST_PLAN.md#real-source-discoverysmoke)

Readiness gate: passed 2026-07-20. Explicit user authorization recorded verbatim (2026-07-20):

> 授权 M07-E02 对池内一个 active 状态的订阅账户执行只读探测：3 个 billing/user GET，必要时 1 个最小 /responses 请求

The authorization names the account class (one active subscription account selected through the repository
credential abstraction) and permits exactly the calls bounded below: three read-only GETs
(`/billing?format=credits`, `/billing`, `/user?include=subscription`) plus one minimal `/responses` request
only when normal traffic has not supplied the needed observation. It does not authorize broader account
mutation or repeated sampling. M07-E01 is accepted and the credential refresh path is current
(`credentialRefresher` wiring in `src/runtime/application.mjs`, verified 2026-07-19/20).

## Question

For the current `cli-chat-proxy.grok.com/v1` OAuth provider, which billing, period, reset, plan, usage,
cost, and rate-limit fields are actually available, stable enough to collect, and safe to expose?

## Fixed safety boundary

- Read-only upstream request budget: one GET each to `/billing?format=credits`, `/billing`, and
  `/user?include=subscription`; one retry per GET is allowed only after the existing credential refresh path
  reports an expired access token.
- One minimal `/responses` request may be made only when normal traffic has not supplied the header/usage
  observation needed by the task. It must request the smallest supported output and contain no personal data.
- Do not trigger exhaustion, deliberately consume quota, change plan/billing, revoke credentials, add payment
  methods, or call Grok Web/API-key endpoints.
- Select one active account through the repository credential abstraction. Do not copy a bearer token into
  a command line, shell history, task file, log, screenshot, or evidence bundle.
- The user authorization names the account class and permits the calls; it does not authorize broader
  account mutation or repeated sampling.

## Execution deliverable

Create a repeatable, default-dry-run probe at `scripts/m07-e02-grok-billing-discovery.mjs`. Live mode must
require both an explicit CLI flag and an environment acknowledgement, print the request plan before sending,
enforce the request budget, and write raw material only below ignored `.local/evidence/M07-E02/`.

The sanitized result must contain only:

- upstream route key, status, response content type and observation time;
- nested field paths and JSON types;
- presence flags for plan, usage/limit/remaining, product usage, period start/end/reset and cost;
- normalized period type, parseability/ordering of timestamps, and numeric range validity;
- allowlisted rate-limit header names, scope/unit and value-shape classification;
- source, quality, freshness and candidate ledger metric mapping;
- body hash for repeat correlation, never the body itself.

## Execution procedure

1. Record repo commit, Grok CLI version, provider base URL host, account class and pseudonymous account ID.
2. Run dry-run mode and verify that no upstream request occurs and no credential is printed.
3. Resolve/refresh the credential through existing account services and issue the three allowed GETs with
   the CLI identity headers already accepted by the current client version.
4. If needed, issue the single minimal response request and record only allowlisted header/usage structure.
5. Run the sanitizer and secret-class scanner before copying any artifact into the repository.
6. Compare observed structure with the locked-source hypotheses in the research report. Do not expand the
   accepted contract merely because another project parses an unobserved field.
7. Write `evidence/M07-E02/index.md`, `field-matrix.json`, `request-budget.json`, and
   `redaction-report.json`; delete raw captures after evidence verification unless a retained local hash is
   explicitly needed.

## Outcome rules

- `supported`: a field is present, semantically coherent and tied to this provider/account class.
- `conditional`: availability depends on plan, endpoint, status, client version, or response shape; the
  exact condition is recorded.
- `unsupported`: the endpoint/field is absent or rejects the account under the tested accepted condition.
- `inconclusive`: authorization, transient upstream failure, single ambiguous value, missing timing, or
  incomplete account-class coverage prevents a contract decision.

The task may accept some fields while leaving others conditional/unsupported/inconclusive.

## Verification cases

- Dry run sends zero requests; live mode without both gates refuses to run.
- 200 JSON, 204/empty, 401/expired-refresh, 403, 404, 429, 5xx, timeout and malformed JSON are classified.
- Weekly and monthly responses are evaluated independently; partial success remains partial.
- Numeric values reject negative, non-finite and out-of-range percentages without becoming zero.
- Period timestamps require valid ordering; a period end may become resetAt only with an accepted period
  semantic.
- Plan is not converted into fixed capacity without an observed total/limit or separately accepted mapping.
- Ambiguous 429 remains `rate-limit-or-exhaustion` unless an accepted discriminator or authoritative
  remaining-zero signal exists.
- No authorization header, token/cookie, email, response content, filesystem secret path, or stable upstream
  account ID survives the evidence scan.

## Required evidence

`index.md`, field/source/quality matrix, sanitized status matrix, request-budget proof, dry-run proof,
credential-path description, redaction scan, environment metadata, raw-capture cleanup statement and exact
supported/conditional/unsupported/inconclusive conclusions.

## Cleanup and rollback

Remove `.local/evidence/M07-E02/`, temporary processes and minimal test conversation if one was created.
No upstream state should require rollback. If any unexpected mutation is observed, stop immediately and
record the incident without issuing compensating calls.

## Result update

Execution record (2026-07-21, provenance unresolved — do not treat as verified or accepted):
evidence bundle at `../evidence/M07-E02/` (`index.md`, `field-matrix.json`, `request-budget.json`,
`redaction-report.json`, `provenance-anomaly.json`). The original-attempt lineage records three GETs and
one conditional minimal `/responses`, one credential refresh and zero retries. A separate raw-wrapper
lineage records another four-route set with a conflicting `responses-minimal` body and zero refreshes.
Existing retained evidence cannot prove whether the second lineage is a duplicate representation or a
separate live execution, so the actual upstream total and authorization compliance are inconclusive. The
producer-observed field outcomes, still pending an acceptable evidence lineage, are:
`creditUsagePercent`/weekly credit total unsupported (absent); weekly + monthly periods, plan
(`subscriptionTier`), rate-limit limit/remaining headers supported; `usage.cost_in_usd_ticks`
observed present on the CLI OAuth channel (conditional on stability); 429 discriminator remains
inconclusive. The research-report hypothesis on `creditUsagePercent` is contradicted for this
account class and the `cost_in_usd_ticks` hypothesis is upgraded from unobserved to observed.

M07-V02 verification attempt 2026-07-21: rejected because the tracked sanitized field matrix does not
correlate to the retained `responses-minimal` capture. Independently recomputed hash, byte count, and seven
response-output field paths differ from the tracked artifact. The retained capture and the offline local
reanalysis agree; all three GET route correlations, request budget, offline classifications, redaction, and
M07 tests pass. Regenerate the tracked sanitized artifact from the retained capture without a new upstream
request, then submit it to an independent M07-V02 re-verification.

First offline repair execution 2026-07-21: `--reanalyze-local` regenerated a sanitized draft from the
raw-wrapper lineage with zero network and credential access. That made its four routes correlate to the
tracked matrix, but did not detect the separately retained original-attempt lineage and therefore did not
repair provenance. This historical repair is superseded by the fail-closed behavior below.

Fresh M07-V02 re-verification 2026-07-21: rejected again. The repaired 03:55Z `raw/*.json` wrappers,
local reanalyzed draft and tracked matrix now correlate for all four routes, but the separately retained
03:53Z `*.attempt1.json` captures correlate to `sanitized-bundle.json` and carry a different
`responses-minimal` body hash/byte count. The tracked matrix retains 03:53Z observation timestamps while
using the repaired 03:55Z body metadata. The original bundle/tracked budget records one credential refresh
while the reanalysis-local budget records zero. Reconcile these retained-source and counter semantics
offline; do not issue a new upstream request and do not self-accept.

Fail-closed provenance repair 2026-07-21: default `--reanalyze-local` now detects the conflicting retained
lineages and exits without overwriting artifacts. Explicit `--lineage original-attempt` independently
rebuilds sanitized artifacts from the original attempt captures and correlates all four routes to the
original sanitized bundle without copying body, identity or credential-path values. The tracked field
matrix is consistently attributed to that original lineage, while `provenance-anomaly.json` preserves the
conflict and states that unique source, actual upstream total and authorization compliance remain
unproved. M07-E02 and M07-V02 remain `in-progress`; M07-T03 remains `draft`. Resolution now requires a
human decision or a clean explicitly authorized evidence strategy.

Original result-update instructions (for the orchestrator, after M07-V02):

Write accepted decisions into M07 PLAN. Set the exact allowed fields and conditions for M07-T03; update the
Dashboard research report if a source hypothesis was contradicted. Do not mark M07-T03 ready while a field
it treats as required remains inconclusive.

## Completion condition

Every proposed CLI billing/rate-limit/usage/cost field has a redacted real-observation outcome and the
downstream collector contract contains no unverified source claim.
