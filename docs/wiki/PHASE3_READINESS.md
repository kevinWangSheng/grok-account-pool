# Phase 3 planning and readiness review

Review date: 2026-07-17
Status: implementation and automated acceptance complete; human M11 visual/screen-reader gate pending.

## Decision

Phase 3 is the complete management plane: M10 Management API, M11 Web management UI, and M13 assembled
management-plane verification. M12 local operations remains a later phase because it owns installation,
supervision, upgrade, rollback, and operator CLI rather than browser/API product management.

The Phase 3 scope, requirements, task decomposition, API/UI boundaries, security/privacy rules,
accessibility/browser coverage, fixtures, thresholds, and exit criteria can be planned while Phase 2 runs.
Runtime integration becomes ready only when the exact M01–M09 contract named by a task is reviewed and
executable.

The original M13-T04 → M11-E01 → M10-T01 order was not executable because the harness depended on schema
and architecture inputs produced later. The reviewed M10 v1 contract baseline now supplies the non-runtime
schema input; M11-E01/V02 then supplies the browser architecture before the complete M13-T04 browser harness.

## Readiness groups

| Work group | Planning state | Execution gate | Current state |
|---|---|---|---|
| M10 v1 API/event contract | canonical 1.0.0 / 45 operations | Phase 3 packet review and complete ownership/security boundary | M10-T01–T04 `executed`; M10-V01 `accepted` |
| M11-E01 / M11-V02 UI architecture | executed and independently verified | reviewed contract baseline; current runtime/package/browser inventory | `accepted` |
| M13-T04 management verification harness | executed | accepted M13-T01; reviewed contract baseline; executed M11 architecture fixture | `executed`; assembled automation passed |
| M10-T01 management transport/API foundation | executed | reviewed M01 management route/lifecycle interface; M09 audit/security interface | `executed`; M10-V01 accepted |
| M10-T02 dashboard/account/OAuth APIs | executed | M10-T01; executable M03/M04/M07/M08/M09 contracts | `executed`; M10-V01 accepted |
| M10-T03 request/session/migration/usage APIs | executed | M10-T01; executable M05/M06/M07/M08/M09 contracts | `executed`; M10-V01 accepted |
| M10-T04 settings/backup/diagnostic/live APIs | executed | M10-T01; executable M01/M02/M08/M09 contracts | `executed`; M10-V01 accepted |
| M11-T01 application shell/state/live foundation | executed | M11-E01 accepted; canonical M10 schema; M10-T01 executable for integration | `executed`; automated pass |
| M11-T02 dashboard/account/OAuth UI | executed | M11-T01; M10-T02 executable | `executed`; automated pass |
| M11-T03 request/session/migration/usage UI | executed | M11-T01; M10-T03 executable | `executed`; automated pass |
| M11-T04 settings/backup/diagnostic UI | executed | M11-T01; M10-T04 executable | `executed`; automated pass |
| M10-V01 / M11-V01 | verification executed | owning implementation tasks executed; accepted fixtures/contracts | M10-V01 accepted; M11-V01 human-gated |
| M13-V05 phase acceptance | automated execution complete | complete M10/M11 packet and assembled Phase 2 backend | `in-progress`; human M11 gate pending |

## Planning verification result

- Every M10/M11 requirement has an owning implementation or evidence task and independent verifier.
- Every required user-visible area maps from M11 to M10 and from M10 to an M01–M09 owner.
- API versioning, typed errors, query consistency, pagination, idempotency, protection, audit, redaction,
  backup/restore, live delivery, browser states, accessibility, responsive behavior, and performance have
  explicit verification coverage.
- Arbitrary account count remains a product requirement; 0/1/2/10/100 and large fixtures are tests, not
  limits.
- M11-E01 executed and M11-V02 verified the architecture candidate in Chromium and WebKit; the owner
  accepted the architecture on 2026-07-17.
- M13-T04 executed its deterministic contract, protection, pagination, restore, event, privacy, visual,
  threshold, browser, accessibility, and cleanup self-tests. This does not accept M10/M11 product behavior.
- M13-V05 separately executed the real assembled M01-M11 large fixture: 1,000 accounts, 10,000 requests,
  1,000 sessions, and 10,000 events with complete request/session cursor traversal, bounded DOM/pages,
  5.0105 ms request-list p95, and replay-overflow reconciliation to `live` within two seconds.

## Current acceptance gate

All automated prerequisites have executed against the accepted assembled backend. The remaining real gate
is the human review recorded in M11-V01: visual judgment at desktop/narrow layouts plus critical-flow
screen-reader usability. Phase 3 remains unaccepted until that judgment is explicitly recorded.
