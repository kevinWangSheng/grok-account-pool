# M07-E03 — Clean Grok billing source capture

Status: accepted
Module: M07
Requirements: M07-R01, M07-R02, M07-R03, M07-R05, M07-R06, M07-R08
Depends on: M07-E01 accepted; M07-E02/V02 provenance incident preserved; current repository credential refresh path; explicit user authorization
Verified by: M07-V03
Test plan: [DSH-SRC](../../../DASHBOARD_TEST_PLAN.md#real-source-discoverysmoke)

Authorization recorded verbatim on 2026-07-21:

> 授权

This is the user's explicit agreement to the immediately preceding orchestration proposal to perform one
new, clean, read-only Grok CLI OAuth source capture. It does not retroactively resolve or accept M07-E02,
and it authorizes only the bounded E03 execution below.

## Question

Can one fresh process produce a unique, internally correlated billing/user/rate-limit source lineage whose
attempts, request budget, raw captures, sanitized artifacts and completion marker all share one run ID?

## Fixed safety boundary

- Select one active CLI OAuth subscription account through the repository credential abstraction. Do not
  copy account identity, pseudonym, token, email or credential path into console or tracked evidence.
- Before any provider route, credential preflight may perform at most one refresh. After route execution
  begins there is no refresh and no route retry.
- Each route has exactly one allowed attempt: GET `/billing?format=credits`, GET `/billing`, and GET
  `/user?include=subscription`.
- Only if those GETs provide no allowlisted rate-limit observation, one minimal POST `/responses` is
  allowed with `store=false`, `max_output_tokens=16` and no personal data.
- No repeated sampling, other endpoint, second account, exhaustion attempt, billing/account mutation,
  credential mutation beyond the one preflight refresh, or compensating call is authorized.
- Live execution requires both `--live` and
  `M07_E03_LIVE_ACK=I-AUTHORIZE-CLEAN-READONLY-PROBE-2026-07-21`.
- E03 private evidence is isolated below ignored `.local/evidence/M07-E03/`. The directory must be absent
  or empty before the first live claim. An O_EXCL lock, unique run ID and completed marker make every later
  live invocation fail before credential or network access.
- M07-E03 must never read, modify, merge or delete M07-E02 private material.

## Execution deliverable

Implement `scripts/m07-e03-clean-billing-discovery.mjs` with default dry-run, deterministic offline
classification, the one-shot live guard, one-process budget accounting, raw mode-0600 captures, sanitized
field/type/hash metadata, redaction, completion marker and offline single-lineage reanalysis.

## Offline readiness checks

- Dry-run reports zero upstream requests and accesses no credential.
- Both live gates are required.
- Existing non-empty evidence directory and replay are refused by the same O_EXCL claim path before
  credential/network access.
- 204, 401, 403, 404, 429, 5xx, malformed JSON, timeout and network error are deterministic offline cases.
- A synthetic single-lineage fixture reanalyzes to matching run ID, status, hash, bytes and field paths;
  sanitized output contains no body, identity, credential path or authorization material.
- E03 private evidence is absent from all E02 paths.

## Live procedure

1. Re-run every offline readiness check.
2. Confirm `.local/evidence/M07-E03/` is absent or empty and print the exact plan of three required GETs plus
   at most one conditional minimal response.
3. Invoke the live command exactly once. Do not retry the command after any gate, credential or upstream
   failure.
4. The process claims its directory and O_EXCL lock before opening the store or credential vault.
5. Perform credential preflight, with zero or one refresh, before the first provider route.
6. Send each planned route at most once; record raw private capture and sanitized observation from the same
   in-process result.
7. Write the completed marker only after budget, correlation and redaction pass.
8. Produce tracked E03 evidence without raw body, identity, token, email or credential-path values.

## Outcome rules

- Field-level `supported`, `conditional`, `unsupported` and `inconclusive` retain the definitions in
  M07-E02, but remain producer candidates until M07-V03 accepts them.
- Any missing completion marker, run-ID mismatch, route attempt count over one, unexpected refresh, hash/
  byte mismatch, redaction finding or second lineage fails verification.
- Any gate, credential or upstream anomaly stops execution. The live command is not rerun.

## Required evidence after live execution

`index.md`, `field-matrix.json`, `request-budget.json`, `classification-matrix.json`,
`redaction-report.json`, `commands.txt`, `verification-report.json`, plus private run/lock/completion/raw
artifacts retained for M07-V03.

## Cleanup and rollback

Do not delete E02 or E03 private material in this task. E03 is read-only upstream except for the permitted
credential refresh and minimal non-stored response. M07-V03 owns the post-verification E03 cleanup decision.

## Result update

After one live process completes, mark M07-E03 `executed`, M07-V03 `ready`, and leave M07-T03 `draft`.
Only M07-V03 may verify or accept source decisions. M07-E02/V02 remain an in-progress incident.

Execution and independent acceptance, 2026-07-21: run
`df359635-3cd0-4596-83c2-f79a01ab2880` produced one lock/run/completed lineage with exactly four route
attempts, zero preflight refreshes and zero retries. M07-V03 independently reproduced 4/4
run-ID/status/timestamp/hash/bytes/field-shape correlations, budget, permissions, redaction and E02 isolation.
The accepted restrictions are recorded in
[`evidence/M07-V03/source-decision-matrix.json`](../evidence/M07-V03/source-decision-matrix.json). Private
E03 material was retained; M07-E02/V02 remains `in-progress` incident history.

## Completion condition

The offline protocol passes and, after the separately authorized live step, exactly one completed E03 run
exists with one internally correlated lineage and no privacy or budget violation.
