# Dashboard 数据能力与产品完成度执行包

Status: planning complete; no experiment or implementation has started (2026-07-19)

Source research:

- [Research plan](CODEXLB_GROK_DASHBOARD_RESEARCH_PLAN.md)
- [Research report](CODEXLB_GROK_DASHBOARD_RESEARCH_REPORT.md)
- [Task model](EXECUTION.md)
- [Detailed test plan](DASHBOARD_TEST_PLAN.md)

## 1. Purpose

This packet converts the accepted source research into executable module tasks. It intentionally decides
ownership, dependencies, field semantics, failure behavior, verification levels, evidence locations, and
acceptance gates before implementation starts. An executor may choose local code structure only where a
task explicitly leaves that choice open; product meaning and verification scope are not implementation-time
decisions.

This packet does not authorize real-account upstream calls, code changes, service startup, browser runs, or
visual-baseline replacement. Those actions begin only when the owning task enters `in-progress`.

## 2. Task set

| Order | Task | Owner | Initial status | Observable outcome |
|---|---|---|---|---|
| 1A | [M07-E02](modules/M07-quota-usage/tasks/M07-E02-grok-cli-billing-and-rate-limit-discovery.md) | M07 | draft | Real CLI OAuth billing/rate-limit field contract; explicit authorization is its readiness gate |
| 1B | [M08-T03](modules/M08-observability/tasks/M08-T03-dashboard-operational-analytics.md) | M08 | ready | Windowed request/session/error/latency aggregates |
| 2A | [M07-T03](modules/M07-quota-usage/tasks/M07-T03-grok-billing-quota-history-and-projections.md) | M07 | draft | Billing/quota ingestion, history and eligible projections |
| 2B | [M13-T05](modules/M13-testing-release/tasks/M13-T05-dashboard-verification-harness.md) | M13 | ready | Independent Dashboard API/runtime/browser/visual verifier |
| 3 | [M10-T05](modules/M10-management-api/tasks/M10-T05-dashboard-snapshot-and-analytics-api.md) | M10 | draft | Strongly typed, internally consistent Dashboard snapshot API |
| 4 | [M11-T05](modules/M11-web-management-ui/tasks/M11-T05-dashboard-observability-and-quota-ui.md) | M11 | draft | Complete truthful Dashboard and account-capacity UI |
| 5 | [M13-V06](modules/M13-testing-release/tasks/M13-V06-dashboard-data-and-ui-acceptance.md) | M13 | draft | Independent assembled-system acceptance packet |

`1A` and `1B` may execute in parallel after their own readiness gates. `M13-T05` may also run alongside
backend work, but its positive assembled cases cannot pass until M07/M08/M10/M11 are executed.

## 3. Dependency and acceptance rules

1. M07-E02 may start only after the user explicitly authorizes the named read-only real-account probe.
2. M07-T03 must implement only fields accepted by M07-E02. Unsupported or inconclusive fields remain
   nullable with a reason; the task may not silently substitute local token counts for subscription credit.
3. M08-T03 has no dependency on M07-E02 and must not be delayed by billing discovery.
4. M10-T05 consumes M07/M08 domain queries. It must not recompute domain formulas inside HTTP handlers.
5. M11-T05 consumes M10 only. It must not read SQLite, backend modules, fixture internals, or hidden routes.
6. Individual implementation tasks may reach `executed` with their required evidence. They reach `verified`
   only through their named verification task.
7. M13-V06 is the only acceptance gate for the complete change. Passing unit tests, fixture browser tests,
   or visual pixel comparison separately does not constitute acceptance.
8. Visual baseline updates require a before/after diff report and human review. The executor may generate
   candidate images but may not treat changed images as approved merely because the test was updated.
9. Test IDs, canonical fixtures, numeric oracles, browser steps, visual filenames and gates are normative in
   `DASHBOARD_TEST_PLAN.md`; implementation tasks may not redefine them during execution.

## 4. Fixed product decisions

- Dashboard timeframes are `1d`, `7d`, and `30d`; the server owns aligned bucket boundaries.
- The Dashboard API returns one snapshot identity and one observation boundary for all aggregate sections.
- Missing values are `null` plus source/quality/freshness/reason; missing never becomes numeric zero.
- Request KPIs come from the full selected window, never from the visible recent-request page.
- Active session semantics are defined in M08-T03 and returned with their TTL/state definition.
- Subscription credits, upstream rate limits, and locally observed token usage remain separate metric domains.
- A quota chart is shown only for an observed upstream window. Unknown quota is rendered as unavailable,
  not as an empty 0% ring.
- Depletion and pace appear only when the response declares their prerequisites satisfied.
- USD cost remains unavailable for the CLI OAuth provider unless M07-E02 observes and accepts a channel-
  specific authoritative cost signal.
- Grok Web SSO quota endpoints and public API-key billing do not enter this provider contract.
- No fixed 5-hour/weekly label is used. The UI renders the observed period type and reset boundary.

## 5. Verification ladder

Every completed implementation passes all applicable levels:

1. **Unit/property**: formula, classification, normalization, time boundary, null and error behavior.
2. **Storage/domain integration**: isolated SQLite, correction/restart/concurrency, aggregate-source equality.
3. **HTTP contract**: generated OpenAPI client, schema negatives, one snapshot, quality and unavailable fields.
4. **Assembled runtime**: production server with deterministic IdP/upstream; no direct service shortcuts.
5. **Browser operation**: navigation, timeframe, refresh, detail links, dialogs, keyboard, failure recovery.
6. **Browser state matrix**: loading, empty, ready, partial, stale, unknown, error, disconnected and conflict.
7. **Accessibility/security**: axe serious/critical zero, keyboard/focus, reduced motion, zoom, privacy blur,
   CSP/console/network canaries and secret scans.
8. **Visual**: Chromium candidate baselines for light/dark at 1280x900 and 390x844, layout assertions in
   Chromium and WebKit, pixel diff plus human review.
9. **Real-source**: only the M07-E02 field discovery and the accepted post-implementation read-only smoke;
   all evidence is redacted and account-pseudonymous.

## 6. Evidence layout

Each task writes only when executed:

```text
docs/wiki/modules/<module>/evidence/<task-id>/
  index.md
  commands.txt
  verification-report.json
  ...redacted task-specific artifacts

.local/evidence/<task-id>/
  ...ignored raw captures, temporary stores and browser profiles
```

M13-V06 additionally owns the final API/UI/source reconciliation matrix and the candidate visual-diff
report. Evidence filenames and required contents are fixed in the individual task documents.

## 7. Execution-session start procedure

A new execution session must:

1. read `AGENTS.md`, `EXECUTION.md`, this packet, the owning module plan, and the selected task in full;
2. inspect `git status` and preserve all unrelated/user-authored changes;
3. verify every dependency status and readiness condition from current repo truth;
4. set only that task to `in-progress` and update `PROGRESS.md` before code or external calls;
5. execute the exact task scope and verification levels; record deviations rather than silently changing
   the requirement;
6. stop at a named human gate, a failed prerequisite, or the task completion condition.

No execution session should redo the research unless current upstream/runtime evidence contradicts this
packet. In that case it records the contradiction and returns the affected task to `draft` or `blocked`.
