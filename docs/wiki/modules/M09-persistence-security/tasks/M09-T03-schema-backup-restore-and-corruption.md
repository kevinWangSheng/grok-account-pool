# M09-T03 — Schema migration, backup, restore, and corruption recovery

Status: executed
Module: M09
Requirements: M09-R06, M09-R07, M09-R08
Depends on: M09-T01; M09-T02; accepted durable schemas from M03–M08; reviewed supported-version policy
Verified by: M09-V01, M09-V02

## What to build

Implement version preflight and migrations, consistent backup, validated restore, corruption detection, and
restart-safe recovery for every authoritative Phase 2 state transition.

## Scope

Included: schema preflight/migration, consistent backup, validated restore, corruption detection, and
restart recovery. Excluded: M12 command UX and unsupported downgrade behavior beyond truthful rejection.

## Expected behavior

Supported paths preserve all authoritative state and secrets; unsupported/corrupt/wrong-key/incomplete
inputs fail before replacing active state; interruption resumes or rolls back according to the contract.

## How to verify

Create fixtures for every supported schema and populated state; inject termination/corruption before,
during, and after migration, backup, restore, token rotation, assignment, turn completion, accounting, and
migration transactions. Reject unsupported versions and invalid/wrong-key/incomplete backups without
replacing active state.

## Verification cases

Cover every schema edge, preflight rejection, migration crash point, consistent backup under writes,
manifest/tamper/truncation/wrong-key failure, restore crash point, corruption class, and recovered restart.

## Required evidence

Schema-path matrix, backup manifest/integrity report, restore comparisons, crash/corruption matrix,
permission/secret scans, duration/size measurements, and `evidence/M09-T03/index.md`.

## Cleanup and rollback

Retain the untouched source fixture until validation completes; remove all temporary restored stores,
backups, corrupt copies, locks, keys, and processes.

## Result update

Update M09/M12 operational contracts. Complete when both verifiers accept every supported migration path,
consistent backup/restore, safe rejection, and no invented or leaked state.

## Completion condition

M09-V01 and M09-V02 accept every supported migration path, consistent backup/restore, safe rejection, and
no invented or leaked state.
