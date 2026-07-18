# M11-E01 evidence — UI delivery architecture and browser contract

Date: 2026-07-17
Result: `accepted`; independently verified by M11-V02 and accepted by the owner on 2026-07-17.
Evidence kind: deterministic simulated M10 contract fixture, not assembled backend evidence.

## Environment

- macOS 26.1 (25B78), arm64
- Node v24.18.0; npm 11.16.0
- React 19.2.7; Vite 8.1.5; TypeScript 7.0.2
- Playwright 1.61.1; Chromium 149.0.7827.55; WebKit 26.5; axe-core 4.12.1

## Decision

Use a React/TypeScript management client built with Vite and delivered as hashed production assets by the
existing Node service on the same protected loopback origin as M10. Use route-level dynamic imports as the
product routes are implemented. Generate the typed client from the canonical M10 OpenAPI artifact; browser
code may import only UI modules and generated contract types, never M01–M09/runtime/storage modules.

Use Playwright projects for the current Chromium fixture and an independent WebKit engine. Automated axe
checks supplement explicit keyboard, focus, narrow viewport, 200% zoom, reduced-motion, state, CSP, privacy,
and visual evidence cases.

## Commands

```text
npm run web:typecheck
npm run web:build
npm run phase3:harness
npm run web:test
```

## Observed result

- TypeScript strict typecheck passed.
- Production build passed. JavaScript and CSS total 206,538 raw bytes / 64,906 gzip bytes, below the
  512,000-byte shell/current-route threshold.
- The disposable UI loaded only same-origin hashed assets under a no-inline CSP.
- Chromium and WebKit passed normal, empty, stale, dependency failure, incompatible schema, network
  interruption, live disconnect, keyboard/focus, axe, narrow/zoom, and screenshot cases: 12/12.
- Browser sources contain no direct backend/protocol/evidence/discovery import.
- The industrial control-room visual direction was inspected from both engine screenshots and retained.

## Rejected alternatives

- A separate production frontend origin adds CORS/protection/CSP and packaging complexity with no product
  benefit for this local service.
- A server-rendering/full-stack React framework adds a second server/runtime contract without an SSR, SEO,
  or public-content requirement.
- Hand-authored DOM plus ad hoc state management does not fit the complete M11 state, route, live-update,
  accessibility, and generated-contract surface.

## Artifacts

- [`contracts/management-v1.openapi.json`](../../../../../../contracts/management-v1.openapi.json)
- [`chromium-management-shell.png`](chromium-management-shell.png)
- [`webkit-management-shell.png`](webkit-management-shell.png)
- [`M11-V02 verification`](../M11-V02/index.md)

## Redaction and cleanup

All data and identifiers are synthetic. The fixture returns `x-fixture-kind: simulated`; no credential,
OAuth material, content, filesystem path, or real account identifier is present. Playwright stopped the
loopback server after execution; port 4173 had no remaining listener.

## Conclusion

The architecture satisfies the complete M11 delivery/test boundary without narrowing product scope. The
owner accepted it on 2026-07-17. Mock/browser success does not satisfy
M10-V01, M11-V01, or M13-V05.
