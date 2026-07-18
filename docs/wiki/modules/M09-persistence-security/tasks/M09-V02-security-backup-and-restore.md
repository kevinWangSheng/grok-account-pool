# M09-V02 — Security, backup, and restore verification

Status: accepted
Module: M09
Requirements: M09-R04, M09-R05, M09-R07, M09-R09
Depends on: M09-T02 and M09-T03 executed; reviewed threat model and backup policy

## What to verify

Independently inspect credential/key protection, permissions, tamper detection, rotation/interruption,
deletion, backup consistency, restore validation, and secret exclusion from all non-vault surfaces.

## Verification procedure

Use independent synthetic canaries, wrong/missing keys, permission faults, tampered/truncated backups,
interrupted rotation/restore, retained-state comparisons, and filesystem/log/export/evidence scans.

## Verification cases

Cover encryption/tamper, permissions, wrong/missing/rotated keys, every rotation/restore crash point,
removal/deletion, consistent backup under writes, truncation/manifest/corruption, and all leak surfaces.

## Required evidence

Commands, hashes, permission results, retained/restored comparisons, canary scans, redacted findings,
rejected cases, and `evidence/M09-V02/index.md`.

## Cleanup and rollback

Remove keys, backups, restored stores, and canary artifacts.

## Result update

Update M09 plan and Phase 2 security coverage.

## Completion condition

No plaintext canary leaks; rejection/recovery is correct; restore matches the declared consistency contract.
