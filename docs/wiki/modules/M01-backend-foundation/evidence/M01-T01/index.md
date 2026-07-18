# M01-T01 runtime lifecycle and configuration evidence

- Task: [M01-T01](../../tasks/M01-T01-runtime-lifecycle-and-configuration.md)
- Date: 2026-07-17
- Environment: macOS, Node v24.18.0, isolated temporary data directories and child processes
- Result: executed; M01-V01 remains the independent assembled M01 verifier

## Reviewed interface

M01 and M09 now share [writer/schema contract v1](../../../M09-persistence-security/WRITER_SCHEMA_INTERFACE.md).
M01 exclusively creates, monitors, and releases the process writer lease. It only preflights a content-free
schema marker; M09 retains schema creation, migration, database transactions, backup, and recovery.

## Implementation

- `src/runtime/config.mjs`: strict typed defaults/file/environment/override precedence, source attribution,
  path/range/conflict validation, and non-secret summaries.
- `src/runtime/data-directory.mjs`: owner-only data directory and lease file, exclusive cross-process
  acquisition, inode ownership checks, typed lock loss, and old/current/forward schema preflight.
- `src/runtime/lifecycle.mjs`: ordered startup, rollback, readiness, admission, bounded drain, forced request
  cancellation, reverse flush/stop, best-effort shutdown, and lease-last release.
- `src/runtime/routing.mjs`: separate model, auxiliary, health, and management protection/limit profiles.
- `src/runtime/errors.mjs`: typed runtime outcomes and redacted fallback diagnostics.
- `scripts/m01-lock-holder.mjs` and `test/m01-runtime.test.mjs`: real child-process contention and lifecycle
  fault fixtures.

## Verification matrix

| Area | Cases | Result |
|---|---|---|
| Configuration | four-level precedence, sources, relative path, unknown key, malformed file, invalid integer/port, port conflict, schema range | pass |
| Schema | missing, malformed, old, accepted current, unsupported forward | pass with distinct codes |
| Writer | 0700/0600 permissions, same-process conflict, real second process, release/reacquire, missing/replaced lease | pass |
| Startup | dependency order, readiness after schema/modules/lease, injected failure rollback, no stale lease | pass |
| Health | live vs ready vs degraded, dependency not-ready, lease loss | pass |
| Shutdown | admission closes first, completed request drains, deadline request aborts, active set clears, reverse flush/stop, lease last | pass |
| Routes | model/auxiliary vs health/management classifications, separate concurrency/body profiles, unknown rejection | pass |
| Diagnostics | typed safe detail and redacted untyped failure canary | pass |

## Commands and output

- `npm run check`
- `npm run test:m01` — 11 passed, 0 failed
- `npm test`
- `npm run evidence:check`
- `npm run phase1:audit`

## Cleanup and redaction

All state used temporary directories. Child lock holders were terminated and all locks, schema fixtures,
and directories removed. No retained account store, OAuth material, prompt/response content, or external
service was used. Untyped exception messages are replaced by a fixed content-free diagnostic.

## Conclusion

M01-T01 implements every declared reusable runtime/configuration/lifecycle behavior without encoding
unresolved account, quota, scheduling, migration, or storage-domain facts. It is `executed`; M01-V01 cannot
accept the whole M01 module until evidence-gated M01-T02 is executable and assembled.
