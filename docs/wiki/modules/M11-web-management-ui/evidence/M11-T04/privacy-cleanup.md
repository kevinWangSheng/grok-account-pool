# Privacy and cleanup

- Secret settings are represented only as `write-only`/`not disclosed`; no secret value is sent into React
  state, DOM, URL, evidence, or console output.
- Backup records use safe catalog handles and summary metadata, never host filesystem paths.
- Diagnostic and audit fixtures are content-free and use opaque correlation/audit handles.
- Browser scans reject bearer/refresh-token/secret-value/local-path patterns. Fixture processes exit with
  Playwright and no diagnostic download is retained.
