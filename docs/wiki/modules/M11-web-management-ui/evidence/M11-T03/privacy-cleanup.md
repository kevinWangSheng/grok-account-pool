# Privacy and cleanup

- Request/session/migration records contain opaque handles, state, timing, units, reason codes, and output
  boundaries only; prompt, response, tool arguments/results, raw identities, and credential material are absent.
- Export is described and tested as content-free JSONL; fixture mutation results contain only operation and
  audit handles.
- Browser privacy scans reject content-bearing terms, authorization-header material, OAuth transaction state,
  and local paths.
- Fixture server exits with Playwright; no downloaded content-bearing artifact is retained.
