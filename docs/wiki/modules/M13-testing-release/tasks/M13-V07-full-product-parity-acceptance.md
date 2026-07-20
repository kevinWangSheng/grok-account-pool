# M13-V07 — Full-product parity acceptance

Status: draft
Module: M13
Requirements: M13-R01, M13-R02, M13-R03, M13-R04, M13-R05, M13-R06, M13-R07, M13-R08, M13-R09
Depends on: M13-T06, M10-T06–T09, M11-T06–T09, M04-T03 and M08-T04/T05 executed with required evidence; M13-V06 accepted; applicable M12-V01/V02/V03 accepted; immutable candidate
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to verify

Independently decide whether the complete product—not only Dashboard—satisfies the accepted Grok product
semantics and codex-lb-derived information architecture across Accounts, Reports, Activity, Pool and System.

## Scope

- Review source-to-contract-to-DOM truth, cross-page workflows, persistence/restart, compatibility, security,
  accessibility, responsive/visual behavior and operational lifecycle for one immutable candidate.
- Verify explicit exclusions remain absent rather than partially or misleadingly implemented.
- Preserve separate human gates for final IA/visual acceptance and release/production acceptance.
- This task verifies and accepts the parity-extension tasks named in `Depends on`. It does not require those
  tasks to be verified before this verifier runs.
- Exclude final distributable-package release judgment, independent release-environment reproduction and soak;
  those belong to M13-T02/M13-V03 after this product-parity gate is accepted.

## Expected behavior

- One immutable candidate either satisfies every mandatory parity gate or is rejected with exact owning tasks.
- Successful verification advances the named executed parity tasks according to their Result update contracts.
- Product-parity acceptance remains distinct from M13-V03 final release acceptance.

## Acceptance procedure

1. Pin commit/build/schema/client/fixture/browser/runtime versions and verify a clean reproducible artifact.
2. Audit every `PRD-*` row against required evidence and independently rerun the risk-weighted acceptance set.
3. Reconcile API values with durable source records and visible UI for every product domain.
4. Run cross-page, restart, failure/recovery, privacy/security, accessibility and visual matrices.
5. Run M12 install/lifecycle/upgrade/rollback cases on the accepted isolated operational target.
6. Human reviewer accepts or rejects IA/route semantics and candidate visual diffs.
7. Record failures without narrowing requirements; update coverage and progress only after the decision.

## How to verify

Run `npm run verify:full-product:manifest`, independently rerun the risk-weighted commands recorded by
M13-T06, execute the applicable M12/real-account procedures under their explicit gates, and perform the
recorded IA/visual human review. The verifier must use the pinned candidate and may not regenerate expected
values with production reducers.

## Verification cases

- All cases and gates in `FULL_PRODUCT_TEST_PLAN.md`, including Dashboard M13-V06 evidence by reference.
- Old deep links and supported clients remain compatible or have an accepted migration path.
- Unsupported cost/API-key/automation/proxy features are not fabricated in schema or UI.
- Secret/personal-data canaries are absent from storage surfaces, API, logs, URLs, DOM, screenshots and evidence.
- No skipped, flaky, quarantined, fixture-only or human-unreviewed case counts as accepted evidence.

## Required evidence

Pinned candidate manifest, requirement/test/evidence matrix, rerun logs, source/API/DOM reconciliation, browser
traces, accessibility/security reports, candidate visual diffs with human decision, operational lifecycle report,
cleanup report and `evidence/M13-V07/index.md`.

## Cleanup and rollback

Execute the full test-plan cleanup ledger, restore the isolated pre-test candidate state, verify rollback/startup
health and remove all credentials, accounts, backups, profiles, downloads and temporary captures.

## Result update

On acceptance, mark the executed M04-T03, M08-T04/T05, M10-T06–T09, M11-T06–T09 and M13-T06 results
verified/accepted as governed by their module plans; update M04/M08/M10/M11/M12/M13 plans, MODULES,
PROGRESS and full-product packets with immutable evidence links. On rejection, identify exact failed cases,
owning tasks and required rerun scope.

## Completion condition

Every mandatory full-product gate passes on one immutable candidate, both human gates are explicitly accepted,
cleanup is proven and the wiki coverage/progress state points to the reviewed evidence without unresolved gaps.
