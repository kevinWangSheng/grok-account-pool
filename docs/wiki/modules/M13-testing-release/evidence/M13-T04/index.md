# M13-T04 evidence — Phase 3 management verification harness

Date: 2026-07-17
Status: `executed`; independent assembled verification remains owned by M13-V05.
Evidence kind: deterministic simulated contract/browser harness.

## Commands

```text
npm run phase3:harness
npm run web:typecheck
npm run web:build
npm run web:test
npm run evidence:check
```

## Implemented harness capabilities

- OpenAPI 3.1.1 operation, owner, consumer, typed-error, namespace, and mutation-control drift checks;
- executable 45-row requirement-to-operation/event-to-backend-owner-to-M11-consumer/page/workflow/state-to-
  verifier/evidence audit with missing-link negative controls;
- deterministic 0/1/2/10/100/1,000-account and 10,000-request/1,000-session/10,000-event datasets;
- signed opaque cursor tamper checks and stable snapshot pagination across insert/retention changes;
- origin, request-token, body-size, precondition, and idempotency negative controls;
- signed restore preflight expiry, tamper, replay, and scoped-effect controls;
- event duplicate, gap, bounded backlog, overflow, and snapshot reconciliation controls;
- safe download filename/content and 12-channel canary scanning, visual baseline/result-model controls,
  cleanup inventory assertions, and asset/API/live threshold controls;
- assembled surface/state/security-channel/browser/account-count coverage rejection;
- same-origin CSP fixture server with normal/empty/stale/error/incompatible/network/live states;
- Chromium/WebKit, axe, keyboard/focus, responsive/zoom, and sanitized screenshot execution;
- Playwright-managed temporary server/profile/result cleanup and post-run port-leak check.

## Results

- Node harness self-tests: 16/16 passed, including intentional negative products.
- Browser architecture/harness tests: 12/12 passed across Chromium and WebKit.
- Production asset threshold: 64,906 / 512,000 gzip bytes.
- No direct browser/backend import and no listener remained on port 4173.
- `x-fixture-kind: simulated` prevents fixture evidence from being relabelled as assembled backend proof.

## Artifacts

- [`contracts/management-v1.openapi.json`](../../../../../../contracts/management-v1.openapi.json)
- [`src/evidence/phase3-harness.mjs`](../../../../../../src/evidence/phase3-harness.mjs)
- [`test/m13-phase3-harness.test.mjs`](../../../../../../test/m13-phase3-harness.test.mjs)
- [`test/browser/m11-architecture.spec.ts`](../../../../../../test/browser/m11-architecture.spec.ts)
- [`coverage-report.json`](coverage-report.json)
- [`coverage-matrix.md`](coverage-matrix.md)
- [`fixture-catalog.md`](fixture-catalog.md)
- [`determinism-report.json`](determinism-report.json)
- [`security-privacy-report.json`](security-privacy-report.json)
- [`cleanup-report.json`](cleanup-report.json)
- [`accessibility-visual-controls.md`](accessibility-visual-controls.md)
- [`sample-bundle.json`](sample-bundle.json)
- [`test-report.md`](test-report.md)

## Boundary

This execution proves that the Phase 3 harness detects its declared contract, coverage-link, protection,
state-catalog, privacy-scanner, visual-result, threshold, and cleanup-inventory faults. Existing browser
architecture-fixture results remain separate. It does not prove M10/M11 product workflows, semantic/manual
accessibility, operating-system cleanup, or assembled M01–M11 behavior. M13-V05 remains pending until those
implementation/verifier inputs exist.
