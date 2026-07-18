# M11-T01 evidence — application shell and state/live foundation

Date: 2026-07-17
Status: `executed`; independent M11-V01 and assembled M13-V05 verification pending.

## Environment and fixture boundary

- macOS 26.1 arm64; Node v24.18.0; React 19.2.7; Vite 8.1.5; TypeScript 7.0.2.
- Playwright 1.61.1; Chromium 149.0.7827.55; WebKit 26.5.
- `/compatibility`, `/protection`, `/openapi.json`, `/registry`, and `/transport/health` run through the
  executable M10-T01 `createManagementHandler` using the current canonical OpenAPI contract and generated
  registry/client. The fixture runtime health/admission object is synthetic; this is not assembled M01–M09.
- Dashboard, account, health negative-state, and live-event payloads are deterministic simulated fixtures.
  They are never labelled real or assembled product evidence.

## Commands

```text
npm run web:typecheck
npm run web:build
npm run web:test
node --input-type=module # Playwright browser-version inspection
node --input-type=module # measureCompressedAssets('dist/web')
rg -n "from ['\"](?:\.\./)*src/|from ['\"].*(?:runtime|storage|credentials|protocol|evidence|discovery)" web/src
lsof -nP -iTCP:4173 -sTCP:LISTEN
```

## Implemented result

- The hand-authored API client was replaced by the generated 25-operation M10 client. Runtime guards validate
  compatibility, OpenAPI 3.1.1/schema version/namespace, protection origin/expiry, registry size, transport,
  dashboard, health, account, source-quality, and typed problem boundaries.
- Nine production routes use real URLs, anchors, `pushState`/`popstate`, deep-link refresh, page titles,
  unknown-route recovery, and main-content focus restoration. Non-T01 routes clearly retain their downstream
  M11-T02–T04 ownership rather than pretending their domain workflows are complete.
- Shared loading, empty, partial, stale, unknown, error, conflict, disconnected, retrying, forbidden, and
  terminal states have typed models and visible recovery behavior.
- The cache is TTL-bound and LRU-bounded to four snapshots. The mutation foundation publishes optimistic
  state, commits authoritative server state, and restores the committed value on rejection; the focused
  browser case proves a rejected refresh retains the committed snapshot.
- Live state tracks cursor/sequence, suppresses duplicates, reconnects with the last cursor, detects explicit
  and sequence gaps, bounds backlog at 32, detects overflow, and triggers snapshot reconciliation.
- The accepted industrial control-room visual direction remains intact. Same-origin hashed assets, CSP,
  keyboard focus, reduced motion, narrow layout, 200% zoom, axe, privacy canaries, and empty browser storage
  are covered by the focused/architecture suites.

## Results

- `npm run web:typecheck`: pass.
- `npm run web:build`: pass; 226,446 raw JS/CSS bytes and 70,619 gzip bytes, below the 512,000-byte threshold.
- `npm run web:test`: 24/24 passed: 12 Chromium and 12 WebKit cases. The six T01-focused cases per engine cover
  executable transport metadata, routing/focus, shared states, cache/reconciliation, live faults, and
  accessibility/responsive/CSP/privacy boundaries.
- Generated-client import scan: no browser import of runtime, storage, credential, protocol, discovery, or
  evidence modules.
- Cleanup check: Playwright server stopped and no TCP listener remained on port 4173.

## Artifacts

- [`route-state-event-matrix.md`](route-state-event-matrix.md)
- [`verification-report.json`](verification-report.json)
- [`privacy-csp-cleanup.md`](privacy-csp-cleanup.md)
- [`test/browser/m11-t01-foundation.spec.ts`](../../../../../../test/browser/m11-t01-foundation.spec.ts)
- [`test/browser/m11-architecture.spec.ts`](../../../../../../test/browser/m11-architecture.spec.ts)
- [`web/src/generated/management-client.ts`](../../../../../../web/src/generated/management-client.ts)

## Boundary and conclusion

M11-T01 is executed at its implementation/developer-test boundary. Automated browser results do not contain
a human accessibility decision, complete M11 domain workflows, or assembled M01–M11 evidence. M11-V01 must
independently verify T01 together with executed M11-T02–T04 before this task or M11 can be accepted.
