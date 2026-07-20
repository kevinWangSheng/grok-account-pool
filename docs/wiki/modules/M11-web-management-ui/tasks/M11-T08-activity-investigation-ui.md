# M11-T08 — Activity investigation UI

Status: draft
Module: M11
Requirements: M11-R03, M11-R07, M11-R08, M11-R09, M11-R13, M11-R14
Depends on: M10-T08 executed with generated-client contract checks passing; full-product IA human gate accepted
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Complete the Activity product area for Requests, Sessions, Migrations and Audit, with filterable lists,
resource details and causal navigation that keeps investigation context across pages and refreshes.

## Scope

- Consolidate Audit under Activity while retaining its direct-route compatibility.
- Use only the generated M10 client and public live-event contract.
- Provide loading, empty, partial, degraded, stale, error and reconnect states for each resource.
- Exclude raw secrets and unrestricted prompt/response display.

## Expected behavior

- Operators can start from any request, session, migration or audit record and reach all available correlated
  resources while preserving time range, filters and back-navigation context.
- URLs encode stable resource identity and safe filter state; refresh and copied links reproduce the view.
- Partial retention and missing relations are visible with actionable reasons, not blank panels.
- Live updates do not reorder a row being inspected or erase selected context without notice.

## How to verify

- Component tests for state rendering, filter serialization and typed relation links.
- Browser journeys for full causal traversal, deep links, back/forward, reconnect and download where accepted.
- Chromium/WebKit keyboard, focus, screen-reader naming, zoom, narrow layout and reduced-motion checks.
- Visual candidate captures for the exact Activity matrix in the full-product test plan.

## Verification cases

- Completed, failed, cancelled, retried and migrated request journeys.
- Empty, partial-retention, malformed relation, disconnected live stream and API failure states.
- Concurrent new events while detail is open; copy-link and reload; large list virtualization/pagination.
- No secret/email/content canary in DOM, accessibility tree, URL, console, screenshot or downloaded evidence.

## Required evidence

Browser traces, screenshots, DOM/accessibility assertions, route/deep-link matrix, console/network/CSP report,
redaction report and `evidence/M11-T08/index.md`.

## Cleanup and rollback

Close browsers/services, remove isolated profiles/downloads/screenshots and retain old route adapters until the
compatibility window is accepted. Candidate images do not replace reviewed baselines automatically.

## Result update

Update M11 route/IA records, screen inventory and coverage; link accepted journeys from M10-T08 and M13-V07.

## Completion condition

Every declared Activity investigation journey is operable by keyboard and pointer, survives deep-link/reload,
shows explicit partial/degraded states and passes contract, accessibility, privacy and visual review gates.
