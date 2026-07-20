# M13-V03 — Final release-acceptance review

Status: draft
Module: M13
Phase: Phase 4
Requirements: M13-R07, M13-R08, M13-R09
Depends on: M13-T02 executed; M13-V07 accepted; complete accepted M01–M12 requirement evidence; immutable candidate artifacts and independent release environment

## What to verify

Independently challenge the final release packet, thresholds, compatibility claims, soak results,
security/privacy evidence, install/service/crash evidence, upgrade/rollback rehearsal, candidate identity,
and complete product journeys.

M13-V07 owns complete management-product parity, source/API/DOM reconciliation and the IA/visual decision.
M13-V03 consumes that accepted result and exclusively owns independent release-environment reproduction,
distributable-package identity, soak, final upgrade/rollback rehearsal and the release decision.

## Verification procedure

1. Recompute requirement coverage from repository truth.
2. Recompute candidate digests/version identities and reject stale or mixed-candidate evidence.
3. Re-run a risk-selected sample from every test level and supported environment.
4. Reproduce install, service supervision, crash recovery, log rotation, backup/restore, and diagnostics on
   a fresh independent environment.
5. Verify soak thresholds were declared before execution and were not weakened after failure.
6. Restore a fresh environment from release backup, upgrade it, exercise complete client/API/UI/CLI
   journeys, and roll it back.
7. Review automated evidence, human UI/security review, and unresolved defects against the release gate.

## Verification cases

- Missing, stale, inconclusive, or version-mismatched evidence blocks release.
- Mixed-candidate artifacts or a release-bearing input change block release until the new candidate runs.
- Soak and operational thresholds are reproducible.
- Backup, upgrade, restore, and rollback preserve accepted invariants.
- Human UI/security review is recorded separately from automated checks.

## Required evidence

Independent coverage and candidate-identity reports, rerun output, install/service/crash/log/diagnostic and
upgrade/rollback/backup/restore rehearsals, human UI/security review, defect disposition, final gate
decision, and `evidence/M13-V03/index.md`.

## Cleanup and rollback

Destroy the independent release environment and its test credentials after sanitized evidence is retained.

## Result update

Record accept or reject without changing failed requirements or thresholds.

## Completion condition

The independent gate confirms every accepted release condition from current repository and runtime evidence.
