# M13-T05 — Dashboard verification harness

Status: ready
Module: M13
Requirements: M13-R01, M13-R02, M13-R03, M13-R04, M13-R05, M13-R06, M13-R07, M13-R08
Depends on: M13-T01 accepted; M13-T04 executed with its automated harness available; Dashboard execution packet; current V3 fixture/product/e2e Playwright configurations
Verified by: M13-V06
Test plan: [Dashboard test plan](../../../DASHBOARD_TEST_PLAN.md)

## What to build

Extend the existing evidence harness with independently authored Dashboard source datasets, time controls,
contract negatives, assembled runtime scenarios, browser-operation checks, accessibility/security controls
and visual comparison/reporting needed by M13-V06.

## Required fixtures and controls

- Deterministic 1d/7d/30d source histories with exact request/attempt/session/token/quota expected results.
- 0/1/2/10/100 account datasets and a 100k-request performance dataset.
- Known zero, missing, stale, partial, conflicting and schema-drift metric cells.
- Weekly/monthly/custom quota periods, unsupported billing, reset rollover and projection eligibility states.
- Frozen UTC clock and explicit bucket boundary advance.
- API failure, delayed response, disconnect/reconnect, concurrent ingestion and dependency degradation.
- Browser console/network/CSP collectors, axe, keyboard/focus, overflow/zoom and reduced-motion checks.
- Visual capture/diff metadata that separates pixel result, semantic accessibility and human-review status.

## Independence rules

- Expected aggregate values are generated independently of M07/M08 production formula functions.
- Contract negatives mutate serialized responses after generation; they do not import validators under test.
- Browser tests use public M10 responses. Assembled tests use `scripts/production-server.mjs` with deterministic
  IdP/upstream and isolated storage, not the phase3 fixture server alone.
- Fixture success may verify UI state handling but cannot satisfy source-to-DOM reconciliation or assembled
  acceptance by itself.
- Updating a screenshot cannot turn a visual failure into a pass. The report retains old/candidate hashes,
  changed pixels/ratio, viewport/theme/browser and human status.

## Scope and implementation locations

- Extend current M13 harness/tests and Playwright configs rather than create a second unrelated framework.
- Add Dashboard-specific assembled journey(s) under `test/journeys/` and focused fixture tests under
  `test/browser/`.
- Store generated test output below `.local`/`test-results`; copy only sanitized accepted evidence summaries.
- Do not implement product behavior or rewrite existing accepted baselines in this task.

## Harness self-verification

The harness must prove it catches intentional defects:

- request count off by one and attempt/request conflation;
- zero changed to unknown; missing changed to zero;
- bucket misalignment and stale previous-window data;
- quota domains incorrectly combined; ineligible projection shown;
- schema extra/missing/wrong-nullability;
- UI timeframe changes label but not data;
- keyboard trap, serious axe violation, horizontal overflow, CSP violation and console error;
- one-pixel-under-threshold pass and deliberate over-threshold visual failure;
- credential/email canary in JSON, log, DOM and screenshot evidence.

## How to verify

```text
npm run check
npm run test:m13
npm run phase3:harness
npm run web:typecheck
npm run web:build
npm run web:test -- test/browser/v3-dashboard.spec.ts
npm run web:test:e2e
npm run evidence:check
```

## Required evidence

Fixture catalog, expected-value generator description, positive/negative harness results, determinism hashes,
assembled-vs-fixture labels, browser/control matrix, visual result schema, canary/redaction report, cleanup
report, commands and `evidence/M13-T05/index.md`.

## Cleanup and rollback

Kill all child services, free ports, remove temporary SQLite/key/profile/download/screenshot directories and
verify no canary remains in repository evidence. Do not modify product state or accepted visual baselines.

## Result update

Link the accepted harness from M07-E02/T03, M08-T03, M10-T05, M11-T05 and M13-V06. Update M13 coverage
without claiming product acceptance.

## Completion condition

The harness reproducibly detects every listed intentional defect, cleans up completely, and can execute the
M13-V06 matrix against the assembled candidate.
