# Phase 4 planning and readiness review

Review date: 2026-07-17
Status: planning review complete; M12-T01 is ready from accepted M01/M09 contracts; all other work remains
task-gated; no Phase 4 execution has started.

## Decision

Phase 4 is the complete M12 local-operations layer plus M13-T02/V03 final release acceptance. This is the
right time to plan it: M01 and M09 already expose accepted lifecycle, data, security, backup, restore, and
schema mechanics, while current Phase 3 work makes the remaining M10/M11 integration points concrete.

Planning does not depend on Phase 3 completion. Phase 3 is also not a coarse execution gate. Installation,
layout, configuration/data handling, lifecycle CLI, supervision/logging, backup/restore orchestration, and
backend upgrade/rollback mechanics can become ready through their own dependencies while Phase 3 runs.
Cross-surface operational integration waits for M10-T04/M10-V01 and M11-T04/M11-V01. Final payload and
release acceptance wait for M13-V05 and one immutable M01–M12 release candidate.

## Checked current state

- M12 had no module directory, requirements, tasks, or verifier before this packet; top-level documents
  described it as `pending`, `not-started`, or a `later phase`.
- M13-T02 is `draft` and depends on an assembled M01–M12 release candidate plus accepted compatibility and
  operational contracts.
- M13-V03 is `draft` and depends on executed M13-T02 plus complete accepted M01–M12 requirement evidence.
- M01-T01/T02 and M01-V01 are executed/accepted; M09-T01/T02/T03 and M09-V01/V02 are executed/accepted.
- Phase 3 remains in execution: M10/M11 complete verification and M13-V05 acceptance are not yet complete.

## Readiness groups

| Task/work group | Planning state | Exact execution gate | Current state |
|---|---|---|---|
| M12-T01 distribution/install/layout | complete | accepted M01-T01/V01 and M09-T01/T02/V01/V02 interfaces; reviewed Phase 4 packet | `ready` |
| M12-T02 configuration/data/import-export | complete | M12-T01 executed; accepted M01 configuration and M09 settings/security interfaces | `draft`; can become ready during Phase 3 |
| M12-T03 lifecycle/status/doctor CLI | complete | M12-T01/T02 executed; accepted M01-T01/T02/V01 lifecycle/health interface | `draft`; can become ready during Phase 3 |
| M12-T04 supervision/crash/log rotation | complete | M12-T03 executed; M01 lifecycle/drain and M08 logging contracts executable | `draft`; can become ready during Phase 3 |
| M12-T05 backup/restore CLI | complete | M12-T02 executed; accepted M09-T03/V02 backup/restore interface | `draft`; can become ready during Phase 3 |
| M12-T06 upgrade/migration/preflight/rollback | complete | M12-T01/T02/T05 executed; accepted M01 schema preflight and M09 migration/restore interfaces; version fixtures named | `draft`; can become ready during Phase 3 |
| M12-V01 installation/lifecycle/supervision | complete | M12-T01–T04 executed; independent environment available | `draft`; can run during Phase 3 |
| M12-T07 cross-surface operations/diagnostics | complete | M12-T02/T03/T05/T06; M10-T04 executed and M10-V01 accepted; M11-T04 executed and M11-V01 accepted for packaged UI rows | `draft`; exact Phase 3 task-gated |
| M12-V02 data/backup/diagnostic consistency | complete | M12-T02/T05/T07 executed; accepted M10/M11 operational surfaces | `draft`; exact Phase 3 task-gated |
| M12-V03 complete payload upgrade/rollback | complete | M12-T01–T07; M12-V01/V02; M13-V05 accepted; immutable complete candidate | `draft`; complete-RC gated |
| M13-T02 release/soak gate | complete and assigned to Phase 4 | accepted M01–M12 evidence, immutable candidate, M12-V03, predeclared soak thresholds | `draft`; complete-RC gated |
| M13-V03 final release review | complete and assigned to Phase 4 | M13-T02 executed; complete current evidence; independent environment/reviewer | `draft`; final human release gate |

## Planning coverage result

- M12-R01–R16 have stable IDs, owning implementation tasks, explicit verifier links, evidence, cleanup,
  result-update, and completion conditions.
- The M12 plan covers the complete requested operational scope without narrowing it to a minimal install or
  single command path.
- Phase 4 testing covers claimed environments and versions, fresh/repair/uninstall, permissions, service
  manager, crash loops, logs/disk failure, CLI schemas, backup/restore, upgrade/migration/rollback,
  compatibility, complete product journeys, a 24-hour final soak, resource growth, security/privacy,
  immutable candidate identity, and cleanup.
- M13-T02/V03 remain draft. Creating and reviewing their Phase 4 ownership does not execute or accept them.

## Final readiness judgment

Ready now: M12-T01 only.

Able to become ready while Phase 3 is still executing: M12-T02, T03, T04, T05, T06, and then M12-V01,
provided each named M12 predecessor executes and its accepted M01/M08/M09 interface remains unchanged.
They must not wait for Phase 3 as a whole.

Must wait for exact Phase 3 outputs: M12-T07 and M12-V02 wait for the operational M10/M11 tasks named in
their dependencies, not for unrelated Phase 3 work.

Must wait for accepted Phase 3 and the complete M01–M12 release candidate: M12-V03 complete-payload rows,
M13-T02 soak/release-candidate execution, and M13-V03 final release acceptance. Planning these tasks is
complete now; running or accepting them is not.
