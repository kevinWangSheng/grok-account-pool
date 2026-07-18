# M12-V03 — Upgrade, rollback, and complete release-payload verification

Status: draft
Module: M12
Requirements: M12-R01–R16
Depends on: M12-T01–T07 executed; M12-V01/V02 accepted; M13-V05 accepted; immutable complete M01–M12 candidate and every claimed predecessor artifact available

## What to verify

Independently verify that the exact complete release payload installs and operates, that every claimed
predecessor upgrades through compatibility/config/schema migration safely, and that failure or rejection
can recover through the declared package-only or restore-assisted rollback without stale candidate evidence.

## Verification procedure

Rebuild or obtain artifacts from the recorded manifest, verify digests, install each fresh/predecessor
fixture in a new environment, exercise the full packaged CLI/API/UI/client smoke journeys, inject failure at
risk-selected upgrade states, compare version/config/schema/data/key/audit invariants, execute the declared
rollback path, rerun doctor and product journeys, audit evidence/candidate identity, and clean the environment.

## Verification cases

Fresh complete payload; asset/API/event/schema/config version match; every supported predecessor; same-version
repair; too-old/new/corrupt/mismatched target; runtime/OS/client/browser preflight; active work; backup/stage/
switch/migration/restart/validate/commit interruption; rerun/resume; package-only and restore-assisted rollback;
unsupported downgrade rejection; backup/restore; packaged diagnostics; CLI/API/UI/client journeys; privacy;
manifest/evidence freshness; cleanup.

## Required evidence

Independent release/predecessor manifests and digests, build/install commands, environment matrix,
compatibility decisions, upgrade/crash/rollback state matrix, before/after invariants, full packaged smoke
results, doctor/health/readiness output, backup/restore report, security/privacy scan, defects/cleanup, and
`evidence/M12-V03/index.md`.

## Cleanup and rollback

Return every isolated environment to its declared baseline or destroy it, unload services, remove test
artifacts/backups/credentials/profiles/logs, release ports/locks, and retain only sanitized candidate-matched evidence.

## Result update

Update M12 plan, PHASE4_READINESS.md, version/compatibility matrices, MODULES.md, PROGRESS.md, and M13-T02
readiness. Any release-bearing input change invalidates this acceptance and requires a new candidate run.

## Completion condition

Every supported fresh/upgrade/migration/rollback and complete-payload row passes independently for one
immutable M01–M12 candidate with no unresolved M12 defect; otherwise M13-T02 remains blocked and exact
rejection evidence is recorded.

