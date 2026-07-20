# M13-T06 — Full-product parity verification harness

Status: ready
Module: M13
Requirements: M13-R01, M13-R02, M13-R03, M13-R04, M13-R05, M13-R06, M13-R07, M13-R08, M13-R09
Depends on: M13-T01 accepted; M13-T03/T04 executed with their accepted/automated harnesses available; current fixture, journey, product-browser and scale-browser harnesses
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Extend the accepted verification harness to cover the complete product shell, Accounts, Reports, Activity,
Pool and System, plus cross-page causality, compatibility, accessibility, privacy, visual and operational
journeys. Dashboard-specific truth remains owned by M13-T05/M13-V06.

## Scope

- Add independently authored full-product fixtures/oracles and page-object helpers to existing frameworks.
- Add contract, component, assembled E2E, browser-operation, accessibility/security and visual reporting.
- Add M12 lifecycle/upgrade/rollback adapters that remain skipped with an explicit unmet-capability result until
  the immutable M12 candidate and owning tasks exist; a skip cannot satisfy M13-V07.
- Do not implement product behavior or overwrite reviewed visual baselines.

## Required fixtures and controls

- Empty, one-account, two-account lifecycle, large-account and failure-state datasets.
- Historical report, causal request/session/migration/audit, policy/fairness/cooldown and settings-conflict data.
- Client compatibility, backup/restore/diagnostics, secret canaries, frozen clocks and isolated storage/processes.
- Chromium/WebKit, light/dark, desktop/narrow, keyboard/screen-reader, CSP/console/network and visual diff controls.

## Independence rules

- Expected correlations, report aggregates and policy distributions do not import production reducers.
- Browser tests use public generated M10 clients; assembled journeys use the production entry path and isolated
  deterministic dependencies, not fixture pages alone.
- Fixture tests prove UI state handling only; source-to-DOM and persistence claims require assembled evidence.
- Screenshot updates are candidate artifacts with old/new hashes and human status, never automatic acceptance.

## Expected behavior

- Every `PRD-*` ID resolves to one deterministic fixture/procedure, independent oracle, artifact and cleanup row.
- Fixture, assembled-runtime and real/operational evidence remain visibly distinct.
- Unsupported capability, skip, flaky result or failed cleanup cannot become a passing result.
- Dashboard evidence is referenced from M13-T05/V06 and never silently recomputed under different semantics.

## Verification cases

The harness must detect intentional defects in route preservation, filter/time persistence, request causality,
report totals, policy revision/conflict handling, secret round-trip, backup recovery, capability truth, keyboard
focus, overflow, CSP/console cleanliness and visual geometry/theme states.

## How to verify

```text
npm run check
npm run test:m13
npm run phase3:harness
npm run web:typecheck
npm run web:build
npm run verify:full-product:contract
npm run verify:full-product:component
npm run verify:full-product:e2e
npm run verify:full-product:browser
npm run verify:full-product:quality
npm run verify:full-product:manifest
npm run evidence:check
```

The implementation task creates the `verify:full-product:*` command family defined by the test plan and adds
`verify:full-product:ops` when the M12 execution boundary is available. The final command manifest maps every
`PRD-*` case to command, fixture, artifact and result; no undocumented manual-only pass is allowed except the
named visual/release gates.

## Required evidence

Fixture/oracle catalog, test-ID manifest, intentional-defect results, assembled/fixture labels, browser and visual
matrices, redaction/canary report, operational capability report, cleanup report, commands and
`evidence/M13-T06/index.md`.

## Cleanup and rollback

Stop all child processes, restore versioned policy/settings, remove isolated account/config/database/key/profile/
backup/download/screenshot state and verify no canary or personal data remains in repository evidence.

## Result update

Link the accepted harness from every supplemental full-product task and M13-V07. Record gaps as failures or
blocked cases rather than shrinking the product acceptance scope.

## Completion condition

Every automated `PRD-*` case is discoverable and reproducible, every declared intentional defect is caught,
all fixtures clean up, and the harness can evaluate one immutable complete-product candidate for M13-V07.
