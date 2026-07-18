# M11-E01 — UI delivery architecture and browser contract

Status: accepted
Module: M11
Requirements: M11-R01, M11-R02, M11-R03, M11-R13, M11-R14
Depends on: reviewed Phase 3 packet; current runtime/package/deployment inventory; reviewed M10 API/event contract baseline
Verified by: M11-V02

## Question

Which production UI architecture, build/delivery model, browser fixture policy, API client generation,
application-state/live-update model, design/accessibility foundation, and test integration best deliver the
complete M11 scope inside the accepted local-service and future M12 operations boundary?

## Scope

Evaluate the current repository/runtime, production asset serving, framework/build choices, route/code
splitting, typed M10 client, state/cache/mutation reconciliation, live cursor handling, CSP/security headers,
browser support, accessibility tooling, visual testing, and packaging/update impact. Do not implement product
pages or reduce the accepted UI scope.

## Evaluation procedure

1. Inventory current Node/runtime/package constraints and executable M01 management/static-asset interfaces.
2. Compare viable architectures using complete M11 routing/state/live/accessibility/testing/packaging needs.
3. Build one disposable vertical fixture that loads the shell, validates an M10 schema response, handles
   loading/empty/error/live-gap states, and passes basic keyboard/accessibility and production-build checks.
4. Measure production asset size, route loading, CSP compatibility, startup integration, and test/runtime
   complexity.
5. Record the accepted decision, rejected alternatives, migration/rollback path, browser fixture policy, and
   downstream task changes.

## Decision criteria

- Complete M11 capability and long-term maintainability inside this repository.
- Typed/versioned M10 boundary with no direct backend/storage imports.
- Accessible component/state primitives and deterministic browser/visual testing.
- Bounded production assets, route loading, client caches, live backlog, and cleanup.
- CSP/privacy compatibility, dependency/security/update cost, M12 packaging fit, and reversible adoption.
- No decision is preferred merely because it produces the smallest initial page.

## Outcome rules

- `accepted`: one architecture meets every criterion and the fixture evidence is reproducible.
- `conditional`: exact named runtime/browser/packaging conditions remain and are represented downstream.
- `unsupported`: a candidate cannot satisfy the accepted product boundary.
- `inconclusive`: the fixture cannot distinguish material alternatives; a narrower follow-up is required.

## Required evidence

Inventory, decision matrix, disposable fixture/build output, asset/route measurements, API/live-state proof,
accessibility/keyboard result, CSP/privacy scan, dependency/packaging assessment, rollback path, browser
fixture policy, and `evidence/M11-E01/index.md`.

## Cleanup and rollback

Keep the fixture isolated from production entry points until acceptance. Remove rejected dependencies,
generated assets, browser profiles, servers, ports, screenshots, and temporary state.

## Result update

Update M11 accepted decisions, M11-T01–T04 implementation details, M13-T04 fixtures, browser compatibility
matrix, Phase 3 readiness, package/build ownership, and M12 packaging dependency.

## Completion condition

M11-V02 accepts one complete, versioned, reversible delivery architecture and browser/test contract without
narrowing M11 requirements or leaving material implementation choices implicit.
