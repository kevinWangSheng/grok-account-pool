# M13-T03 evidence

- Task: [M13-T03](../../tasks/M13-T03-phase2-backend-verification-harness.md)
- Date: 2026-07-17
- Result: executed; independent M13-V04 acceptance remains pending on the assembled backend

## Environment

- macOS Darwin 25.1.0, arm64; Node v24.18.0; npm 11.16.0.
- All accounts, OAuth values, services, keys, events, and stores were synthetic and temporary.
- Real accounts and the real Grok upstream were not used; this packet proves test infrastructure only.

## Commands and procedure

1. `npm run check`
2. `npm run phase2:harness`
3. Run `npm run phase2:harness` twice with separate clean `TMPDIR` roots.
4. `npm test`
5. `npm run evidence:check`
6. Inspect both clean roots, record Node compile-cache output, and explicitly remove both roots.

## Artifacts

- [fixture and fault catalog](fixture-catalog.md)
- [determinism report](determinism-report.json)
- [assembled coverage report](coverage-report.json)
- [secret/content scan](secret-scan.json)
- [cleanup report](cleanup-report.json)
- [sanitized sample bundle](sample-bundle.json)
- [test report](test-report.md)
- Source: `src/evidence/phase2-harness.mjs` and `test/m13-phase2-harness.test.mjs`.

## Redactions

- Fixture records carry the explicit `simulated` label. No mock observation is represented as an upstream
  fact.
- Negative credential checks use invented canaries and assert only their detected class.
- Evidence contains no prompt, response content, personal identifier, real credential, or private key.

## Observed result

- The dedicated harness passed 10/10 self-tests in the ordinary run and in each of two clean-root runs.
- The full suite passed 35/35 tests after the harness was added.
- Account fixtures reproduced at 0, 1, 2, 10, 100, and 1,000 accounts from a recorded seed.
- Transaction crash children reached each declared commit checkpoint and exited through `SIGKILL`.
- Positive coverage accepted all M01-M09 modules and six assembled suites; missing modules/suites,
  evidence labels, thresholds, and credential canaries failed intentionally.
- Harness-owned resources had zero reported leaks. Node created its own compile cache in both outer
  `TMPDIR` roots; the roots were explicitly removed and confirmed absent.

## Conclusion

The M13-T03 infrastructure is implemented and self-tested. The task is `executed`, not independently
accepted: M13-V04 remains gated on the M01-M09 product implementations and module verifiers.
