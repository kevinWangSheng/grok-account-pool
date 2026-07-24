# M07-V03 — Clean source-decision verification

Status: accepted
Module: M07
Requirements: M07-R01, M07-R02, M07-R03, M07-R05, M07-R06, M07-R08
Depends on: M07-E03 executed; one completed E03 private run; tracked E03 evidence packet
Test plan: [DSH-SRC](../../../DASHBOARD_TEST_PLAN.md#real-source-discoverysmoke)

## What to verify

Independently verify that M07-E03 produced exactly one clean run lineage within its authorization boundary,
then decide which observed field candidates are supported, conditional, unsupported or inconclusive.

## Verification procedure

1. Prove the E03 evidence directory contains one run ID, one O_EXCL lock lineage and one completed marker.
2. Recompute all private raw body hashes, byte counts, field paths/types, header shapes and timestamps without
   copying values into tracked output.
3. Reconcile per-route attempt counts with the request budget: one attempt per executed route, no retry, and
   zero or one preflight refresh before route execution.
4. Prove three required GETs executed and the minimal response executed at most once only if its condition
   was satisfied.
5. Re-run dry-run, gates, replay refusal, classification, offline reanalysis and redaction checks.
6. Compare every tracked E03 artifact with the private completed lineage and challenge each field outcome.
7. Confirm no E02 material was read, changed, merged or deleted by E03.

## Required evidence

Independent lineage/correlation report, budget reconciliation, source-decision matrix, redaction report,
commands, cleanup decision and an evidence index under `evidence/M07-V03/`.

## Cleanup and rollback

Do not delete E02 material. Retain E03 private material until the verification decision is recorded; then
record the exact cleanup disposition without copying raw values.

## Result update

On pass, mark M07-E03 accepted, record accepted source decisions in the M07 plan and research capability
matrix, and make M07-T03 ready only if its required fields are accepted. On failure, return M07-E03 to
`in-progress` or mark it blocked with the exact defect. M07-E02/V02 remain historical incident records.

Accepted 2026-07-21. The unique E03 run passed independent lineage, four-route budget, timestamp/hash/bytes/
field-shape, permissions, redaction and E02-isolation checks with no verifier network or credential access.
Billing periods and the subscription label are accepted within provider/account-class scope; billing
history/on-demand numeric leaves, cost ticks and rate-limit limit/remaining headers are conditional under
their explicit unknown-unit/stability/window restrictions. Reset headers and plan-specific exhaustion remain
unverified. M07-T03 is ready to implement only this restricted contract; M13-V06 is not entered. See
[`evidence/M07-V03/index.md`](../evidence/M07-V03/index.md).

## Completion condition

One clean E03 lineage is independently reconciled to its authorization, budget and sanitized evidence, and
every downstream source decision has an explicit accepted restriction or remains unavailable.
