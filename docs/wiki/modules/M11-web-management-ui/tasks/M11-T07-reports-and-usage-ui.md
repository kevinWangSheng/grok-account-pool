# M11-T07 — Reports and Usage UI

Status: draft
Module: M11
Requirements: M11-R01–R04, M11-R07, M11-R09, M11-R13, M11-R14
Depends on: M10-T07 executed; accepted full-product IA or current `/usage` fallback
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Replace the weak Usage-only surface with codex-lb-style historical Reports using Grok metrics: filters,
summary/comparison cards, request/token/error/latency trends, model/account/client distributions, accessible
daily detail and separate quota history/capacity section.

## Scope

- Include Reports navigation, filters, summary/comparison, charts, exact tables and quota/capacity context.
- Preserve `/usage` compatibility and use only the generated M10 client.
- Exclude unsupported cost and client-side reconstruction of server aggregates.

## Fixed UX

- 1d/7d/30d presets plus custom range and timezone disclosure.
- Multi-account, model, session and client/route filter where catalog values exist.
- Exact non-chart table alternative for every series/distribution.
- Cost card/chart omitted, not rendered as `$0`.
- Unattributed, retained-partial, stale and missing usage explicitly visible.
- Links to account, request and session investigation preserve filters/back state.

## Verification cases

Every preset/custom/filter/grouping, empty/zero/partial/stale/error, long dimension labels, 0/1/2/10/100
accounts, chart/table equality, URL/deep-link restoration, refresh race, Chromium/WebKit, keyboard/axe/zoom/
CSP/privacy, scale and visual matrix.

## Expected behavior

- Filters, range and selected details survive reload/back/forward and drive one snapshot-consistent report.
- Charts and tables expose identical exact values; missing/partial/stale states never render as zero.
- Unsupported cost remains absent and report links preserve investigation context.

## How to verify

```text
npm run check
npm run web:typecheck
npm run web:build
npm run web:test
npm run web:test:product
npm run web:test:e2e
npm run web:test:scale
npm run web:csp-check
npm run evidence:check
```

Reconcile generated-client responses, rendered cards, chart accessibility alternatives and detail tables to
one independent report manifest in Chromium and WebKit. Candidate images remain human-gated.

## Required evidence

Report workflow/state/browser matrices, API/chart/table reconciliation, accessibility/security/performance,
light/dark desktop/narrow candidates for ready/empty/partial, human review, commands and
`evidence/M11-T07/index.md`.

## Cleanup and rollback

Remove browser profiles/downloads/temp reports; keep accepted old route redirects and baselines until review.

## Result update

Update IA/routes/M11 coverage and report visual inventory.

## Completion condition

Historical operational and usage questions are answerable from one truthful report without unsupported cost
or hidden client aggregation; M13-V07 accepts browser and human evidence.
