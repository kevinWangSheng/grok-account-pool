# M08-T05 — Investigation query completeness

Status: ready
Module: M08
Requirements: M08-R01, M08-R02, M08-R03, M08-R04, M08-R05, M08-R06, M08-R07, M08-R08
Depends on: M08-V01 accepted (covers executed M08-T01/T02); M05/M06 event ownership contracts
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Complete the durable query projections needed to investigate a request across request, attempt, session,
migration, account, usage and audit records without reconstructing causality from unstructured event text.

## Scope

- Add stable correlation identifiers, typed outcome/reason fields, timestamps, source quality and bounded
  cursor/filter semantics to the existing observability projections.
- Support direct traversal in both directions where ownership permits: request to attempts/session/migration/
  account/usage/audit and those resources back to related requests.
- Preserve retention, redaction and signed-cursor guarantees from M08-T01/T02.
- Do not add UI or duplicate M05/M06 state-transition ownership.

## Expected behavior

- A completed, failed, cancelled, retried or migrated request has one coherent typed causal timeline.
- Missing or retained-away related data is represented as unavailable with reason and retention boundary,
  never as an empty successful relation.
- Filters compose deterministically across time, state, route class, model, account pseudonym, session and
  migration state; pagination is stable under concurrent ingestion.
- Secrets, raw OAuth material and unredacted prompts/responses never enter projections or exported evidence.

## How to verify

- Unit: projection reducers, filter combinations, cursor stability, retention boundaries and redaction.
- Integration: deterministic causal fixtures spanning M05/M06/M07/M09 events and concurrent ingestion.
- Runtime: query the assembled loopback management surface through the public M10 boundary.
- Performance: bounded response time and memory for the accepted scale fixture.

## Verification cases

- Success, upstream failure, timeout, cancellation, retry and incomplete stream.
- Sticky continuation, cooldown migration, invalid-grant reauthorization and removal/re-addition.
- Orphan/corrupt/missing relation, expired cursor, concurrent insert and retention cutoff.
- Zero/one/many attempts and zero/one/many migrations without duplicated request counts.
- Credential, email, prompt and response canaries are absent from storage, API, logs and evidence.

## Required evidence

Fixture catalog, correlation graph assertions, filter/cursor matrix, retention/redaction results, scale result,
commands, sanitized example projections and `evidence/M08-T05/index.md`.

## Cleanup and rollback

Remove isolated event stores and canary fixtures, stop child services and confirm no secret-bearing artifact
was copied into repository evidence. Schema rollback must retain compatibility with the last accepted reader.

## Result update

Record accepted projection fields and limits in M08 PLAN; unblock M10-T08 and link M13-V07 evidence.

## Completion condition

Every declared causal fixture can be traversed and filtered deterministically through typed, redacted,
retention-aware projections, including explicit partial-data behavior and accepted scale limits.
