# M11-T06 — Accounts and OAuth product completion

Status: executed
Module: M11
Requirements: M11-R01–R06, M11-R09, M11-R13, M11-R14
Depends on: M10-T06 executed; Dashboard quota contract as available; accepted full-product IA or current-route fallback
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Complete the Accounts list/detail and OAuth journeys at codex-lb's information density using Grok semantics
and only the generated M10 client.

## Scope

- Include complete account list/detail, supported controls, OAuth/reauthorization and related-resource links.
- Preserve current direct routes while adopting the accepted full-product IA.
- Exclude direct backend/storage access and codex-only auth export/import/reset-credit/proxy behavior.

## Fixed page behavior

- Search, status/attention filters and sort; selected account remains URL-addressable.
- List row exposes recognizable label/pseudonym, resolved state, capacity, load, plan quality and next action.
- Detail groups Identity, Authorization, Capacity/usage, Scheduling/bindings, Recent failures and Related
  resources. Unknown fields include a reason.
- Controls cover label, priority, weight, enable/disable/drain/remove, refresh and reauthorize with committed
  state, conflicts, audit identity and consequences for bindings.
- OAuth covers launch/manual supported flow, pending countdown, expiry, denial, retry, cancel, duplicate
  identity and reauthorization without exposing secret material.
- No codex-only auth export/import/reset-credit/proxy controls.

## Verification cases

Empty → add; add two accounts; duplicate identity; authorization expiry/start-over; refresh and invalid grant;
state/control sequence; remove/re-add; conflict; account → request/session/usage/audit deep links; narrow
list/detail; keyboard/dialog/focus; privacy blur; disconnected/recovery.

## Expected behavior

- URL-addressable list/detail and OAuth state survives refresh/back/forward without exposing protected data.
- Mutations retain pending/committed/rejected/conflict consequences and reconcile to server state.
- Every unavailable value and failed lifecycle step explains the reason and recovery action.

## How to verify

```text
npm run check
npm run web:typecheck
npm run web:build
npm run web:test
npm run web:test:product
npm run web:test:e2e
npm run web:csp-check
npm run evidence:check
```

Run component/fixture state coverage first, then the production-server OAuth/account journeys in Chromium and
WebKit with isolated IdP, account store and browser profiles. Fixture-only success cannot prove acceptance.

## Required evidence

Field/state/workflow coverage, production-server journeys, API/DOM reconciliation, Chromium/WebKit,
accessibility/privacy/CSP, visual candidates for list/detail/OAuth/error in light/dark desktop/narrow,
commands and `evidence/M11-T06/index.md`.

## Cleanup and rollback

Remove isolated accounts/OAuth state/browser profiles. Real OAuth is separately authorized. Candidate
visuals do not overwrite accepted baselines before human review.

## Result update

Update M11 design/coverage and complete-product visual inventory.

## Completion condition

An operator can complete every account/OAuth lifecycle and explain why an account is or is not serving
without raw APIs/logs; M13-V07 records automated and human acceptance.

## Execution record 2026-07-24

Accounts list/detail and OAuth journeys are complete on the M10-T06 operator contract through
the generated client only (regenerated, 49 operations; no codex-only controls, no direct
backend access). Fixture tier 31/31 (adds privacy-blur computed-filter and dialog
focus-trap/Escape/focus-return assertions; Tab-wrap asserted on Chromium — WebKit's macOS
keyboard-access default keeps Tab off buttons). Production-server journeys 22/22 in
Chromium + WebKit after two corrections: (1) a quota-wiring `Proxy` around the OAuth service
broke the private-field brand check and 500'd every callback — rebound methods to the real
instance in `src/runtime/application.mjs`; (2) J6's detail selector updated to the renamed
"Scheduling & bindings" heading. Full fixture suite 98 passed, product 20/20, tsc/build/CSP
green. 20 visual candidates (list/detail/error/OAuth × light/dark × desktop/narrow)
regenerated against the current UI. Evidence: [evidence/M11-T06/index.md](../evidence/M11-T06/index.md).
Task-level `executed` only; M13-V07 automated+human acceptance and the M11-V01 visual/
screen-reader gate remain open. Known thin spots for M13-V07: duplicate-identity/conflict/
deep-links are fixture-proven only; no dedicated disconnected→recovery accounts case.
