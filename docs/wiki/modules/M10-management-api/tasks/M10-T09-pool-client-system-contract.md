# M10-T09 — Pool, client access and System contract

Status: draft
Module: M10
Requirements: M10-R02, M10-R03, M10-R04, M10-R10, M10-R11, M10-R12, M10-R13
Depends on: M04-T03 executed with task checks passing; M02 compatibility contract accepted; applicable M12 lifecycle/config contracts accepted
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Expose one strong management contract for Pool policy/decisions, local client setup/compatibility and complete
System operations, without inventing codex-lb API-key or firewall concepts absent from the product boundary.

## Scope

- Pool: policy draft/validate/activate/history/rollback, decision summaries and health/degradation reasons.
- Client access: loopback endpoint/model/protocol capability, copy-safe configuration guidance and a redacted
  compatibility diagnostic; never return credentials.
- System: typed settings metadata, revision/conflict/restart-required semantics, backup/restore, diagnostics,
  audit/live status and applicable M12 install/version/upgrade/rollback state.
- Extend the M10-T04 typed event catalog with Pool/System resource/status changes and snapshot invalidation;
  M10-T04 retains SSE transport/order/resume/gap/backpressure/reconciliation ownership.
- Exclude remote multi-tenant key issuance, quota-bearing API keys, guest mode and proxy pools.

## Expected behavior

- Every mutable setting/policy has type, bounds, default/effective value, source, sensitivity, revision and
  restart requirement; write-only secrets never round-trip.
- Conflicting writes fail predictably; validation is side-effect free; dangerous restore/rollback operations
  use existing review/preflight contracts rather than UI-only confirmation.
- Client diagnostics distinguish reachable, protocol-compatible, authenticated and model-capable states.
- Unsupported or not-yet-executed M12 capabilities are explicit, never represented as successful no-ops.

## How to verify

- OpenAPI/runtime/generated-client contract and negative-schema tests.
- Integration tests for policy revisions, settings conflicts, secret handling, backup/restore and diagnostics.
- Assembled loopback HTTP checks with isolated configuration/state and deterministic compatibility upstream.
- M12 operational cases run only when their owning M12 tasks are executed and an immutable candidate exists.

## Verification cases

- Policy validation/activation/conflict/rollback and aggregate decision reconciliation.
- Client setup for supported/unsupported model and protocol; unreachable, unauthorized and degraded upstream.
- Settings update/no-op/conflict/restart-required/write-only secret; backup create/list/restore failure/success.
- Diagnostics/audit/live reconnect; corrupt backup; disk/config/process degradation; schema downgrade handling.

## Required evidence

OpenAPI and generated-client diffs, settings/policy metadata matrix, compatibility matrix, conflict/secret
tests, backup/restore results, operational capability matrix and `evidence/M10-T09/index.md`.

## Cleanup and rollback

Remove isolated backups/config/state, restore the previous policy/settings revision, stop child processes and
prove no secret/canary remains. Follow M12 rollback ownership for install/upgrade changes.

## Result update

Update M10 coverage and capability/version notes; unblock M11-T09; link M04/M12 and M13-V07 evidence.

## Completion condition

Pool, client and System operations are fully typed, revision-safe, secret-safe and capability-truthful through
the generated client, including deterministic failures and the applicable M12 lifecycle contract.
