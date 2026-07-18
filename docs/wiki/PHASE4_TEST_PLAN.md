# Phase 4 test plan — Local operations and final release candidate

Status: reviewed planning baseline; no Phase 4 test, install, service-manager, upgrade, soak, or release
run has been executed.

## 1. Ownership and test levels

| Level | Required proof | Primary owner |
|---|---|---|
| Static planning | requirement/task/verifier/dependency/link coverage; immutable candidate identity model | readiness review |
| Command unit/component | parsing, exit codes, idempotency, config transforms, redaction, preflight decisions | owning M12 task |
| Isolated operational integration | real child process, filesystem, permissions, signals, logs, backup, migration, rollback | M12 tasks and V tasks |
| Service-manager integration | generated service definition, install/load/unload, restart policy, boot/login, crash loop | M12-V01 |
| Cross-surface operations | CLI/API/UI state, audit, backup/restore, diagnostics, configuration consistency | M12-V02 |
| Release payload rehearsal | fresh install and each supported upgrade/rollback path using exact candidate artifacts | M12-V03 |
| Soak and resource growth | complete service under steady, burst, degraded, crash, restart, retention, and backup load | M13-T02 |
| Final independent gate | recomputed coverage, risk-selected reruns, human security/UI review, accept/reject | M13-V03 |

## 2. Environment and version matrix

- Every claimed supported OS/architecture/runtime row records exact OS build, architecture, Node/runtime,
  service-manager implementation, filesystem type, Grok CLI, browser, previous package/schema/config
  version, target package/schema/config version, and observation date.
- The current macOS/Node/Grok fixture in `testing/VERSION_FIXTURES.md` is the first execution candidate, not
  the permanent or exclusive support boundary. An environment is supported only after its row passes.
- Version fixtures include fresh install, current-to-current repair, every claimed supported predecessor,
  interrupted predecessor migration, newest-to-newest rollback-compatible pair, deliberately too-old,
  deliberately too-new, corrupt, missing-key, wrong-owner, and partial-install states.
- Account/data fixtures include 0, 1, 2, 10, 100, and accepted large simulated sets plus the real-account
  rows already required by M13. Fixture size never becomes a product account limit.

## 3. Installation, layout, configuration, and permissions

- Verify artifact identity, checksum/signature metadata where supplied, dependency/runtime preflight,
  install destination, executable/assets/service definition, version output, and no source-tree dependency.
- Exercise fresh, repeat, repair, interrupted, conflicting, incompatible, and unwritable installation.
- Uninstall preserves user data, keys, backups, configuration, and logs by default; explicit purge lists the
  exact targets and requires a separate intentional action.
- Verify canonical defaults and supported overrides for install, configuration, runtime, data, key, log,
  backup, diagnostic, temporary, and service-definition paths. No unresolved path may depend on shell CWD.
- Exercise environment/file/CLI configuration precedence, unknown keys, invalid types/ranges, deprecated
  keys, restart-required changes, secret references, import merge/replace/conflict, export redaction,
  round-trip fidelity, and version incompatibility.
- Verify owner-only data/key/config/backup/diagnostic permissions, safe parent/child creation, atomic writes,
  symlink/path traversal rejection, wrong owner/group, read-only media, disk full, relocation, and no
  world-readable secret-bearing artifact.

## 4. Lifecycle, supervision, crash recovery, and logs

- Cover start, foreground start, stop, forced stop after the accepted drain bound, restart, status, health,
  readiness, degraded, incompatible, stopped, starting, draining, failed, and stale-state cleanup.
- Cover duplicate start, single-writer conflict, stale PID/lease, wrong process identity, port conflict,
  missing dependency, invalid configuration, incompatible schema, lost key, and partial module startup.
- Verify service definition generation/validation, install/load/enable, unload/disable, boot/login start,
  environment capture, working-directory independence, clean stop without restart, unexpected exit with
  bounded restart/backoff, crash-loop terminal state, reset/recovery, and uninstall cleanup.
- Kill at M01/M09 declared startup, request, transaction, backup, restore, migration, and shutdown points;
  restart must recover accepted durable state without invented success, duplicated work, or false readiness.
- Verify stdout/stderr and structured logs use declared destinations, retain correlation, rotate by the
  accepted size/time policy, bound total retained bytes/files, survive rotation during writes, recover from
  missing/unwritable/full destinations, and never expose credentials, keys, prompts, responses, tool data,
  raw personal identifiers, or protection material.

## 5. Operator CLI and diagnostics

- Every command has stable help, version, human output, machine-readable output, exit status, timeout,
  non-interactive behavior, and stderr/stdout separation. Machine output stays schema-versioned.
- `status` reconciles process, service-manager, M01 health/readiness, schema, compatibility, and writer state;
  it never reports running or ready from a stale PID alone.
- `doctor` checks artifact/runtime, config, paths/permissions/free space, writer lease, schema/key, ports,
  service-manager definition/state, M01 dependencies, M02 compatibility, M08 logging, M09 integrity/backup,
  and M10/M11 operational surfaces when installed. Offline and deep/network-dependent checks are labelled.
- Diagnostic bundles record versions, redacted configuration sources, health/dependency state, recent
  content-free logs, schema/backup metadata, service state, and check results; secret canaries are scanned in
  filenames, archive metadata, content, errors, terminal output, API, UI, logs, and retained evidence.

## 6. Backup, restore, upgrade, migration, and rollback

- Backup covers stopped and live service modes, destination preflight, free space, consistent snapshot,
  encryption/key handling, version/schema/config metadata, retention, cancellation, partial output cleanup,
  and verification without plaintext credentials.
- Restore covers source selection, checksum/integrity/key/schema compatibility, dry-run/preflight,
  service drain/stop, safety backup, scoped confirmation, atomic replacement, interruption at every journal
  state, restart validation, failure recovery, and audit correlation.
- Upgrade covers current/target manifest verification, runtime/OS/client/browser/schema/config compatibility,
  space/permissions, active work/drain, safety backup, package staging, atomic switch, schema/config migration,
  service restart, health/readiness/doctor, complete smoke journeys, and cleanup.
- Schema migration executes only through M09's one-writer versioned mechanisms. Every claimed predecessor
  schema/config version has success, failure, interruption, restart, and idempotent-resume cases.
- Rollback covers pre-data-change package rollback, post-migration compatible rollback, incompatible
  downgrade rejection, restore-assisted rollback, failed-new-version automatic stop, explicit operator
  recovery, artifact retention, and exact package/config/schema/data/key invariant comparison.
- No rollback claim is accepted unless both the old and new executable artifacts, migration direction,
  backup identity, compatibility decision, and resulting durable state are recorded.

## 7. Complete release-candidate and soak suites

- Freeze one candidate identity: source revision or source digest, dependency lock digest, package digest,
  runtime/UI assets, schema/config/API/event versions, compatibility rows, build commands, and evidence
  index. Changing any release-bearing input creates a new candidate and invalidates stale acceptance.
- Run complete Grok client, account/OAuth, scheduling/affinity, session/migration, quota/usage, request/log,
  management API/UI, settings, backup/restore, diagnostics, service lifecycle, upgrade, and rollback journeys.
- Run at least 24 continuous hours after warm-up on the declared normal local-service fixture, including
  periodic bursts, account-state changes, log rotation, retention, backup, restart, degraded upstream,
  management UI activity, and one controlled crash/recovery cycle. A shorter diagnostic rehearsal never
  substitutes for the final soak.
- Predeclare workload, duration, sampling interval, warm-up, baseline window, account/session/request/event
  counts, response/error expectations, disk budget, and failure schedule in the candidate manifest.
- After warm-up, unexplained process RSS growth must be no more than the larger of 20% of baseline or
  128 MiB; fitted RSS growth slope must be no more than 1% of baseline per hour. Open descriptor/socket
  delta after quiescence must be at most 10 with no monotonic leak trend.
- Logs, database, backups, diagnostics, and temporary files must remain within their declared retention and
  workload-derived budgets; every durable byte class must reconcile to retained records or named overhead.
  No orphan process, socket, lock, temporary artifact, incomplete rotation, or unrecovered journal may
  remain after quiescence and cleanup.
- Thresholds may be changed only through planning review before the candidate run. A failed run cannot
  weaken thresholds, shorten duration, remove a supported row, or relabel an unexplained leak as pass.

## 8. Security, privacy, evidence, and cleanup

- Use synthetic credentials/content canaries by default and the existing redacted real-account policy only
  for flows that require it. Installation, logs, shell history guidance, process arguments, environment,
  service definitions, diagnostics, backups, errors, API/UI, screenshots, and evidence are scanned.
- Each run records environment, candidate/version identities, exact commands, configuration sources,
  fixtures, failures, thresholds, artifacts, redactions, human checks, result, and cleanup.
- Missing, stale, inconclusive, version-mismatched, flaky, or candidate-mismatched evidence fails the
  corresponding gate. Automated success does not self-approve human UI/security or final release review.
- Test installs use isolated explicit directories and service identities. Cleanup unloads services, stops
  children, releases ports/locks, removes test-only files and credentials, and proves the user's retained
  data and unrelated services were untouched.

