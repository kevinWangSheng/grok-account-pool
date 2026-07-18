# M09 local credential threat model and key source

Contract ID: `grok-pool-local-credential-security/v1`
Status: reviewed for M09-T02

## Protected assets and boundaries

Refresh tokens, access-token caches, and encrypted credential payloads are sensitive. General account,
event, audit, setting, query, export, evidence, error, and backup metadata must never contain plaintext
credential values. The credential envelope may share the authoritative SQLite transaction boundary, but
only the vault API may decrypt it. The master-key directory is separate from database backup material.

The supported first key source is a generated 256-bit local master-key file in an explicitly configured
key directory. The directory is mode 0700 and each key file is mode 0600, created exclusively, fsynced,
validated as a regular file owned by the current user, and rejected if its size or permissions differ.
Tests may inject an in-memory provider but production does not silently fall back to one.

## Cryptographic contract

- AES-256-GCM with a new 96-bit nonce per envelope.
- AAD binds contract version, account ID, credential generation, and master-key version.
- The authentication tag, nonce, ciphertext, generation, and key version are durable; plaintext is not.
- Every OAuth generation change and its opaque general-table reference commit in one SQLite transaction.
- Master-key rotation re-encrypts all current envelopes and changes the active key version in one database
  transaction. The old key is retained until no envelope references it and explicit retirement occurs.
- Access-token cache entries are Buffers with bounded TTL and are zero-filled on replacement, deletion,
  close, or expiry. JavaScript runtime copies cannot be claimed physically erased.

## Threats covered

- accidental plaintext exposure through SQLite inspection, generic repositories, logs, errors, evidence,
  exports, or database-only backups;
- other local OS users reading owner-only files;
- ciphertext tampering, record swapping, wrong/missing key, stale generation, concurrent writers, and
  interrupted rotation;
- local account removal leaving a decryptable live database record or cache entry.

## Threats not covered

- root, a compromised logged-in user, malware in this process, debugger/core-dump access, or a hostile
  kernel;
- physical SSD remanence after unlink, filesystem snapshots containing both key and database, or remote
  xAI revocation;
- recovery when every copy of a master key is lost. Missing keys fail closed and never trigger deletion or
  replacement of ciphertext.

Database backups must exclude the key directory. A backup including ciphertext is not independently
decryptable without the separately protected matching key set; restore validation is owned by M09-T03.
