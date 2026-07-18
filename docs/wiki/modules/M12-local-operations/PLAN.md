# M12 — Local operations and maintenance

Status: Phase 4 requirements and planning accepted; M12-T01 ready; no M12 implementation or verification
has executed.

## Goal

Make the complete grok-account-pool product installable, operable, diagnosable, recoverable, upgradeable,
and rollback-capable as a long-running local service without manual editing of protected state.

## Scope

Included: release artifact consumption, installation/repair/uninstall, filesystem layout, typed
configuration, data directories and permissions, operator CLI, start/stop/restart/status/doctor, service
supervision, crash recovery, log capture/rotation/retention, backup/restore CLI, upgrade and schema migration
orchestration, compatibility preflight, rollback, configuration import/export, diagnostic bundles, and
cross-surface operational consistency.

Excluded: redefining M01 lifecycle semantics, bypassing M09 persistence/security mechanisms, duplicating
M10 management policy, implementing M11 UI behavior, or deciding final release acceptance (M13).

## Requirements

- `M12-R01` A release artifact shall identify package/runtime/UI/schema/config/API/event versions and
  integrity metadata, install without a source-tree working directory, and fail preflight on a missing,
  corrupt, unsupported, or mismatched payload.
- `M12-R02` Install, repeat install, repair, uninstall, and explicit purge shall be deterministic and
  idempotent; uninstall shall preserve user data, keys, configuration, logs, and backups by default.
- `M12-R03` Install, configuration, runtime, data, key, log, backup, diagnostic, temporary, and service
  paths shall have explicit defaults and overrides, remain independent of shell CWD, and reject unsafe
  traversal, symlink, ownership, permission, or collision states.
- `M12-R04` Configuration shall be typed, validated, source-attributed, versioned, redacted, and explicit
  about precedence, deprecation, unknown keys, live versus restart-required changes, and secret references.
- `M12-R05` Configuration import/export shall support dry-run, merge, replace, conflict reporting,
  version compatibility, redacted export, and round-trip of all non-secret supported settings without
  silently overwriting protected or unknown state.
- `M12-R06` Operator commands shall provide stable help/version, human output, schema-versioned machine
  output, exit codes, timeouts, non-interactive behavior, and stderr/stdout separation.
- `M12-R07` Start, stop, restart, status, health, readiness, and doctor shall reconcile service-manager,
  M01 lifecycle, single-writer, schema, compatibility, and dependency state; stale process metadata shall
  never be reported as a running or ready service.
- `M12-R08` Stop and restart shall stop admission, honor M01 draining/cancellation bounds, close modules in
  order, distinguish clean stop from crash, and expose forced or incomplete shutdown truthfully.
- `M12-R09` Service supervision shall support declared boot/login behavior, working-directory-independent
  execution, bounded crash restart/backoff, clean-stop suppression, crash-loop detection, reset/recovery,
  and removal without affecting unrelated services.
- `M12-R10` Crash recovery shall compose M01/M09 recovery and never invent completed work, duplicate
  externally visible effects, bypass a writer lease, or report readiness before durable recovery and
  required compatibility checks finish.
- `M12-R11` Operational logs shall have explicit destinations, format, permissions, correlation,
  rotation/retention limits, disk/unwritable-path behavior, and credential/content redaction while
  preserving required audit evidence.
- `M12-R12` Backup CLI shall orchestrate M09 consistent snapshots with destination/free-space preflight,
  version/integrity metadata, retention, cancellation/partial cleanup, auditable results, and no plaintext
  credential exposure.
- `M12-R13` Restore CLI shall provide source/integrity/key/schema preflight, dry-run, scoped confirmation,
  safe service quiescence, safety backup, atomic replacement, interruption recovery, restart validation,
  audit correlation, and rollback to the pre-restore state on failure where recoverable.
- `M12-R14` Upgrade shall verify current/target compatibility and integrity, space/permissions, active work,
  backup readiness, package/config/schema transitions, and post-start health before committing the target;
  incompatible or unverifiable upgrades shall fail before destructive change.
- `M12-R15` Schema/config migration and rollback shall use versioned M09 mechanisms and recorded old/new
  artifacts, recover idempotently from every declared interruption point, distinguish compatible package
  rollback from restore-assisted rollback, and truthfully reject unsupported downgrade.
- `M12-R16` Doctor and diagnostic export shall check artifacts/runtime, configuration, paths/permissions/
  space, service state, ports, writer/schema/key/integrity, M01 dependencies, M02 compatibility, M08 logs,
  M09 backup/restore, and available M10/M11 surfaces while labelling offline/deep checks and excluding
  secrets, retained content, raw personal identifiers, and unsafe paths.

## Interfaces and failure behavior

M12 consumes M01 lifecycle/health/drain/schema-preflight interfaces and M09 settings/security/backup/
restore/migration interfaces. Online operational workflows use the canonical M10 API and audit identity;
packaged UI checks consume the accepted M11 asset manifest and operational journeys. Offline recovery may
call a specifically accepted M09 maintenance interface only while the authoritative service is safely
quiesced; it never edits the database, credentials, or journals ad hoc.

Every mutating command uses preflight before change, records candidate/current versions and targets, and
defines recovery. Partial install, start, restore, upgrade, migration, rollback, log rotation, or service
definition change is an observable recoverable state, not success. Destructive purge and restore remain
explicit scoped actions and do not become implicit cleanup.

## Requirement coverage

| Requirement | Owning task | Independent verification |
|---|---|---|
| M12-R01–R03 | [M12-T01](tasks/M12-T01-distribution-installation-and-layout.md) | [M12-V01](tasks/M12-V01-installation-lifecycle-supervision.md), [M12-V03](tasks/M12-V03-upgrade-rollback-release-payload.md) |
| M12-R03–R05 | [M12-T02](tasks/M12-T02-configuration-data-and-import-export.md) | [M12-V02](tasks/M12-V02-data-backup-diagnostics-consistency.md) |
| M12-R06–R08, R16 | [M12-T03](tasks/M12-T03-lifecycle-status-and-doctor-cli.md) | [M12-V01](tasks/M12-V01-installation-lifecycle-supervision.md), [M12-V02](tasks/M12-V02-data-backup-diagnostics-consistency.md) |
| M12-R09–R11 | [M12-T04](tasks/M12-T04-supervision-crash-recovery-and-logs.md) | [M12-V01](tasks/M12-V01-installation-lifecycle-supervision.md) |
| M12-R06, R12, R13 | [M12-T05](tasks/M12-T05-backup-and-restore-cli.md) | [M12-V02](tasks/M12-V02-data-backup-diagnostics-consistency.md), [M12-V03](tasks/M12-V03-upgrade-rollback-release-payload.md) |
| M12-R01, R06, R10, R14, R15 | [M12-T06](tasks/M12-T06-upgrade-migration-preflight-and-rollback.md) | [M12-V03](tasks/M12-V03-upgrade-rollback-release-payload.md) |
| M12-R04–R07, R12–R16 | [M12-T07](tasks/M12-T07-operational-surfaces-and-diagnostics-integration.md) | [M12-V02](tasks/M12-V02-data-backup-diagnostics-consistency.md), [M12-V03](tasks/M12-V03-upgrade-rollback-release-payload.md) |

## Completion criteria

All M12 requirements have accepted evidence from M12-V01–V03; every claimed environment and predecessor
version passes its declared operational matrix; CLI/API/UI state and audit evidence reconcile; no secret or
retained content leaks; interruption and recovery never invent durable success; and M13-T02 may consume one
immutable verified M01–M12 release candidate without an unresolved M12 defect.

