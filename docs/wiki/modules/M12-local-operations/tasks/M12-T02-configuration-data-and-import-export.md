# M12-T02 — Configuration, data directories, permissions, and import/export

Status: draft
Module: M12
Requirements: M12-R03, M12-R04, M12-R05
Depends on: M12-T01 executed; accepted M01-T01/M01-V01 configuration/data-directory interface; accepted M09-T01/T02/V01/V02 settings, writer, key, and permission interfaces
Verified by: M12-V02

## What to build

Implement the operational configuration and data-directory layer, including safe initialization and
relocation, typed/source-attributed settings, protected paths and permissions, and versioned redacted
configuration import/export with dry-run, merge, replace, and conflict handling.

## Scope

Included: defaults/overrides/precedence, file/environment/CLI sources, validation/deprecation, secret
references, restart requirements, directory creation/relocation, permission repair decisions, import/export
schemas, redaction, round-trip, and version compatibility. Excluded: M10/M11 cross-surface consistency (T07)
and ad hoc editing of M09 durable state.

## Expected behavior

- Effective configuration reports value source and restart impact without revealing secrets.
- Invalid, unknown, deprecated-conflicting, unsafe-path, or incompatible settings fail with actionable
  typed results before service mutation.
- Data/key/config/backup/diagnostic paths are owner-protected, atomically initialized, CWD-independent, and
  safely relocatable only after writer/service preflight.
- Export contains all supported non-secret settings plus schema/version metadata; import never treats
  redacted placeholders as secrets or silently overwrites conflicts/protected state.
- Merge, replace, dry-run, restart-required, rollback, and partial failure produce deterministic results.

## How to verify

Exercise configuration sources and conflicts against isolated M01/M09 stores, inspect resolved paths and
permissions, relocate populated data with injected interruption, export/import across empty/current/older/
newer fixtures, compare round-trip effective settings, and scan all outputs and files for canaries.

## Verification cases

Defaults; source precedence; invalid type/range; unknown/deprecated key; secret reference missing/wrong;
owner/group/mode; symlink/traversal; read-only/full disk; live/restart settings; empty/populated relocation;
writer active; import dry-run/merge/replace/conflict/partial/interrupted; older/newer config version; redacted
round-trip; machine output schema; rollback and cleanup.

## Required evidence

Configuration schema/source matrix, path/permission inventory, relocation interruption report,
import/export and round-trip matrix, redaction/secret scan, exact commands/environment, rollback result,
defects, and `evidence/M12-T02/index.md`.

## Cleanup and rollback

Use isolated directories and synthetic secrets. Restore original effective configuration and data root,
remove exported/imported test artifacts, release leases, and verify no secret reached terminal history,
logs, diagnostics, or evidence.

## Result update

Update M12 configuration/layout decisions, M10-T04 and M11-T04 integration inputs, T03/T05/T06 readiness,
supported config-version fixtures, and coverage.

## Completion condition

M12-V02 accepts every configuration, directory, permission, relocation, import/export, version, failure,
privacy, and round-trip case with no lost protected state or plaintext secret.

