# M07-V02 evidence — Grok billing source-decision verification

- Date: 2026-07-21
- Decision: **REJECTED again after fresh independent re-verification; verification remains in progress**
- Scope: M07-E02 source-field decisions only; no collector, API, UI, Dashboard, or M13-V06 acceptance
- Network and credential access during verification: none
- Upstream requests during verification: zero

## Fresh re-verification result

The offline repair made the four 03:55Z `raw/*.json` wrappers, the regenerated local sanitized draft, and
the tracked M07-E02 matrix agree on status, body hash, byte count, and normalized field-path/type sets. That
repair does not establish a unique retained-source lineage. The separately retained 03:53Z
`*.attempt1.json` capture set correlates exactly to `sanitized-bundle.json` for all four routes, including
status, body hash, byte count, and original observation timestamp. For `responses-minimal`, that original
attempt/bundle lineage has a different body hash and byte count from the 03:55Z raw-wrapper lineage. The
three GET bodies agree across the two lineages.

The tracked matrix mixes lineage attributes: its route observation timestamps remain the 03:53Z original
attempt timestamps, while its repaired body hash, byte count, and field set come from the 03:55Z raw
wrappers. The retained budget representations also disagree: the 03:53Z sanitized bundle and tracked budget
record one credential refresh, while the current reanalysis-local budget records zero. Consequently the
tracked claim that exactly four upstream requests produced the accepted evidence is not presently provable;
the evidence permits, but does not prove, a second live run. This report does not infer a cause.

Because the retained evidence contains two contradictory `responses-minimal` source bodies, the verifier
cannot choose one as authoritative or accept downstream source decisions. No new upstream request is
authorized to resolve the defect. M07-E02 and M07-V02 remain `in-progress`; M07-T03 remains `draft`; no
module-plan, research-matrix, or M13-V06 acceptance update was made.

## First verification result (preserved history)

The evidence packet cannot be accepted because one tracked sanitized artifact does not correlate to its
retained source. The three GET route observations independently reproduce their tracked status, body hash,
byte count, field-path/type set, period shape, and relevant numeric constraints. The retained
`responses-minimal` observation independently agrees with the local offline reanalysis, but the tracked
M07-E02 field matrix has a different body hash and byte count and omits seven response-output structure
paths. This is an evidence-lineage defect, not a source-capability contradiction.

The live request budget remains valid: four authorized requests were recorded, one per planned route, with
one credential refresh and zero retry requests. Dry-run, deterministic error classification, local
redaction, M07 tests, and repository evidence scanning all pass.

## Artifacts

- [`source-decision-matrix.json`](source-decision-matrix.json): every proposed source field classified with
  its downstream restriction; the classifications are not incorporated into the accepted module plan while
  this verifier is rejected.
- [`independent-comparison.json`](independent-comparison.json): route correlation, period, budget,
  classification, permission, and redaction results without raw values.
- [`verification-report.json`](verification-report.json): machine-readable rejection decision.
- [`commands.txt`](commands.txt): commands and observed pass/fail counts.
- [`cleanup-decision.md`](cleanup-decision.md): exact retention decision; no raw deletion was performed.

## Current exact defect and required repair

Reconcile the duplicate retained-source lineages without a new upstream request. The producer must provide
an auditable derivation showing which existing `responses-minimal` capture came from the authorized request,
keep both private lineages available for independent review, and regenerate every tracked status/hash/bytes/
field/timestamp attribution from the one uniquely identified source. The original attempt/bundle body and
the repaired raw-wrapper body must not both be described as the retained source for the same request budget.

The local request-budget representation must also preserve the original refresh count or explicitly prove
why it is a reanalysis-only counter rather than a live-capture counter. A fresh independent M07-V02 run must
repeat all four source correlations after reconciliation.

### First rejection defect (preserved history)

Regenerate the tracked M07-E02 sanitized matrix from the retained capture using the offline reanalysis path.
For `responses-minimal`, the regenerated tracked route must match the independently recomputed hash, byte
count, and full field-path/type set. The seven currently omitted structure paths are:

- `output[].content`
- `output[].content[]`
- `output[].content[].annotations`
- `output[].content[].logprobs`
- `output[].content[].text`
- `output[].content[].type`
- `output[].role`

The repair must make no upstream request and must not copy response values, identity, credentials, or
private storage locations into tracked evidence. After repair, a fresh independent M07-V02 run must repeat
all comparisons; this rejection does not authorize self-acceptance.

## Current state update

- M07-V02: `in-progress`, rejected again after fresh independent re-verification.
- M07-E02: `in-progress` with contradictory retained-source lineages for `responses-minimal`.
- M07-T03: remains `draft`.
- M07 PLAN accepted decisions and the research capability matrix: unchanged.
- M13-V06 product acceptance: not entered.
