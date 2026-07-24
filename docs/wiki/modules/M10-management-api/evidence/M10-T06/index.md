# M10-T06 evidence — account operator contract

- Task: `M10-T06`
- Execution date: 2026-07-21
- Environment: macOS, Node.js v24.18.0, loopback HTTP, isolated temporary SQLite stores and OAuth providers
- Result: executed; fresh task-level review passed, while `M13-V07` acceptance remains pending

## Procedure and commands

Run from the repository root:

```text
npm run management:generate
node --test --test-concurrency=1 test/m10-t06-account-operator.test.mjs
npm run check
npm run management:contract
npm run web:typecheck
npm run test:m10
npm run phase3:harness
npm run evidence:check
git diff --check
```

The focused suite uses real M03–M08 owner services and isolated stores. The assembled cases start the real
loopback management transport and validate successful bodies against the canonical OpenAPI artifact. No
serialized response fixture is used as a reconciliation oracle.

## Artifacts

- [Field-owner matrix](field-owner-matrix.md)
- [OpenAPI/client diff](contract-openapi.diff)
- [State, count, OAuth and negative matrices](verification-matrices.md)
- [Source-response reconciliation](source-response-reconciliation.md)
- [Privacy, size and latency report](privacy-size-latency-report.md)
- [Focused test output](test-output.txt)
- [Declared command output](commands-run.txt)

## Observed result

- Registry contains 49 operations and the generated client is in sync. Provenance is 45 M10-V01-accepted
  baseline operations, post-baseline `getCliConnection` (M10-T02), and three executed M10-T06 endpoints;
  49 registry entries are not claimed as accepted.
- Count cases 0/1/2/10/100 pass with stable signed pagination and duplicate-label preservation.
- A 960-account Cartesian fixture covers every administrative, authorization, health and capacity
  combination; scheduler health separately covers healthy/cooldown/circuit-open/half-open/unknown.
- Detail distinguishes missing, stale, partial, known-zero and unknown profile/quota/capability facts,
  exposes safe credential expiry metadata without credential material, and strongly types the active Pool
  policy version plus activation sequence used by the scheduler projection.
- Request, binding, failure and audit summaries reconcile through injected M02/M04/M05/M07/M08 owner-query
  services. The T06 projection path does not directly read SQLite or duplicate owner formulas.
- Binding detail is a 20-item maximum preview with exact total/truncated/counts. Requests, sessions, usage
  and audit links carry the current opaque account and reconcile by following every public cursor page.
- OAuth covers pending, launch, manual callback, success, cancel, expiry, replay, duplicate identity,
  provider denial, exchange failure, refresh rejection and reauthorization with a stable final account.
- Generated-client path/query/typed-error negatives pass. The 100-account privacy/size/latency measurement
  passes its declared execution bounds.

## Redaction and cleanup

Only synthetic opaque handles and aggregate measurements are retained. The evidence excludes raw account
UUIDs, upstream identity hashes, tokens, authorization codes/state, PKCE material, cookies, prompts,
responses and personal identifiers. Test cleanup stops services, closes vault/store handles and removes all
temporary data directories.

## Conclusion

The repaired implementation and evidence passed fresh task-level review. The task is `executed`, not
`verified` or `accepted`; `M13-V07` still owns immutable-candidate account/API/UI, browser, cross-product
and human parity acceptance.
