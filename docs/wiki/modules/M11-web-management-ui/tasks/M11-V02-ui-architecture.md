# M11-V02 — UI architecture verification

Status: accepted
Module: M11
Requirements: M11-R01, M11-R02, M11-R03, M11-R13, M11-R14
Depends on: M11-E01 executed; reviewed M10 schema/event contract and M01/M12 delivery boundaries

## What to verify

Independently challenge the chosen UI delivery architecture, typed M10 boundary, browser policy,
accessibility/state/live-update foundation, production build, CSP/privacy behavior, thresholds, and
packaging/rollback claims before production UI implementation begins.

## Verification procedure

Rebuild the disposable fixture from clean state, mutate schema/version/live cursors, test keyboard and
automated accessibility, inspect production assets/import boundaries, reproduce size/timing results, scan
browser channels for canaries, and challenge the rejected alternatives and rollback path.

## Verification cases

Clean build/start; deep link/refresh; schema mismatch; loading/empty/error/live gap; keyboard/focus/reduced
motion; narrow viewport/high zoom; CSP violation; direct backend import attempt; secret/content canary;
route/code split; cleanup; unsupported browser/version; dependency/build rollback.

## Required evidence

Independent rebuild and decision review, import/schema boundary report, browser/accessibility/CSP/privacy
results, threshold reproduction, rejected-alternative challenge, rollback/cleanup evidence, and
`evidence/M11-V02/index.md`.

## Cleanup and rollback

Remove verifier profiles, servers, ports, screenshots, generated assets, downloads, and temporary state.

## Result update

Accept the architecture or return M11-E01 to a named blocked/in-progress state. Update M11-T01–T04 and
Phase 3 readiness only for accepted decisions.

## Completion condition

The architecture and browser/test contract are accepted with no direct backend boundary violation,
unresolved security/accessibility defect, unbounded state model, or unowned packaging decision.
