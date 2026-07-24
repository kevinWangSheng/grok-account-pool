# M04-T03 compatibility and migration record

## Runtime compatibility

- `SchedulerService` without a `PoolPolicyService` retains the accepted M04-V01 constructor defaults and
  `grok-pool-scheduler-policy/v1` decisions. Existing M04 scheduler/runtime/verifier tests pass unchanged.
- With a `PoolPolicyService`, no stored policy means the normalized `grok-pool-policy/v1` default. Its
  concurrency, health, capacity, affinity and fairness values reproduce the accepted M04-V01 contract.
- The first activation records a composite scheduler decision version containing both the accepted scheduler
  contract and `grok-pool-policy/v1/rN`. Older decisions are not rewritten when a new policy is activated or
  rolled back.
- Existing bindings remain durable across policy changes. Fixed `sticky=true`,
  `drainPreservesBindings=true` and `cooldownMigration=true` fields make the accepted lifecycle semantics
  explicit and reject conflicting drafts rather than introducing a compatibility mode that violates them.

## Durable schema migration

- Pool policy versions, activations and the active pointer are introduced by domain schema v5.
- Fresh v5 stores create the three policy tables and four immutability triggers.
- The repair adds `scheduler_decision_envelopes` as a v1 side table with update/delete rejection triggers. It is
  applied by the schema's existing `CREATE TABLE/TRIGGER IF NOT EXISTS` path, so current v5 data directories do
  not require `ALTER TABLE` or a marker-version rewrite. New admissions insert the full envelope atomically with
  the existing decision/evaluation rows.
- Pre-envelope v5 decisions remain readable and replayable through a declared legacy projection. Their absent
  request/recovery/capability/selected-metric fields are not invented. The compatibility test removes the side
  table and triggers from a v5 fixture, reopens it normally, verifies recreation, and replays the legacy row.
- The supported v2, v3 and v4 migration path creates the policy schema inside the existing migration
  transaction after taking the normal authenticated pre-migration backup. The v2/v3 compatibility fixtures
  remove later policy tables/triggers before migration, proving that their presence is not assumed.
- `test/m09-maintenance.test.mjs` verifies supported migration to `currentSchemaVersion`, restart-safe rollback
  before the database commit, marker reconciliation after commit, and rejection of forward/unsupported schema
  markers. Downgrade-in-place is not claimed; recovery uses the pre-migration backup/restore contract.

## Evidence

The repaired specialized suite passed 23/23 and the focused M04/M01/M09 regression passed 85/85 on 2026-07-21.
`npm run check`, `npm run evidence:check` and `git diff --check` also passed. The initial candidate's full
`npm test` suite passed 340/340; that result predates the complete-envelope repair.
