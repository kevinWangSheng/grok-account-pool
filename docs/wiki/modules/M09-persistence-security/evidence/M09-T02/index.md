# M09-T02 credential encryption and key lifecycle evidence

- Task: [M09-T02](../../tasks/M09-T02-credential-encryption-and-key-lifecycle.md)
- Date: 2026-07-17
- Environment: macOS, Node v24.18.0 crypto and built-in SQLite, isolated temporary directories
- Result: executed; M09-V02 remains coupled to M09-T03 backup/restore verification

## Reviewed boundary

- [local threat model and key source](../../LOCAL_CREDENTIAL_THREAT_MODEL.md)
- [D08 local implementation boundary](../../../M03-account-oauth/D08_IMPLEMENTATION_BOUNDARY.md)

The implementation uses controlled local generation/rotation/deletion rules. It does not claim xAI remote
revocation, server-side refresh-token rotation, physical SSD erasure, or recovery after loss of every key.

## Implementation

- `src/security/key-provider.mjs`: explicit file/in-memory providers, 256-bit generation, exclusive create,
  fsync, current-owner regular-file checks, symlink rejection, mode 0700 directory and 0600 files, versioned
  load and retirement.
- `src/security/credential-vault.mjs`: AES-256-GCM envelopes with account/generation/key-version AAD,
  scoped decryption, bounded zero-filled access cache, optional refresh replacement, logical deletion, and
  atomic whole-vault master-key rotation.
- `src/storage/schema.mjs`: schema v4 separates credential and OAuth ciphertext relations from general records.
- `src/storage/store.mjs`: envelope/reference generation CAS in one SQLite transaction, bounded encrypted
  pages, all-record key rotation plus active-version CAS, deletion, and content-free diagnostics.
- `test/m09-credential-vault.test.mjs`: eleven component/integration cases.

## Verification results

| Case | Result |
|---|---|
| Plaintext exclusion | synthetic access/refresh values absent from SQLite bytes and ciphertext |
| Key protection | separate key directory/file 0700/0600; missing/weak key fails closed |
| Authenticated encryption | wrong key and modified ciphertext rejected without generation mutation |
| Refresh semantics | omitted replacement preserves prior refresh value; explicit replacement advances generation |
| Concurrency | two expected-generation refreshes produce one winner and one typed CAS conflict |
| Cache | expiry-bounded entry invalidates on credential change and deletion |
| Rotation | 10 records rotate atomically; before-key-write, before-DB, and after-DB outcomes recover truthfully |
| Retirement | active/referenced key rejected; unreferenced old key explicitly retired |
| Cardinality | exact 0/1/2/10/100 encrypted accounts without fixed slots |
| Deletion | envelope, opaque reference, and cache removed; physical erasure explicitly not claimed |
| Metadata | generic account rows and diagnostics contain no credential fields or values |

Command: `npm run test:m09` — 26 passed, 0 failed including 15 M09-T01 regression cases.

All keys, envelopes, stores, WAL files, and caches are synthetic and removed from temporary directories.
No retained account credential or real OAuth endpoint is read.

## Conclusion

M09-T02 implements M09-R04/R05/R09 local credential protection, key lifecycle, cache, transaction, and
logical deletion behavior. It is `executed`, not independently accepted: M09-V02 still requires M09-T03
backup/restore and its separate adversarial verifier.
