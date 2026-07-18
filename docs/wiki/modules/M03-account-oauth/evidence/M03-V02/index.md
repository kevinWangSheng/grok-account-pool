# M03-V02 evidence — OAuth and token lifecycle

Result: accepted on 2026-07-18.

## Verification

- `npm run test:m03`: 27/27 focused account/OAuth cases passed.
- Disposable account pre-revocation refresh: 200 with observed server refresh-token rotation.
- Remote refresh-token revocation: 200.
- Reuse after revocation: 400 `invalid_grant`.
- Browser reauthorization: same identity deduplicated, account count remained two, revoked credential was
  replaced.
- Post-reauthorization refresh: 200 with another observed server rotation.
- Evidence and logs contain no credential values, authorization codes, emails, or raw account identifiers.

The independent controlled suites cover callback misuse, PKCE/OIDC validation, identity deduplication,
refresh coalescing, transaction rollback, two SIGKILL boundaries, metadata freshness, key rotation, cache
invalidation, and cleanup. The real D08 run supplies the production revoke/reject/reauthorize comparison.
