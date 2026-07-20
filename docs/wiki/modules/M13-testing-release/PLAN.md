# M13 — Testing, compatibility, and release

Status: first discovery harness and Phase 2 M13-V04 accepted; Phase 3 management automation passed with
M13-V05 human-gated; Dashboard M13-T05 and full-product M13-T06 ready, M13-V06/V07 planned; Phase 4
M13-T02/V03 complete-RC gated.

## Goal

Provide reproducible evidence that every requirement and complete user flow works across supported
versions, account counts, failures, restarts, upgrades, and long-running operation.

## Scope

Included: fixtures, mock upstream, unit/component/integration/UI/real-upstream tests, compatibility and
account-count matrices, failure injection, evidence standards, security checks, soak tests, release and
rollback acceptance.

Excluded: owning product behavior in M01–M12. M13 owns proof and test infrastructure, not their runtime
logic.

## Requirements

- `M13-R01` Every stable requirement shall map to executable verification cases and accepted evidence.
- `M13-R02` Test levels shall include unit, component, mock-upstream integration, assembled-system, UI
  end-to-end, operational, and selectively scoped real-upstream verification.
- `M13-R03` Account-count coverage shall include zero, one, two, and larger arbitrary simulated sets;
  real-account cases shall use the count required to prove the cross-account behavior without redefining
  product scope.
- `M13-R04` Fixtures shall cover concurrency, exhaustion, rate limit, ownership failure, migration,
  cancellation, disconnect, token rotation, crash, corruption, backup, restore, upgrade, and rollback.
- `M13-R05` Evidence shall be reproducible, redacted, versioned, attributable to a task and requirement, and
  explicit about simulated versus real behavior.
- `M13-R06` A compatibility matrix shall record Grok CLI version, upstream observation date, supported
  flows, known limitations, and result.
- `M13-R07` Release acceptance shall require complete requirement coverage, security and privacy checks,
  operational rehearsal, UI/browser verification, and no unresolved severity-blocking defect.
- `M13-R08` Long-running tests shall define duration, load, resource-growth limits, expected recovery, and
  acceptance thresholds before execution.
- `M13-R09` Final release evidence shall bind to one immutable M01–M12 candidate identity, including source
  or source digest, dependency lock, package, runtime/UI assets, schema/config/API/event versions,
  compatibility rows, and build commands; a release-bearing input change shall invalidate stale acceptance.

## Verification architecture

Tests use deterministic unit fixtures, a programmable mock upstream, isolated temporary state, and
redacted opt-in real-account runs. Real-upstream evidence validates external facts; mock tests then make
the accepted contract reproducible without consuming credentials or quota on every run.

The Dashboard extension uses the normative fixture, test-ID, browser, visual and gate definitions in
[DASHBOARD_TEST_PLAN.md](../../DASHBOARD_TEST_PLAN.md). M13-T05 implements that verifier; M13-V06 decides
assembled acceptance and cannot replace its human visual/accessibility gate with fixture or pixel-only proof.

The non-Dashboard and cross-product extension uses [FULL_PRODUCT_TEST_PLAN.md](../../FULL_PRODUCT_TEST_PLAN.md).
M13-T06 implements the shared harness and M13-V07 independently accepts one complete immutable candidate;
Dashboard evidence is consumed from M13-V06 rather than duplicated.

M13-V07 owns product-parity acceptance, including source/API/DOM truth and the IA/visual decision. It does
not own distributable-package release acceptance, an independent release environment or soak. After V07 is
accepted, M13-T02/M13-V03 consume it and exclusively own those final release concerns.

## Failure behavior

An unavailable real upstream is recorded as inconclusive, not passed. Flaky evidence is not accepted until
the source is explained or the product contract explicitly handles the variability.

## Accepted decisions and evidence

The current five observer tests pass but cover only redaction and evidence-file behavior, not the product
matrix.

- The M13-T01 evidence harness is accepted on 2026-07-17: private evidence bundles, environment capture,
  secret-class rejection, requirement coverage, programmable SSE/failure fixtures, arbitrary account
  arrays, and planning-matrix metadata passed [M13-V02](evidence/M13-V02/index.md).
- [M13-V01](evidence/M13-V01/index.md) completed the Phase 1 adversarial review: M02-E03 and M07-E01 were
  accepted conditionally; five experiments were explicitly blocked where real proxy, disposable-account,
  stable-identity, or second-account evidence was absent. No blocked conclusion unblocks Phase 2.
- [M13-T03](evidence/M13-T03/index.md) was executed on 2026-07-17: isolated state/keys, real loopback HTTP,
  programmable OAuth/upstream fixtures, fake time, seeded arbitrary-count accounts, load/concurrency,
  crash/corruption/permission controls, live events, assembled coverage, redaction, and cleanup self-tests
  pass. M13-V04 subsequently accepted the assembled M01-M09 backend and this harness packet.
- [M13-T04](evidence/M13-T04/index.md) was executed on 2026-07-17: the reviewed M10 contract baseline,
  deterministic large datasets, protection/cursor/retention/restore/live controls, privacy/visual/threshold
  negative cases, and Chromium/WebKit accessibility/state/CSP fixtures passed self-tests. M13-V05 automated
  assembled acceptance now passes and remains open only for M11's explicit human visual/screen-reader gate.
- [M13-V04](evidence/M13-V04/index.md) accepts the assembled M01–M09 packet, real D04/D06 text migration,
  destructive D08 revoke/reject/reauthorization recovery, final 229/229 regression, coverage, privacy, and
  Phase 1 audit.

## Requirement coverage

| Requirement | Owning tasks | Verification |
|---|---|---|
| M13-R01–R06 | [M13-T01](tasks/M13-T01-evidence-harness-and-matrices.md) | [M13-V02](tasks/M13-V02-evidence-harness.md), then [M13-V01](tasks/M13-V01-first-discovery-packet.md) |
| M13-R01–R06, R08; Phase 2 M01–M09 | [M13-T03](tasks/M13-T03-phase2-backend-verification-harness.md) | [M13-V04](tasks/M13-V04-phase2-backend-acceptance.md) |
| M13-R01–R05, R07, R08; Phase 3 M10/M11 | [M13-T04](tasks/M13-T04-phase3-management-verification-harness.md) | [M13-V05](tasks/M13-V05-phase3-management-acceptance.md) |
| M13-R01–R08; Dashboard data/API/UI extension | [M13-T05](tasks/M13-T05-dashboard-verification-harness.md) | [M13-V06](tasks/M13-V06-dashboard-data-and-ui-acceptance.md) |
| M13-R01–R09; complete-product parity extension | [M13-T06](tasks/M13-T06-full-product-parity-harness.md) | [M13-V07](tasks/M13-V07-full-product-parity-acceptance.md) |
| M13-R07–R09; Phase 4 M12 and complete M01–M12 candidate | [M13-T02](tasks/M13-T02-release-and-soak-acceptance.md) | [M13-V03](tasks/M13-V03-release-acceptance-review.md) |

## Completion criteria

All product requirements have accepted evidence, compatibility and account-count matrices pass, required
recovery and operational rehearsals pass, and release/rollback evidence is complete.
