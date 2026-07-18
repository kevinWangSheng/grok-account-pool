# M11-T01 — Application shell, accessibility, and state/live foundation

Status: executed; automated M11-V01/M13-V05 verification passed; human M11 gate pending
Module: M11
Requirements: M11-R01, M11-R02, M11-R03, M11-R13, M11-R14
Depends on: M11-E01 and M11-V02 accepted; reviewed canonical M10 schema; M10-T01 executable for integration; M13-T04 browser harness
Verified by: M11-V01, M13-V05

## What to build

Implement the production application shell, routing/navigation, typed M10 client, data/mutation state,
global health/compatibility/live status, shared loading/empty/error/conflict/recovery patterns,
accessibility primitives, responsive layout, visual tokens, and live cursor/reconciliation infrastructure.

## Scope

Included: production build/serving, routes, navigation, deep links, page/focus restoration, error boundaries,
API/version client, cache keys/freshness, mutation reconciliation, live reconnect/gaps, notifications,
forms/tables/charts/modal primitives, keyboard/reduced-motion/responsive foundations. Excluded: domain pages.

## Expected behavior

- Direct storage/backend imports are impossible through build/lint/contract enforcement.
- Navigation, deep links, refresh, errors, version mismatch, degraded/disconnected state, and recovery remain
  usable by keyboard and at declared viewports/zoom.
- Shared states preserve source/freshness/unknown/conflict semantics and never leave rejected optimistic
  state authoritative.
- Live updates resume by cursor or announce/reconcile gaps; caches and DOM/event backlog remain bounded.
- Production shell and route assets meet Phase 3 thresholds and CSP/privacy rules.

## How to verify

Run unit/component and production-browser fixtures against generated M10 clients and programmable HTTP/event
servers. Mutate routes, versions, schemas, latency/errors, mutation conflicts, event duplicates/gaps, CSP,
viewports, zoom, keyboard, reduced motion, and canaries.

## Verification cases

Start/deep-link/refresh/404; loading/empty/partial/stale/unknown/error/disconnected; validation/conflict;
optimistic success/rejection; live duplicate/resume/gap/overflow; schema mismatch; keyboard/focus/modal;
zoom/narrow layout; reduced motion; CSP/canary; asset/timing/cache/DOM/backlog bounds; cleanup.

## Required evidence

Production build/assets, route/state/event matrices, generated-client/schema checks, accessibility/keyboard/
responsive results, visual baselines, threshold measurements, privacy/CSP scan, cleanup, commands, and
`evidence/M11-T01/index.md`.

## Cleanup and rollback

Remove test profiles, servers, ports, generated test state, screenshots/downloads, and rejected assets; keep
only reviewed production assets and sanitized evidence.

## Result update

Update M11 architecture decisions, M10 client/schema consumption, domain task primitives, browser matrix,
Phase 3 readiness, and M13 harness integration.

## Completion condition

M11-V01 accepts the shell and every shared state/live/accessibility/responsive/performance/privacy contract
needed by M11-T02–T04.

## Execution result

The production shell and reusable T01 state/live/client foundations were executed on 2026-07-17. The
focused Chromium/WebKit suite passed against canonical-contract-derived T01 transport endpoints plus
explicitly simulated domain/state/live fixtures. See [`evidence/M11-T01`](../evidence/M11-T01/index.md).
The assembled product now consumes this foundation across M11-T02–T04. Automated M11-V01 and assembled
M13-V05 checks passed; the explicit human visual/screen-reader gate remains.
