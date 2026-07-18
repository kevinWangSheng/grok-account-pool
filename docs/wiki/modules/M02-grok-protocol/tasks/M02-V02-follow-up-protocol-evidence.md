# M02-V02 — Follow-up protocol evidence verification

Status: accepted
Module: M02
Requirements: M02-R02–R05, M02-R08–R10
Depends on: M02-E04 and M02-E05 executed; M13-T01 accepted

## What to verify

Independently challenge the pre-request conversation-correlation result and actual-proxy streaming,
backpressure, cancellation, output-boundary, and cleanup measurements before D01 or D05 can unblock
production work.

## Verification procedure

Reproduce the concurrent/resume/fork identity matrix with separately chosen identities and repeat the
streaming control, 64 MiB resource run, 100-run cancellation sample, malformed/output/tool boundaries, and
cleanup checks. Compare raw local metadata to sanitized evidence without copying content or credentials.

## Verification cases

- Existing-signal and wrapper-injection claims are challenged by timing, concurrency, restart, missing,
  reordered, duplicate, and forged inputs.
- No accepted identity is learned only after account selection and no shared default identity remains.
- Direct/proxy bytes and event order match on supported cases.
- Resource and abort-latency calculations reproduce within the predeclared thresholds.
- Mock, actual-proxy, and real-upstream claims remain separately labelled.
- Contract, compatibility, discovery, readiness, and downstream task updates match the accepted result.

## Required evidence

Verifier report, reproduced commands and metrics, challenged alternatives, sanitized comparison artifacts,
contract/task diffs, redaction result, and `evidence/M02-V02/index.md`.

## Cleanup and rollback

Remove verifier state, captures, processes, ports, generated identities, and exact test sessions; restore
declared real-account state if used.

## Result update

Accept or return each evidence task independently. Update D01/D05 and dependent task readiness only for
the result actually established.

## Completion condition

Each E04/E05 conclusion is independently accepted, explicitly unsupported, or returned to a named blocked
state; no inconclusive result becomes a production default.

## Accepted result

Independently reproduced and accepted on 2026-07-17. E04 is `supported-wrapper` for the declared Grok CLI
0.2.93 launch contract. E05 is `unsupported` for the current proxy because its memory and cancellation
thresholds fail reproducibly. Evidence: [M02-V02](../evidence/M02-V02/index.md).
