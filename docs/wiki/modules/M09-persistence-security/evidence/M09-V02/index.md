# M09-V02 independent security, backup, and restore verification

- Task: [M09-V02](../../tasks/M09-V02-security-backup-and-restore.md)
- Date: 2026-07-17
- Result: accepted M09-T02 security behavior and M09-T03 backup/restore security behavior

## Independent procedure

The verifier did not use the production validation result as its oracle. It independently read the bundle,
recomputed SHA-256 and manifest HMAC, scanned database bytes for synthetic plaintext, enumerated every
SQLite table/column, converted BLOBs to canonical hex, and compared all logical rows with the restored
database. A second oracle used an unrelated key provider and byte-level database mutation, comparing the
active target before and after every rejected restore.

The M09-T02 adversarial suite separately checked permissions, wrong/missing key, modified ciphertext,
generation races, cache invalidation, key-rotation boundaries, deletion, and 0/1/2/10/100 accounts. The
M09-T03 suite separately used real child-process SIGKILL at every declared migration/restore phase.

## Reproduced results

- independent database hash and HMAC exactly matched the manifest;
- neither plaintext canary occurred in backup database bytes;
- every restored table row, including ciphertext BLOBs and all Phase 2 relation classes, matched the
  independent backup oracle;
- all restored encrypted envelopes authenticated with the external key set;
- unrelated key, changed bytes, hash mismatch, corruption, and incomplete recovery were rejected;
- rejected backups left the prior target logically identical;
- database bundle contained no master-key file;
- combined M09 suite: 39 passed, 0 failed.

## Decision

Accept M09-V02 for M09-R04/R05/R07/R09 within the documented local threat model. This does not accept xAI
remote revocation, physical media erasure, or M09-V01's still-pending assembled M03–M08 transition matrix.
