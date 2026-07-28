# M11 — Web management UI

Status: M11-E01/V02 accepted; M11-T01–T04 executed; 2026-07-18 Direction-C redesign implemented with A–E
automated evidence (evidence/M11-REDESIGN); M11-T06 Accounts/OAuth completion is ready from executed
M10-T06, while M11-T05/T07–T09 remain planned; M11-V01 human visual/screen-reader acceptance pending.

## Goal

Provide a complete, accessible, responsive, privacy-safe web management experience for every supported
M10 capability so routine pool operation never requires editing state files, calling raw endpoints, or
interpreting raw logs.

## Scope

Included: UI delivery architecture, application shell, dashboard, pool/accounts/OAuth/controls, requests,
sessions, migrations, recovery, quota/usage analytics, settings, backup/restore, compatibility,
diagnostics, health/readiness, audit, exports, live updates, accessibility, responsive behavior, and every
loading/empty/partial/stale/error/recovery state.

Excluded: direct M01–M09/storage/credential access, API business logic (M10), service installation and
supervision (M12), and reducing workflows because a fixture or backend implementation is temporarily absent.

## Requirements

- `M11-R01` The UI shall use M10 exclusively, validate its API/event version, and surface incompatible,
  degraded, disconnected, and schema-mismatch states without direct backend or storage fallbacks.
- `M11-R02` The application shell shall provide responsive navigation, deep links, refresh/restoration,
  page identity, global service/live status, error boundaries, keyboard operation, focus management,
  reduced motion, and supported-browser compatibility.
- `M11-R03` Every data surface shall implement truthful loading, empty, partial, stale, unknown,
  conditional, disconnected, retrying, validation, permission, conflict, dependency, and terminal states;
  optimistic updates shall reconcile with committed server state.
- `M11-R04` Dashboard and pool views shall show consistent service/pool health, readiness, capacity,
  accounts, traffic, tokens, errors, sessions, migrations, quota, usage, freshness, and trend summaries with
  links to their source views.
- `M11-R05` Account list/detail shall support arbitrary account counts and expose profile/capability,
  authorization, health, quota/reset, usage, bindings, errors, priority/weight, selection/capacity reasons,
  and enable/disable/drain/remove/reauthorize controls.
- `M11-R06` OAuth UI shall cover start, external authorization, callback, cancel, denial, expiry, replay,
  duplicate identity, reauthorization, partial failure, retry, and safe recovery without exposing OAuth or
  credential material.
- `M11-R07` Request views shall provide privacy-safe search, filters, stable pagination, export, and causal
  request/attempt/selection/stream/error/retry/migration/usage timelines without prompt/response/tool content.
- `M11-R08` Session and migration views shall expose logical identity, source/fork lineage, account binding,
  current turn, context/ownership quality, usage, migration history, retry/recovery/manual-action state,
  concurrency conflicts, and restart recovery.
- `M11-R09` Quota and usage views shall provide accessible tables and visualizations by account, model,
  session, and time while preserving source, quality, freshness, unit, observation time, unknown values,
  projection status, and non-chart alternatives.
- `M11-R10` Settings UI shall provide typed controls, source/default visibility, client and server validation,
  concurrent-edit conflict handling, restart-required status, secret write-only behavior, and import/export
  rules without displaying protected values.
- `M11-R11` Backup/restore UI shall show backup history/status, create/download metadata, restore selection,
  validation/preflight, exact scoped confirmation, progress, conflict, interruption, failure, recovery, and
  audit identity without exposing credentials or encryption material.
- `M11-R12` Compatibility, diagnostics, health/readiness, dependency, degraded, audit, and redacted download
  views shall provide actionable explanations and never claim unsupported or unknown behavior as healthy.
- `M11-R13` Live UI state shall define subscription scope, ordered updates, cursor resume, reconnect,
  duplicate suppression, gap/overflow notification, snapshot reconciliation, slow/disconnected behavior,
  and safe fallback to manual refresh.
- `M11-R14` All supported workflows shall meet the accepted accessibility, responsive, visual, browser,
  privacy, performance, and large-dataset thresholds in PHASE3_TEST_PLAN.md.

## Information architecture

The full-product parity target, pending the explicit IA human gate, owns these top-level destinations:

- Dashboard;
- Reports, including historical Usage;
- Accounts and account detail/OAuth;
- Activity, including Requests, Sessions, Migrations and Audit;
- Pool, including scheduling policy, decisions and health;
- System, including Client access, Settings, Backups, Diagnostics and applicable operational lifecycle.

Existing routes retain redirects/adapters and deep-link state. See
[full-product parity](../../CODEXLB_FULL_PRODUCT_PARITY.md); accepting this planning target does not claim
that the navigation change has been implemented or visually accepted.

Dense resources use server-backed pagination/filters and accessible responsive alternatives. Page ownership
does not imply a separate route for every state; every required state remains explicitly testable.

## Data, security, and state boundary

M11 stores no credentials, OAuth codes/state, secret settings, prompt/response content, tool
arguments/results, encryption material, or raw database state. URLs, browser storage, telemetry, console,
screenshots, downloads, and error boundaries follow the same rule. Client caches are bounded and invalidated
or reconciled by M10 version, cursor, freshness, mutation, and live-gap contracts.

## Requirement coverage

| Requirement | Owning task | Verification |
|---|---|---|
| M11-R01–R03, R13, R14 architecture | [M11-E01](tasks/M11-E01-ui-delivery-architecture.md) | [M11-V02](tasks/M11-V02-ui-architecture.md) |
| M11-R01–R03, R13, R14 foundation | [M11-T01](tasks/M11-T01-application-shell-and-state-foundation.md) | [M11-V01](tasks/M11-V01-web-management-ui.md), M13-V05 |
| M11-R03–R06, R09, R13, R14 | [M11-T02](tasks/M11-T02-dashboard-accounts-and-oauth-ui.md) | [M11-V01](tasks/M11-V01-web-management-ui.md), M13-V05 |
| M11-R03, R07–R09, R13, R14 | [M11-T03](tasks/M11-T03-requests-sessions-migrations-and-usage-ui.md) | [M11-V01](tasks/M11-V01-web-management-ui.md), M13-V05 |
| M11-R03, R10–R14 | [M11-T04](tasks/M11-T04-settings-backup-diagnostics-and-audit-ui.md) | [M11-V01](tasks/M11-V01-web-management-ui.md), M13-V05 |
| M11-R01–R04, R07, R09, R13, R14 Dashboard observability/quota completion | [M11-T05](tasks/M11-T05-dashboard-observability-and-quota-ui.md) | [M13-V06](../M13-testing-release/tasks/M13-V06-dashboard-data-and-ui-acceptance.md) |
| M11-R03, R05, R06, R09, R13, R14 Accounts/OAuth completion | [M11-T06](tasks/M11-T06-accounts-oauth-product-completion.md) | [M13-V07](../M13-testing-release/tasks/M13-V07-full-product-parity-acceptance.md) |
| M11-R02–R04, R09, R13, R14 Reports | [M11-T07](tasks/M11-T07-reports-and-usage-ui.md) | [M13-V07](../M13-testing-release/tasks/M13-V07-full-product-parity-acceptance.md) |
| M11-R02, R03, R07, R08, R13, R14 Activity | [M11-T08](tasks/M11-T08-activity-investigation-ui.md) | [M13-V07](../M13-testing-release/tasks/M13-V07-full-product-parity-acceptance.md) |
| M11-R02–R04, R10–R14 Pool/client/System | [M11-T09](tasks/M11-T09-pool-client-system-ui.md) | [M13-V07](../M13-testing-release/tasks/M13-V07-full-product-parity-acceptance.md) |
| M11-R02–R04, R07, R09, R13, R14 Dashboard information hierarchy | [M11-T10](tasks/M11-T10-dashboard-information-hierarchy.md) | [M13-V07](../M13-testing-release/tasks/M13-V07-full-product-parity-acceptance.md) |

## Executed architecture decision

M11-E01 selected a React/TypeScript client built by Vite and served as hashed same-origin assets by the Node
service, with a generated M10 client boundary and Playwright Chromium/WebKit projects. M11-V02 reproduced the
build, 64,906-byte compressed asset result, CSP and import boundaries, negative states, keyboard/focus,
axe, narrow/zoom, and sanitized visual evidence with 12/12 browser cases passing. See
[M11-E01 evidence](evidence/M11-E01/index.md) and [M11-V02 verification](evidence/M11-V02/index.md).

The owner accepted this architecture decision on 2026-07-17. The fixture is not accepted as the M11-T01
product shell and does not substitute for M10/M11 assembled verification.

M11-T01–T04 are now executed as the same-origin product over all 45 generated M10 operations. Automated
fixture and assembled Chromium/WebKit verification, accessibility scans, responsive/zoom/keyboard checks,
critical OAuth/account/recovery/download workflows, privacy controls, and thresholds passed. M11-V01
remains at the explicit human visual and screen-reader acceptance gate.

## Completion criteria

Every navigation destination, M10 workflow, mutation, live event, accessibility/browser case, fixture size,
responsive layout, security canary, visual/data state, performance threshold, and recovery path passes
M11-V01 and assembled M13-V05 verification without direct backend access or hidden unsupported behavior.

The Dashboard extension additionally requires M11-T05/M13-V06 acceptance of operational browser journeys,
all truthful data states, source-to-DOM reconciliation, accessibility/security controls, visual diffs and
explicit human visual review.

Full-product completion additionally requires M11-T06–T09/M13-V07 acceptance of Accounts, Reports,
Activity, Pool and System browser journeys, compatibility redirects and the full-product human IA/visual gate.
