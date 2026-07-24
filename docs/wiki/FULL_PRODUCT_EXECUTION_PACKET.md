# codex-lb 对标全产品执行包

Status: partial execution (2026-07-21); M04-T03 and M10-T06 are executed with task-level review passed;
complete-product verification and human gates have not started.

Normative inputs:

- [Full-product parity audit](CODEXLB_FULL_PRODUCT_PARITY.md)
- [Dashboard execution packet](DASHBOARD_EXECUTION_PACKET.md)
- [Dashboard test plan](DASHBOARD_TEST_PLAN.md)
- [Full-product test plan](FULL_PRODUCT_TEST_PLAN.md)
- [Independent eval remediation](FULL_PRODUCT_EVAL_REMEDIATION.md)
- [System plan](SYSTEM_PLAN.md)
- [Task model](EXECUTION.md)

## 1. Purpose

This packet extends the Dashboard vertical slice into complete product planning. It covers every accepted
operator surface and explicitly records codex-lb features that are translated, conditional, or excluded.
No executor may add scheduled prompts, remote auth, API keys, firewall, auth export, proxy pools, model
sources, cost or reset-credit behavior under the label of parity without a new accepted requirement.

## 2. Supplemental task registry

### Accounts and OAuth

| Task | Owner | Status | Outcome |
|---|---|---|---|
| [M10-T06](modules/M10-management-api/tasks/M10-T06-account-operator-contract.md) | M10 | executed | Strong account/OAuth/detail/related-resource contract; awaits M13-V07 |
| [M11-T06](modules/M11-web-management-ui/tasks/M11-T06-accounts-oauth-product-completion.md) | M11 | ready | Complete operator account/OAuth workflow |

### Reports and Usage

| Task | Owner | Status | Outcome |
|---|---|---|---|
| [M08-T04](modules/M08-observability/tasks/M08-T04-historical-report-analytics.md) | M08 | ready | Range/preset/distribution report query |
| [M10-T07](modules/M10-management-api/tasks/M10-T07-reports-api.md) | M10 | draft | Typed report endpoint and generated client |
| [M11-T07](modules/M11-web-management-ui/tasks/M11-T07-reports-and-usage-ui.md) | M11 | draft | codex-lb-style historical Reports in Grok semantics |

### Activity and investigation

| Task | Owner | Status | Outcome |
|---|---|---|---|
| [M08-T05](modules/M08-observability/tasks/M08-T05-investigation-query-completeness.md) | M08 | ready | Complete request/session/migration/audit query projections |
| [M10-T08](modules/M10-management-api/tasks/M10-T08-activity-investigation-api.md) | M10 | draft | Strong Activity detail/filter/correlation contracts |
| [M11-T08](modules/M11-web-management-ui/tasks/M11-T08-activity-investigation-ui.md) | M11 | draft | Complete V3 investigation surface and Audit integration |

### Pool, client access and System

| Task | Owner | Status | Outcome |
|---|---|---|---|
| [M04-T03](modules/M04-account-scheduling/tasks/M04-T03-configurable-pool-policy-and-decisions.md) | M04 | executed | Versioned configurable policy and decision analytics; awaits M13-V07 |
| [M10-T09](modules/M10-management-api/tasks/M10-T09-pool-client-system-contract.md) | M10 | draft | Pool policy, client access and operational setting APIs |
| [M11-T09](modules/M11-web-management-ui/tasks/M11-T09-pool-client-system-ui.md) | M11 | draft | Pool and complete System operator surfaces |

### Complete-product verification

| Task | Owner | Status | Outcome |
|---|---|---|---|
| [M13-T06](modules/M13-testing-release/tasks/M13-T06-full-product-parity-harness.md) | M13 | ready | Full-product journey/state/visual verifier |
| [M13-V07](modules/M13-testing-release/tasks/M13-V07-full-product-parity-acceptance.md) | M13 | draft | Independent complete-product acceptance |

Existing M12-T01–T07/V01–V03 remain the owners for installation, lifecycle, supervision, backup CLI,
upgrade and rollback. This packet does not duplicate them; M11-T09 and M13-V07 consume their accepted
interfaces when available and show truthful unavailable/planned state before then.

## 3. Dependency order

1. M10-T06, M08-T05, M04-T03 and M13-T06 may start independently from accepted current contracts.
2. M08-T04 starts after M08-T03 fixes Dashboard time/bucket semantics so report aggregation reuses one
   consistent observation model.
3. M11-T06 depends on M10-T06 executed with generated-client contract checks passing.
4. M10-T07 depends on M08-T04 executed with task checks passing and accepted M07 usage categories; M11-T07 depends on M10-T07 executed with
   generated-client contract checks passing.
5. M10-T08 depends on M08-T05 executed with task checks passing plus accepted M05/M06 queries; M11-T08 depends on M10-T08 executed with
   generated-client contract checks passing.
6. M10-T09 depends on M04-T03 executed with task checks passing and accepted M02 compatibility/M12 operational contracts; M11-T09 depends on
   M10-T09 executed with generated-client contract checks passing.
7. Dashboard M13-V06 verifies only the Dashboard slice. M13-V07 requires Dashboard M13-V06 plus every
   supplemental task and applicable M12 verifier.

The four M11 tasks intentionally start from an `executed` M10 contract plus passing generated-client checks,
not from M10 acceptance: M13-V07 jointly verifies the matching M10/M11 pairs and would otherwise create a
verification cycle. An M10 contract failure returns both owning tasks to `in-progress`; it is not absorbed by
the UI.

M08-T04/T05 and M04-T03 likewise hand their executed outputs to M10 after their own declared checks pass;
M13-V07 jointly verifies the complete domain → M10 → M11 chains. Requiring those upstream parity tasks to
be accepted before M10 would recreate the V07 cycle fixed by this packet.

M10-T04 remains owner of management SSE transport, ordering, resume cursor, duplicate/gap/backpressure and
snapshot-reconciliation semantics. M10-T05 owns Dashboard resource-event payload additions, M10-T08 owns
Activity resource-event payload additions and M10-T09 owns Pool/System status-event payload additions. These
tasks extend the typed event catalog through the existing transport; they do not create raw event-stream dumps.

## 4. Fixed IA and human boundary

Recommended navigation: Dashboard, Reports, Accounts, Activity, Pool, System. Usage moves under Reports;
Audit moves under Activity; Client access moves under System. Existing routes redirect and deep links remain
valid.

The IA route move is a human design gate before M11-T07/T08/T09 navigation changes. Backend/domain contract
work does not need to wait. If the IA is rejected, tasks retain their capabilities under current routes;
product scope and test coverage do not shrink.

## 5. Shared implementation rules

- One owning backend module computes each business fact; M10 maps it and M11 only presents it.
- Every stable resource uses an explicit typed schema rather than generic objects.
- Every page supports loading, empty, known-zero, partial, stale, unknown, error, disconnected, conflict and
  recovery where applicable.
- All lists use server pagination/filter/sort and retain deep-link selection.
- All charts have exact accessible table/text alternatives.
- Current content-free privacy rules apply to API, DOM, URL, browser storage, logs, exports and screenshots.
- No fixture field becomes a production capability.
- Existing user data and unrelated worktree changes are preserved.

## 6. Complete-product acceptance ladder

1. Domain unit/property and isolated SQLite integration.
2. Generated contract/client and real loopback HTTP.
3. Production-server journeys with deterministic IdP/upstream.
4. Cross-page workflows and source/API/DOM reconciliation.
5. Chromium/WebKit, desktop/narrow/zoom, keyboard/accessibility/CSP/privacy.
6. Page/state visual candidates, automated diff and human review.
7. Required real-source cases under explicit authorization.
8. M12 lifecycle/upgrade/rollback when those tasks are accepted.
9. One immutable M01–M12 product-parity candidate accepted by M13-V07.
10. M13-T02/M13-V03 subsequently own independent release-environment reproduction, soak, package identity
    and the final release decision; V07 evidence is an input, not a substitute.

The detailed cross-product IDs, fixtures and visual matrix live in
[FULL_PRODUCT_TEST_PLAN.md](FULL_PRODUCT_TEST_PLAN.md). No task may
claim verification from the Dashboard-only test plan for a non-Dashboard workflow.
