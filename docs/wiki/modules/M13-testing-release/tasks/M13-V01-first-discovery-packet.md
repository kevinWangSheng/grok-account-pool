# M13-V01 — First protocol and behavior discovery packet

Status: accepted
Module: M13
Requirements: M13-R01, M13-R02, M13-R03, M13-R04, M13-R05, M13-R06
Depends on: M13-T01; M02-E01; M02-E02; M02-E03; M03-E01; M05-E01; M06-E01; M07-E01

## What to verify

Independently verify that the first discovery tasks answered their declared questions, used the required
fixtures and versions, protected credentials/content, and produced conclusions strong enough to update
module requirements and unblock implementation planning.

## Scope

This packet verifies evidence and conclusions. It does not accept future implementation behavior or the
complete product.

## Verification procedure

1. Run requirement-coverage and evidence-bundle checks.
2. Reproduce at least one supported, conditional, unsupported, and failure-injection conclusion from each
   applicable matrix.
3. Compare raw local capture metadata with redacted checked evidence without copying secret values.
4. Challenge identity, ownership, replay, quota, and token-lifecycle conclusions with an alternative
   explanation and confirm the evidence distinguishes it.
5. Confirm every accepted conclusion is written back to its module plan and every affected downstream task
   is created, updated, blocked, or superseded.

## Verification cases

- Declared supported CLI versions and flows were actually exercised.
- Concurrent conversations and cross-account cases use the required fixtures.
- Output boundaries and tool/side-effect cases are not inferred from text-only success.
- Real-upstream and mock evidence are clearly distinguished.
- Inconclusive cells remain unresolved and do not unblock dependent implementation.
- No checked evidence contains tokens, authorization codes, prompt bodies, or response bodies by default.

## Required evidence

Verifier report, reproduced command output, coverage report, redaction report, challenged conclusions and
resolutions, module-plan diffs, and `evidence/M13-V01/index.md`.

## Cleanup and rollback

Delete verifier temporary state and raw comparison extracts. Preserve only sanitized reports.

## Result update

Mark each dependency verified or return it to in-progress/blocked. Update MODULES.md and PROGRESS.md only
for results actually verified and accepted.

## Completion condition

Every first-packet task is verified or explicitly blocked/inconclusive, requirement updates are traceable,
and no downstream task is unblocked by unsupported evidence.

## Accepted result

Executed 2026-07-17. M02-E03 and M07-E01 were accepted. M02-E01, M02-E02, M03-E01, M05-E01, and M06-E01
were explicitly blocked on evidence named in the verifier report; their downstream gates remain closed.
Evidence: [M13-V01](../evidence/M13-V01/index.md).
