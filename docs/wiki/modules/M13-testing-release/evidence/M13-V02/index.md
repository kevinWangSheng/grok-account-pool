# M13-V02 evidence

- Task: [M13-V02](../../tasks/M13-V02-evidence-harness.md)
- Date: 2026-07-17
- Result: pass

## Environment

- macOS Darwin 25.1.0, arm64; Node v24.18.0; npm 11.16.0.
- Two separately created temporary roots; test-owned fixture directories were removed after each case.

## Commands and procedure

1. Set `TMPDIR` to a fresh root and run `npm run test:m13`.
2. Repeat with a second fresh root.
3. Run `npm run evidence:check` against the real planning tree.
4. Inspect and remove Node compile-cache content created inside the two temporary roots.

## Artifacts

- [verification report](verification-report.md)
- M13-T01 [fixture and implementation evidence](../M13-T01/index.md)

## Redactions

- Negative checks used invented values. Error reports named only secret classes, never values.
- No real account or upstream request participated in this verification.

## Observed result

- Run A: 10 passed, 0 failed. Run B: 10 passed, 0 failed.
- Clean accepted-requirement coverage passed; unknown requirement, missing verifier, and broken verifier
  fixtures each failed. Draft module requirements are outside ownership enforcement until accepted.
- All five secret classes failed validation without value echo.
- Evidence directory/file modes were 0700/0600; canonical bundles were equal after declared volatile fields.
- All mock scenarios stopped cleanly; account/matrix/catalog assertions passed.

## Conclusion

M13-T01 satisfies M13-R01 through M13-R06 for Phase 1 evidence infrastructure and is accepted for use by
the discovery tasks. This does not validate any real upstream behavior.
