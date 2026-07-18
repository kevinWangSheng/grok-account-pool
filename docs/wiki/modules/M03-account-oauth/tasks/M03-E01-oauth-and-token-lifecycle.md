# M03-E01 — OAuth and token lifecycle matrix

Status: accepted
Module: M03
Requirements: M03-R01, M03-R03, M03-R04, M03-R05, M03-R07, M03-R08
Depends on: M13-T01 evidence rules; isolated credential fixture; testing/REAL_ACCOUNT_TEST_POLICY.md
Verified by: M13-V01
Evidence harness: [accepted M13-T01 evidence](../../M13-testing-release/evidence/M13-T01/index.md)

## Question

What observable OAuth, account-identity, access-token, refresh-token rotation, revocation, and recovery
behavior must the production account lifecycle support?

## Execution procedure

1. Run first authorization, denied authorization, expired/unknown/replayed callback state, and duplicate
   callback cases.
2. Reauthorize the same upstream identity and verify deduplication signals.
3. Trigger access-token refresh and record token expiry and rotation metadata without recording tokens.
4. Trigger concurrent refresh requests and determine whether upstream rotation requires serialization.
5. Test rejected/revoked refresh behavior with a dedicated disposable account or controlled fixture.
6. Interrupt persistence at each modeled rotation boundary using a mock token endpoint.
7. Observe plan/profile/capability fields, their source, and freshness.

## Verification cases

- PKCE/state failures cannot add or mutate an account.
- Reauthorization maps to one stable account identity.
- Concurrent refresh cannot leave two writers with conflicting accepted credentials.
- Rotation interruption has a recoverable durable outcome.
- Revocation produces a typed authorization state and removes scheduler eligibility.
- No credential value appears in logs or checked-in evidence.

## Outcome rules

Supported or conditional results require a complete transition table. Unsupported identifies an upstream
lifecycle guarantee the product cannot provide. Inconclusive names the unobserved transition.

## Required evidence

Redacted transition matrix, mock failure-injection results, real-upstream metadata report, concurrency
result, and `evidence/M03-E01/index.md`.

## Cleanup and rollback

Revoke disposable credentials, close pending callbacks, clear token caches and raw captures, and confirm
the retained test account can still authorize before ending the run.

## Result update

Update M03 account/authorization state model and M09 token-rotation transaction requirements; create the
account lifecycle implementation and verification tasks.

## Completion condition

The accepted matrix covers every named lifecycle and interruption case without retaining credential data.
