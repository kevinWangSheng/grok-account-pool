# M10-T04 live, audit, health, and diagnostics report

- Audit queries use stable `(observed_at,audit_id)` ordering, bounded pages, action/target filters, and safe
  payload parsing.
- Durable event replay reads increasing SQLite row cursors before switching to `LiveEventHub`.
- Missing retained cursors return an explicit `retention-gap`; slow consumers receive one terminal
  `subscriber-backlog-overflow` gap from the bounded hub.
- Compatibility keeps API/schema/product/protocol versions and conditional state distinct.
- Health distinguishes healthy/degraded/blocked/unavailable; readiness reports exact safe blocker codes.
- Diagnostics combine only safe lifecycle, compatibility, observability counts/limits, and settings
  revision. The downloadable JSON contains no filesystem path, key, setting value, content, or raw account
  identifier.
