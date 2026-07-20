# M11-T09 — Pool, client access and System UI

Status: draft
Module: M11
Requirements: M11-R03, M11-R10, M11-R11, M11-R12, M11-R13, M11-R14
Depends on: M10-T09 executed with generated-client contract checks passing; full-product IA human gate accepted; applicable M12 UI-facing contracts accepted
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Deliver the Pool area and complete System area: policy/decision operations, local client setup, settings,
backups, diagnostics and lifecycle/version status, using codex-lb's operator clarity but Grok-owned semantics.

## Scope

- Pool shows active/draft policy, validation, activation/rollback history, health, exclusions, distribution and
  decision explanations; it replaces codex-lb Automations in the target navigation.
- System contains Client access, Settings, Backups and Diagnostics; existing direct routes remain compatible.
- Use generated M10 contracts and explicit capability states; no hidden database/filesystem access.
- Exclude scheduled prompts, API key management, guest mode, firewall, model sources and proxy pools.

## Expected behavior

- Mutations show the exact scope, validation result, revision and restart/operational impact before submit.
- Conflicts preserve user input and offer reload/reapply; write-only secrets are never redisplayed or logged.
- Client setup is copy-safe and diagnostics explain endpoint, protocol, auth and model capability separately.
- Backup/restore and lifecycle actions expose preflight, progress, terminal result and recovery path from M12.

## How to verify

- Component tests for policy/settings forms, capability states, secret fields and typed errors.
- Browser journeys for policy activation/rollback, conflict recovery, client diagnostic, backup/restore and
  diagnostics/audit links; operational lifecycle journeys only after M12 ownership is executed.
- Chromium/WebKit accessibility, keyboard/focus, zoom/narrow layout, reduced motion and CSP/console checks.
- Candidate visual captures for the Pool/System scene matrix; human review before baseline replacement.

## Verification cases

- Healthy/degraded/no-eligible-account Pool; valid/invalid/conflicting policy; rollback and restart.
- Supported/unsupported/unreachable/unauthorized client diagnostics and copy actions.
- Settings no-op/change/conflict/restart-required/write-only secret; backup create/restore corrupt/failure/success.
- Missing M12 capability, upgrade/rollback progress/failure/recovery, live disconnect and permission-safe errors.

## Required evidence

Browser traces, mutation/revision assertions, screenshots, accessibility report, clipboard-safe assertions,
secret/canary report, operational state matrix and `evidence/M11-T09/index.md`.

## Cleanup and rollback

Restore prior policy/settings via versioned APIs, remove isolated backups/profiles/downloads/captures and stop
child processes. Follow M12 rollback procedures for lifecycle operations; never update visual baselines silently.

## Result update

Update M11 IA/screen inventory and compatibility redirects; link M10/M12 results and M13-V07 acceptance.

## Completion condition

Pool and System workflows are complete, keyboard-operable, capability-truthful, revision/secret-safe and pass
the declared browser, accessibility, operational and human visual gates with recovery paths proven.
