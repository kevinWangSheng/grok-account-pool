# M09-T02 — Credential encryption and key lifecycle

Status: executed
Module: M09
Requirements: M09-R04, M09-R05, M09-R09
Depends on: M09-T01; accepted local D08 transaction boundary; reviewed local threat model and supported key source; real destructive D08 comparison remains M03/M13-gated
Verified by: M09-V02

## What to build

Implement the credential vault/repository, authenticated encryption, key creation/loading/rotation,
access-token cache protection, restrictive permissions, safe deletion, and typed wrong/missing-key recovery.

## Scope

Included: credential vault, authenticated encryption, keys, permissions, caches, rotation, and deletion.
Excluded: OAuth behavior, scheduling, generic data repositories, and operator command UX.

## Expected behavior

Verify encrypt/decrypt/tamper detection, ciphertext uniqueness, key and data permissions, wrong/missing or
partially rotated keys, concurrent refresh commits, removal/reauthorization, backups, diagnostics, logs,
memory/error surfaces where testable, and scans proving no plaintext at rest or in generic exports.

## How to verify

Use synthetic canary credentials and temporary keys across normal, concurrent, permission, tamper,
wrong/missing-key, rotation-interruption, backup, deletion, and diagnostic paths.

## Verification cases

Cover encrypt/decrypt, nonce/ciphertext behavior, tamper, wrong/missing/old/new key, restrictive permissions,
concurrent commits, every rotation crash point, removal/reauthorization, backup, logs/errors, and deletion.

## Required evidence

Threat-model decision, cryptographic/format version record, permission matrix, rotation/interruption tests,
filesystem/backup/log scans with synthetic canaries, deletion result, and `evidence/M09-T02/index.md`.

## Cleanup and rollback

Use synthetic tokens and temporary keys only; securely remove test artifacts using the accepted local
deletion behavior.

## Result update

Update M03/M09 credential contracts. Complete when M09-V02 accepts confidentiality, integrity, key
lifecycle, permissions, interruption recovery, and deletion behavior.

## Completion condition

M09-V02 accepts confidentiality, integrity, key lifecycle, permissions, interruption recovery, and deletion.
