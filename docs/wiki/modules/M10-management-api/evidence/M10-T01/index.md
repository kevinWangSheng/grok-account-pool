# M10-T01 evidence — Management transport, protection, and canonical contract

Date: 2026-07-17  
Status: `executed`; independent verification remains owned by M10-V01.  
Environment: local macOS, Node.js 24.4.1, isolated loopback ports and temporary SQLite stores.  
Fixture kind: real M10 HTTP/lifecycle over synthetic local state; no real account or external service.

## Commands

```text
npm run management:generate
npm run management:contract
npm run test:m10
npm run web:typecheck
npm run check
npm test
npm run phase3:harness
npm run evidence:check
```

## Implemented and observed

- Canonical OpenAPI 3.1.1 schema revision `1.0.0` with explicit `/api/management/v1` namespace.
- Deterministically generated 25-row endpoint/backend-owner/M11-consumer registry and typed browser client.
- A second lifecycle-managed loopback HTTP server on `managementPort`; the model server continues to reject
  management routes, and the management server rejects model routes.
- Runtime request/path/query/header/body/response validation, typed `application/problem+json`, correlation
  identity, security headers, bounded body/rate/concurrency, and malformed HTTP handling.
- Short-lived signed same-origin mutation tokens with audience, expiry and replay rejection; mandatory
  origin, `If-Match`, idempotency identity, actor and audit context for every documented mutation.
- Signed opaque cursors bind resource, snapshot, sort, filter hash, position and expiry.
- Domain operation handlers are not implemented by T01. They fail as typed
  `endpoint-not-executable` responses naming only their owning task boundary; no storage fallback exists.

## Results

- Focused M10 tests: 8 passed, 0 failed, 0 skipped.
- Full Node regression and final command results: [verification-report.json](verification-report.json).
- Generated TypeScript client typecheck: passed.
- Contract generation/drift gate: passed with 25 operations.
- Negative protection, route separation and redaction cases: [protection-negative-matrix.md](protection-negative-matrix.md).
- Typed failures: [typed-error-catalog.md](typed-error-catalog.md).

## Audit and privacy boundary

The common audit sink records content-free attempted/committed/rejected mutation context containing only
operation, actor, correlation, admission, precondition/idempotency references, token nonce and safe result
code. Owning T02–T04 services must still commit their authoritative domain audit in the same transaction.
Problems allow only safe detail names; invalid values, token material, body values, credentials and content
are never copied into errors or evidence. Canary tests challenged body/token values and found no echo.

## Cleanup

Every focused test used port `0`, a temporary data directory, in-memory key provider and local upstream.
Tests shut down both lifecycle-managed servers, closed the upstream, removed stores, and verified a failed
management-port bind removed the model listener, store and writer lease. No account, browser profile,
download, backup, external process or real credential was created.

## Conclusion

M10-T01 is executed with reproducible evidence. This is not M10-V01 verification and does not claim any
M10-T02/T03/T04 domain endpoint, complete UI integration, or assembled Phase 3 acceptance.
