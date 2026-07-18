# M03-T02 OAuth, token, and authorization lifecycle evidence

- Task: [M03-T02](../../tasks/M03-T02-oauth-token-and-authorization-lifecycle.md)
- Result: `executed` for the local production implementation and controlled provider boundary.
- Independent acceptance: pending M03-V02 and M13-V04.
- External boundary: D04/D08 real multi-account denial, revoke, and server rotation remain unverified.

## Implemented surfaces

- `src/accounts/oauth-lifecycle.mjs`: PKCE S256 authorization, hashed one-use callback state, exact redirect
  binding, encrypted restart-safe verifier/nonce, OIDC signature and claim verification, identity
  deduplication, per-account refresh coalescing, durable refresh recovery, authorization metadata freshness,
  and credential cleanup.
- `src/security/oauth-transaction-envelope.mjs`: AES-256-GCM OAuth transaction envelope with identity and
  key-version AAD.
- `src/storage/schema.mjs` and `src/storage/store.mjs`: schema v4 OAuth transaction, authorization metadata,
  refresh-operation, and atomic callback bundle relations.
- `scripts/m03-refresh-crash.mjs`: actual-process SIGKILL boundaries before and after credential commit.
- `test/m03-oauth-lifecycle.test.mjs`: component, concurrency, attack, restart, rotation, freshness, cleanup,
  cryptographic, rollback, and process-crash cases.

## Verified matrix

| Boundary | Evidence |
|---|---|
| PKCE and callback | S256 challenge, unknown/replayed/expired state, redirect mismatch, denial, and missing code |
| OIDC identity | generated RSA key verifies signature, issuer, audience, authorized party, nonce, subject, expiry, not-before, and issued-at; tamper rejected |
| Deduplication | sequential and concurrent callbacks for one verified identity converge on one account and monotonic credential generations |
| Atomic authorization | account, credential envelope/reference, metadata, and callback consumption commit in one SQLite transaction; late validation fault rolls all back |
| Refresh | concurrent callers share one upstream refresh; optional and rotated refresh tokens follow generation CAS |
| Crash/restart | simulated restart and actual SIGKILL before/after credential commit reconcile from the recorded base generation without inventing token state |
| Key lifecycle | pending OAuth envelopes rotate atomically with credential envelopes and remain usable after old-key retirement |
| Freshness | source/quality/fresh-until retained; failed refresh after expiry marks the observation stale without erasing the last value |
| Cleanup | credential/reference/metadata/cache removed; physical SSD erasure is not claimed |
| Secret safety | raw state, PKCE verifier, nonce, access token, and refresh token are absent from general records and content-free errors |

## Commands and current results

- `node --test test/m03-oauth-lifecycle.test.mjs`: 14/14 pass.
- `node --test test/m09-credential-vault.test.mjs test/m09-maintenance.test.mjs test/m09-maintenance-verifier.test.mjs`: covers shared rotation and backup/restore.
- Full `npm test`, `npm run evidence:check`, and `npm run phase1:audit` must remain green after documentation sync.

## Claims intentionally not made

Controlled-provider results do not prove xAI refresh-token rotation, remote revocation, denial response shape,
or two real upstream identities. The only retained real account is not destructively revoked. M03-V02 stays
pending until D04/D08 fixtures exist and an independent verifier challenges this implementation.
