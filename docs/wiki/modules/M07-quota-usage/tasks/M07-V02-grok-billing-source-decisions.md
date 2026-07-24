# M07-V02 — Grok billing source-decision verification

Status: in-progress
Module: M07
Requirements: M07-R01, M07-R02, M07-R03, M07-R05, M07-R06, M07-R08
Depends on: M07-E02 executed; retained private raw captures; sanitized field, budget, classification and redaction evidence
Test plan: [DSH-SRC](../../../DASHBOARD_TEST_PLAN.md#real-source-discoverysmoke)

## What to verify

Independently decide which observed Grok CLI OAuth billing, period, plan, usage, cost and rate-limit facts are
supported, conditional, unsupported or inconclusive. This verifier accepts only the discovery decisions; it
does not accept the later collector, API, UI or complete Dashboard product.

## Verification procedure

1. Re-run dry-run and offline classification tests and prove zero upstream/credential access.
2. Inspect the retained mode-0600 raw captures locally without copying values into tracked output.
3. Recompute body hashes, field paths/types, period shape/order, header names/shapes and request-budget totals.
4. Compare those independent results with the sanitized field matrix and research-hypothesis outcomes.
5. Challenge 204/401/403/404/429/5xx/timeout/malformed classifications with deterministic local cases.
6. Scan tracked evidence for credentials, OAuth material, identity, email, content and forbidden paths.
7. Record each proposed downstream field as accepted-supported, accepted-conditional, rejected-unsupported
   or inconclusive, including the exact restriction that M07-T03 must preserve.

No new real-account request is authorized by this verifier.

## Required evidence

Independent hash/shape comparison, source-decision matrix, deterministic classification results, request-budget
review, redaction result, commands, cleanup/retention decision and `evidence/M07-V02/index.md`.

## Cleanup and rollback

Keep the private raw captures only through this verification. After the decision is recorded, delete them
according to the evidence cleanup ledger; retain only sanitized tracked evidence. Do not mutate the account or
issue compensating upstream calls.

## Result update

On pass, mark M07-E02 accepted, record accepted source decisions in M07 PLAN and the research capability
matrix, and make M07-T03 ready. On failure, return M07-E02 to `in-progress` or `blocked` with exact defects.

Verification attempt 2026-07-21: rejected. The retained private capture and independently regenerated local
sanitized result agree for all four routes, but the tracked `M07-E02/field-matrix.json` carries a different
body hash, byte count, and incomplete field-path/type set for `responses-minimal`. The three GET routes,
request budget, deterministic classification, local redaction scan, M07 tests, and repository evidence scan
passed. M07-E02 returned to `in-progress`; M07-T03 remains `draft`. See
[`evidence/M07-V02/index.md`](../evidence/M07-V02/index.md). No accepted decision was written to the module
plan or research capability matrix.

Fresh independent verification after the offline repair, 2026-07-21: rejected again. The repaired 03:55Z
raw wrappers, local draft and tracked matrix now agree across all four routes, but the retained 03:53Z
original attempt-capture set independently correlates to the retained sanitized bundle and conflicts with
the repaired `responses-minimal` raw wrapper on body hash and byte count. The three GET bodies agree across
both lineages. The tracked matrix combines 03:53Z observation timestamps with 03:55Z repaired body
metadata; the original bundle/tracked budget records one refresh while the reanalysis-local budget records
zero. Therefore the four-upstream-request provenance is not currently provable. M07-E02 and M07-V02 remain
`in-progress`; M07-T03 remains `draft`; no accepted module-plan, research-matrix or M13-V06 decision was
written. See [`evidence/M07-V02/index.md`](../evidence/M07-V02/index.md).

## Completion condition

Every proposed source field has an independently reproduced decision, the request budget and redaction pass,
and M07-T03 can consume the resulting contract without depending on M13-V06 to accept its own prerequisite.
