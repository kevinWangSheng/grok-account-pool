# M09 writer and schema-version interface

Contract ID: `grok-pool-writer-schema/v1`
Status: reviewed for M01-T01; M09-T01 owns the database implementation and may extend only by versioning

## Ownership boundary

- One data directory has exactly one authoritative writer lease across processes.
- M01 acquires and monitors the lease before starting writable modules, stops admission if lease ownership
  is lost, and releases it only after modules flush and close.
- M09 owns durable database transactions, schema contents, migrations, and recovery. M01 may inspect the
  version marker but never migrates or invents domain tables.
- A pre-existing lease is a typed startup conflict. It is not automatically deleted based only on PID or
  age because PID reuse and a paused writer make that unsafe.

## Lease contract

The data directory and lease file use owner-only permissions. Acquisition is an exclusive create. The
lease record contains only contract version, random instance ID, PID, and acquisition time; it contains no
credentials or account state. Runtime ownership checks compare both the open file and current path identity.
Missing, replaced, unreadable, or malformed ownership becomes unhealthy and not-ready.

## Schema preflight contract

After M01 acquires the writer lease, M09 may initialize a completely absent first-boot store and exposes a
content-free marker with `contractVersion` and a positive integer `schemaVersion`. M01 then accepts
only its configured inclusive version range. Missing, malformed, older, and forward-incompatible markers
fail readiness with distinct typed codes. M01 reports expected/observed integers but no durable record data.

M01-T01 fixtures may create a marker to test lifecycle behavior. Production marker creation, version
advancement, migration, backup, and rollback remain M09-owned.

## Shutdown ordering

M01 stops admission, waits for bounded request drain, cancels remaining request/stream signals, asks modules
to flush and stop in reverse dependency order, and releases the writer lease last. A flush/stop failure is
reported without skipping best-effort closure of later modules.
