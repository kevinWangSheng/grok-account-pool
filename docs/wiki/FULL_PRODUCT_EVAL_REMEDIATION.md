# Full-product parity planning eval remediation

Status: documentation corrections complete; implementation and product verification not started
Date: 2026-07-19
Input: independent eval containing EVAL-B01–B03, EVAL-M01–M05 and EVAL-N01–N08

## Purpose

This record closes every finding from the independent planning eval without claiming that the planned product,
tests, browser journeys, real-account probes or operational workflows have executed.

## Finding disposition

| Finding | Disposition | Normative correction |
|---|---|---|
| EVAL-B01 | corrected | M13-V07 now depends on parity tasks `executed` with evidence and explicitly owns their verification/acceptance update; it no longer requires its own subjects to be verified first. |
| EVAL-B02 | corrected | EXECUTION defines explicit non-implicit status propagation; M04-T03 depends on accepted M04-V01, while M13-T05/T06 name the actual executed harness inputs and explain the remaining verifier boundary. |
| EVAL-B03 | corrected | FULL_PRODUCT_EXECUTION_PACKET, M10 PLAN, MODULES and PROGRESS all record M10-T06 as `ready`; M10-T05/T07–T09 remain `draft`. |
| EVAL-M01 | corrected | M08-T04 explicitly reuses M08-T03 request denominator, terminal error/null rule, nearest-rank percentiles, UTC half-open buckets and active-session TTL semantics, with overlap reconciliation. |
| EVAL-M02 | corrected | M10-T04 owns SSE transport/order/resume/gap/backpressure/reconciliation; M10-T05/T08/T09 own only typed resource payload/invalidation extensions for their surfaces. |
| EVAL-M03 | corrected | M13-V07 owns product-parity and IA/visual acceptance; M13-V03 now depends on V07 and exclusively owns independent release environment, package identity, soak and release judgment. |
| EVAL-M04 | corrected | All M11-T06–T09 tasks depend on matching M10 tasks executed with generated-client checks; the execution packet explains why V07 jointly verifies the pairs and prevents a cycle. |
| EVAL-M05 | corrected | M08-T04, M10-T06/T07 and M11-T06/T07 now include explicit Expected behavior and How to verify sections with command/procedure contracts. |
| EVAL-N01 | corrected | EXECUTION template uses `draft`; M07-E02 uses the single status `draft` and records real-account authorization as a separate readiness gate. |
| EVAL-N02 | corrected | Full-product gates are namespaced `FP-G0`–`FP-G8`; Dashboard gates are explicitly `DSH-G0`–`DSH-G7`; compact in-document labels are scoped aliases only. |
| EVAL-N03 | corrected | REDESIGN_V3_CODEXLB and M11 PRODUCT_DESIGN identify their IA as historical/superseded and link the current parity IA owner. |
| EVAL-N04 | corrected | Parity audit now records five current primary navigation pills and Audit as a direct/status-linked route, not a sixth pill. |
| EVAL-N05 | corrected | Language/i18n is explicitly conditional on a future accepted localization requirement and excluded from the current tranche; no nonfunctional switch is allowed. |
| EVAL-N06 | corrected | PROGRESS contains an explicit 20-row parity Task status table rather than only compressed module notation. |
| EVAL-N07 | corrected | Future commands use the distinct `verify:full-product:*` namespace rather than names resembling existing `web:test:product`. |
| EVAL-N08 | corrected | PROGRESS records the unaccepted spike/second entry, component-stack transition and five unreferenced legacy page files without treating them as completed parity work. |

## Contradiction reconciliation

1. Test-count language is now exact: Dashboard has 76 unique `DSH-*` IDs; full product has 72 unique
   `PRD-*` IDs, comprising 68 nonvisual cases plus four `PRD-VIS-*` controls.
2. M10-T06 is consistently `ready` in its task, packet, module PLAN, MODULES and PROGRESS.
3. M13-V07 consumes executed parity tasks and verifies them; the self-dependency is removed.
4. Ready-task dependency lines now name actual accepted verifier or executed harness states.
5. Current navigation is documented as five pills plus directly addressable Audit.
6. Old IA documents carry explicit historical/superseded notices.
7. Dashboard and full-product gate namespaces are distinct.
8. The Task template and M07-E02 use only statuses from the defined state machine.

## Additional dependency correction

The review exposed a related cycle after B01 was removed: M10-T08/T09 could not require M08-T05/M04-T03
accepted when all were verified by M13-V07. Their dependencies now require the upstream task executed with
its declared checks passing; V07 jointly verifies the complete domain → M10 → M11 chains. M10-T07 follows
the same explicit rule for M08-T04.

## Documentation verification

The correction pass performed only static documentation checks:

- `git diff --check -- docs/wiki`: passed;
- required task headings: 13/13 supplemental Tasks passed;
- relative links: 29 affected normative files passed;
- full-product IDs: 72 unique;
- Dashboard IDs: 76 unique.

No unit, integration, E2E, browser, visual, real-account, operational or release test was run. These static
results prove planning-document consistency only, not product readiness or implementation completion.
