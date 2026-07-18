# M09-V01 evidence — transaction and recovery verification

Result: accepted on 2026-07-17.

- The v4 schema and bounded repositories cover accounts/OAuth, credentials, scheduler decisions and
  admissions, sessions/mappings/recovery, requests/attempts, accounting, migrations, events, and audits.
- Independent and adversarial tests cover semantic idempotency, stale CAS, foreign keys, one writer, lock
  loss, immutable audit, corruption/unsupported schemas, migration and restore recovery.
- Actual SIGKILL suites cover request graph, OAuth refresh, scheduler assignment, session intake, migration
  binding, schema migration, and restore checkpoints.
- M01-V01 then reconciled executable M03–M08 transitions in one assembled v4 application store without
  orphaned requests/attempts or active admissions.
- Final `npm test` passed 229/229 including the M01-V01 load verifier.

This M09-local verifier does not itself claim remote xAI destructive semantics. The later owning M03-V02
real-account verifier accepted D08 without changing this local persistence evidence boundary.
