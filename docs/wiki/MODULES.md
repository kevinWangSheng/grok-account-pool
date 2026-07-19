# Module plan registry

The top-level scope and module boundaries are defined in [SYSTEM_PLAN.md](SYSTEM_PLAN.md). This registry
tracks the detailed module plans that will own requirements and tasks.

The completed discovery boundary and its accepted conditional limits are recorded in [PHASE1.md](PHASE1.md). The
accepted production-backend boundary is [PHASE2.md](PHASE2.md); the executing management-plane boundary is
[PHASE3.md](PHASE3.md); the planned local-operations and final-release boundary is
[PHASE4.md](PHASE4.md). Their tests and readiness gates are recorded in the matching phase packets. A
planned task is not automatically ready or part of the currently executing phase.

| ID | Module | Detailed plan | Decomposition status |
|---|---|---|---|
| M01 | Backend foundation and request gateway | [PLAN](modules/M01-backend-foundation/PLAN.md) | T01/T02 executed; V01 accepted |
| M02 | Grok protocol and client integration | [PLAN](modules/M02-grok-protocol/PLAN.md) | T01-T03/V01 accepted for Grok CLI 0.2.93 wrapper flows; M13-V04 accepted |
| M03 | Account and OAuth management | [PLAN](modules/M03-account-oauth/PLAN.md) | T01/T02 and V01/V02 accepted including destructive D08 |
| M04 | Multi-account pool and scheduling | [PLAN](modules/M04-account-scheduling/PLAN.md) | T01/T02 executed; V01 accepted for scheduler-owned behavior |
| M05 | Session and conversation continuity | [PLAN](modules/M05-session-continuity/PLAN.md) | T01/T02 executed; V01/V02 accepted with conditional real D04 text portability |
| M06 | Failure handling and account migration | [PLAN](modules/M06-failure-migration/PLAN.md) | T01/T02 executed; V01 accepted with bounded conditional D06 matrix |
| M07 | Quota, usage, and token accounting | [PLAN](modules/M07-quota-usage/PLAN.md) | T01/T02/V01 accepted; assembled usage producer linked by M01 |
| M08 | Request logs and observability | [PLAN](modules/M08-observability/PLAN.md) | T01/T02/V01 accepted; assembled M01/M02/M04/M05/M06/M07 producers linked |
| M09 | Persistence and security | [PLAN](modules/M09-persistence-security/PLAN.md) | T01/T02/T03 executed; V01/V02 accepted |
| M10 | Management API | [PLAN](modules/M10-management-api/PLAN.md) | Canonical 45-operation v1; T01–T04 executed; V01 accepted |
| M11 | Web management UI | [PLAN](modules/M11-web-management-ui/PLAN.md) | E01/V02 accepted; T01–T04 executed; 2026-07-18 redesign (Direction C) implemented with A–E automated pass; V01 human visual/screen-reader gate pending |
| M12 | Local operations and maintenance | [PLAN](modules/M12-local-operations/PLAN.md) | Phase 4 R01–R16 and T01–T07/V01–V03 planned; T01 ready; no execution started |
| M13 | Testing, compatibility, and release | [PLAN](modules/M13-testing-release/PLAN.md) | Phase 1/2 accepted; Phase 3 T04 executed and V05 automated pass/human-gated; Phase 4 T02/V03 planned |

Detailed plans will be created under:

```text
docs/wiki/modules/
  M01-backend-foundation/PLAN.md
  M02-grok-protocol/PLAN.md
  ...
  M13-testing-release/PLAN.md
```

Each module plan will link to its own tasks. The registry changes status only after the detailed module
plan has been reviewed for complete scope, dependencies, requirements, and verification coverage.
