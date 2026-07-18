# M13-T04 reusable fixture and fault catalog

Status: simulated harness catalog self-tested; product execution pending M10/M11 and M13-V05.

- Counts: 0, 1, 2, 10, 100, and 1,000 accounts; large resources are 10,000 requests, 1,000 sessions, and
  10,000 events.
- Account states: pending authorization, active, disabled, draining, cooldown, circuit-open, exhausted,
  authorization-invalid, removed, and recovery-probe.
- Data quality: authoritative, derived, estimated, unknown, fresh, stale, missing, delayed, contradictory,
  and conditional.
- Request/session faults: empty/single/multi-page, concurrent write, retry, cancellation, partial output,
  tool side-effect, migration success/failure/interruption, orphan/corrupt reference, retention deletion, and
  restart recovery.
- API faults: validation, unprotected request, forbidden origin, not found, conflict, stale precondition,
  rate/queue limit, dependency unavailable, degraded, timeout, typed internal error, and schema/version drift.
- Mutation controls: origin, request token, body limit, precondition, idempotency, and audit correlation.
- Cursor/retention: valid/tampered cursor, stable snapshot, concurrent insertion, and retention change.
- Restore: preflight, expiry, tamper, replay, scoped effect, conflict, interruption, and recovery.
- Live: ordered, duplicate, resume, gap, slow consumer, bounded backlog, overflow, snapshot reconcile,
  shutdown, and version mismatch.
- Browser/input declarations: Chromium, WebKit, desktop, narrow, 200% zoom, keyboard, pointer, and reduced
  motion. This catalog does not claim those workflows were executed by this Node self-test.
- Security channels: API, browser storage, DOM, URL/history, console, network metadata, screenshot, export,
  diagnostic, log, error, and evidence.
- Cleanup resources: processes, sockets, browser contexts/profiles, stores, keys, accounts, sessions,
  downloads, backups, screenshots, and temporary paths.

The exported `phase3FixtureCatalog` is an executable inventory. Its self-test challenges representative
required members and preserves `fixtureKind: simulated`.
