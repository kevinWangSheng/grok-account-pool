# M03-T02 — OAuth, token, and authorization lifecycle

Status: executed
Module: M03
Requirements: M03-R01, M03-R03, M03-R04, M03-R05, M03-R07, M03-R08
Depends on: M03-E01 accepted; M03-T01; M09-T02; M08-T01; accepted D08
Verified by: M03-V02, M13-V04

## What to build

Implement production PKCE authorization/callback, upstream identity deduplication, reauthorization,
access-token caching, per-account refresh coalescing, refresh-token rotation, revocation/invalid states,
profile/capability freshness, and credential/binding cleanup effects.

## Scope

Included: production authorization and token lifecycle behavior. Excluded: encryption mechanics,
scheduling policy, management presentation, and destructive use of the only retained real account.

## Expected behavior

All accepted OAuth/token transitions are atomic, deduplicated, source/freshness-aware, restart-safe, and
secret-safe; failures change only the affected account to a truthful state.

## How to verify

Exercise authorize/deny/state replay/expiry/redirect mismatch, same/different identities, concurrent
refresh, rotated-token commit interruption, rejection/revocation, reauthorization, removal, restart, and
source/freshness degradation. Use mocks for destructive matrix coverage and scoped real accounts for
accepted upstream facts.

## Verification cases

Cover every allowed/disallowed transition, callback attack, concurrent refresh, commit crash point,
identity collision, revoked/expired credential, restart, removal, and conditional real-upstream case.

## Required evidence

State-transition matrix, callback/security tests, concurrent refresh history, crash-point and durable vault
comparison, redacted real/mock results, and `evidence/M03-T02/index.md`.

## Cleanup and rollback

Clear pending states/caches/callback listeners and restore retained real accounts; never revoke the only
retained account for a test.

## Result update

Update M03 decisions and M04/M09 inputs. Complete when M03-V02 accepts all lifecycle, atomicity,
deduplication, truthfulness, recovery, and secret-handling cases.

## Completion condition

M03-V02 accepts all lifecycle, atomicity, deduplication, truthfulness, recovery, and secret-handling cases.
