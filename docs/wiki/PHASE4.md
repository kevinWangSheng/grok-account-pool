# Phase 4 — Local operations and final release acceptance

Status: planning and readiness review complete; no Phase 4 implementation, operational test, installation,
upgrade, or release execution has started.

## 1. Phase objective

Deliver the complete local-operations layer for the assembled product and independently decide whether a
specific M01–M12 release candidate is fit for release. Phase 4 turns the accepted runtime, persistence,
management API, and UI into an installable, supervised, diagnosable, back-up-able, upgradeable, and
rollback-capable local service.

Planning Phase 4 does not depend on Phase 3 completion. Execution becomes ready task by task from named
contracts. Complete operational integration and final release acceptance still require the exact Phase 3
outputs and full M01–M12 release candidate named below.

## 2. Included modules and boundary

- M12 Local operations and maintenance: distribution/install, filesystem layout, configuration and data
  ownership, operator CLI, service supervision, crash recovery, logs, backup/restore, upgrade, schema
  migration, compatibility preflight, rollback, configuration import/export, and diagnostics.
- M13 final release work: operational fault injection, soak and resource-growth measurement, complete
  upgrade/rollback rehearsal, release manifest and compatibility evidence, and independent final review.
- Cross-module integration with M01 lifecycle/health, M09 persistence/security, M10 operational APIs, M11
  operational UI, and the accepted Phase 3 management plane.

M12 owns operator orchestration and OS-facing lifecycle. It does not reimplement M01 process semantics,
M09 backup/migration/security mechanics, M10 API policy, or M11 UI behavior. M13 owns proof and the release
decision, not fixes to product modules.

## 3. Task-level dependency map

| Required contract or task | Phase 4 consumer | Exact dependency |
|---|---|---|
| M01-T01/V01 | M12-T01/T02/T03/T04/T06; M12-V01/V03 | typed configuration, data-directory lease, lifecycle, readiness, diagnostics, drain, restart, schema preflight |
| M01-T02/V01 | M12-T03/T04; M13-T02 | assembled request admission, graceful drain, cancellation, correlated runtime state |
| M09-T01/T02/T03 and V01/V02 | M12-T01/T02/T05/T06; M12-V02/V03 | owner-only layout, keys, consistent backup, restore, schema migration, corruption and interruption recovery |
| M10-T04 then M10-V01 | M12-T07; M12-V02; M13-T02 | canonical settings, backup/restore, compatibility, health, diagnostics, audit, and live operational API behavior |
| M11-T04 then M11-V01 | M12-T07; M12-V02; M13-T02 | complete settings, backup/restore, compatibility, diagnostics, health, and audit UI journeys |
| M13-V05 | M12-V03 complete-payload row; M13-T02/V03 | accepted assembled Phase 3 management plane and frozen API/UI asset/schema versions |
| M12-T01–T07 and V01–V03 | M13-T02/V03 | accepted operational behavior and one immutable M01–M12 release candidate |

Phase 3 is not a global gate for M12-T01–T06. M12-T07 and complete-payload verification wait only for the
named M10/M11 tasks. M13-T02/V03 wait for the full release candidate because their purpose is to judge the
whole release, not an isolated operational component.

## 4. Planned execution order

The order is a dependency graph. Work may run concurrently when each task's own `Depends on` conditions
are satisfied.

### A. Work that can advance while Phase 3 executes

1. M12-T01 defines and implements the versioned distribution, installation, upgrade-safe filesystem
   layout, idempotent install/uninstall behavior, and release manifest consumption.
2. M12-T02 implements typed configuration, data-directory initialization/relocation, owner-only
   permissions, and redacted configuration import/export.
3. M12-T03 implements the operator CLI for start, stop, restart, status, readiness, and doctor with stable
   human and machine output and exit codes.
4. M12-T04 implements service-manager integration, clean-stop versus crash semantics, bounded restart,
   crash-loop handling, log capture/rotation/retention, and disk/permission failure reporting.
5. M12-T05 exposes M09 consistent backup and restore through preflighted, auditable CLI workflows.
6. M12-T06 implements version/compatibility preflight, release switch-over, schema migration orchestration,
   interrupted-upgrade recovery, and rollback over versioned backend fixtures.
7. M12-V01 independently verifies installation, lifecycle, supervision, crash recovery, and logging.

M12-T02–T06 become ready from their own M12 predecessors and already accepted M01/M09 contracts; they do
not wait for Phase 3 acceptance.

### B. Work unlocked by exact Phase 3 tasks

8. After M10-T04 executes and M10-V01 accepts its operational surfaces, M12-T07 integrates CLI/config/
   backup/restore/diagnostic outcomes with the canonical management API and audit model.
9. After M11-T04 executes and M11-V01 accepts its operational journeys, M12-T07 completes cross-surface
   consistency and packaged UI diagnostics.
10. M12-V02 independently verifies configuration/data security, import/export, backup/restore,
    diagnostics, audit correlation, and CLI/API/UI consistency.

### C. Complete release-candidate gates

11. After M13-V05 accepts Phase 3 and one immutable M01–M12 candidate is built, M12-V03 verifies the exact
    installable payload across fresh install, supported-version upgrade, schema migration, failure,
    rollback, and restored operation.
12. M13-T02 runs the final soak, resource-growth, compatibility, complete user-journey, upgrade/rollback,
    backup/restore, crash/recovery, security/privacy, and release-manifest gate.
13. M13-V03 independently recomputes coverage, challenges the complete release packet, reruns risk-selected
    cases, and records the final accept/reject decision.

## 5. Test strategy

[PHASE4_TEST_PLAN.md](PHASE4_TEST_PLAN.md) defines operational environments, fresh/upgrade/rollback
fixtures, command and service-manager matrices, crash points, log/data/permission cases, soak/resource
thresholds, complete product journeys, evidence, and cleanup. M12 tasks own developer checks; M12-V01–V03
own independent module verification; M13-T02/V03 own whole-release acceptance.

No earlier M01/M09 test substitutes for operator-level execution, and no M12 component test substitutes for
the immutable complete release candidate.

## 6. Entry criteria

Planning is complete when:

- M12 has stable requirements, complete task decomposition, independent verifier ownership, and a
  requirement-to-task coverage table;
- every M12 task names exact M01/M09/M10/M11/M13 dependencies rather than a Phase 3 global gate;
- installation, configuration, lifecycle, service supervision, crash recovery, logging, data/permissions,
  backup/restore, upgrade/migration/preflight/rollback, import/export, and diagnostics are covered;
- soak, resource growth, full release candidate, compatibility, security/privacy, and final human release
  review have explicit evidence and cleanup contracts;
- [PHASE4_READINESS.md](PHASE4_READINESS.md) classifies immediate, Phase-3-concurrent, Phase-3-dependent,
  and complete-RC work.

This planning entry gate is satisfied. It authorizes no Phase 4 execution by itself.

## 7. Exit criteria

Phase 4 and the product release are accepted only when:

- every M12 requirement has accepted implementation and independent verification evidence;
- fresh install, repeat install, repair, uninstall-with-data-preservation, and explicit purge behavior pass
  on every claimed supported environment;
- start/stop/restart/status/doctor, readiness/drain, single-instance, service-manager, clean-stop, crash,
  crash-loop, boot/login, and recovery cases pass with truthful state and stable exit codes;
- configuration precedence, validation, import/export, data relocation, permissions, key protection,
  redaction, and diagnostics pass without secret or retained-content exposure;
- log capture, rotation, retention, disk-full, unwritable-path, and cleanup cases remain bounded and
  preserve required audit evidence;
- backup/restore, upgrade, every supported schema migration, interruption point, compatibility preflight,
  incompatible-target rejection, and rollback preserve or truthfully reject declared invariants;
- the complete CLI, API, UI, Grok client, arbitrary-account, security/privacy, compatibility, and
  operational journeys pass on one immutable M01–M12 release candidate;
- the predeclared soak and resource-growth thresholds pass without post-failure weakening;
- M13-V03 accepts the current repository and runtime evidence with no unresolved severity-blocking defect;
- SYSTEM_PLAN.md, MODULES.md, PROGRESS.md, compatibility matrices, M12/M13 plans, and release evidence all
  name the same accepted versions and result.

