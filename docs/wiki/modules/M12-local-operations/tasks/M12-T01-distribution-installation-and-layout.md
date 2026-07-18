# M12-T01 — Distribution, installation, and filesystem layout

Status: ready
Module: M12
Requirements: M12-R01, M12-R02, M12-R03
Depends on: accepted M01-T01/M01-V01 runtime/configuration/data-directory interface; accepted M09-T01/T02 and M09-V01/V02 writer, key, and permission interfaces; reviewed Phase 4 packet
Verified by: M12-V01, M12-V03

## What to build

Build the versioned distribution and installer contract that places the executable, runtime/UI assets,
service definition inputs, configuration, data, keys, logs, backups, diagnostics, and temporary files in
explicit upgrade-safe locations without depending on the source checkout or shell working directory.

## Scope

Included: candidate manifest consumption, integrity/version preflight, fresh/repeat/repair install,
interruption recovery, path resolution, executable/assets installation, service-definition inputs,
uninstall-with-data-preservation, and separately scoped purge. Excluded: service activation (T04), product
upgrade orchestration (T06), and final release packaging acceptance (V03/M13).

## Expected behavior

- The installed command identifies package/runtime/UI/schema/config/API/event versions and artifact digest.
- Repeating or repairing the same version converges without duplicate state or lost user data.
- Failed preflight or interrupted staging leaves the previous install usable or a truthful recoverable state.
- Uninstall removes owned program/service artifacts while preserving user data, configuration, keys, logs,
  backups, and diagnostics; purge requires a separate explicit target list and action.
- Unsafe, colliding, symlinked, wrongly owned, unwritable, corrupt, or incompatible paths/payloads fail
  before protected state changes.

## How to verify

Install from the produced artifact into isolated explicit roots without the source checkout present. Run
fresh, repeated, repair, interrupted, corrupt, incompatible, collision, permission, uninstall, reinstall,
and purge rehearsals; inventory every created/retained/removed path and compare it to the manifest.

## Verification cases

Supported environment/architecture; missing runtime; wrong digest; partial payload; current install;
differing version present; read-only parent; wrong owner; unsafe symlink/traversal; CWD independence; asset
lookup; repeat/repair idempotency; interrupt before/after switch; default uninstall preservation; scoped
purge refusal/success; unrelated-file preservation.

## Required evidence

Artifact and install manifests, exact commands, environment/version inventory, path/permission inventories,
interruption matrix, install/repair/uninstall/purge results, digest comparison, redaction scan, defects, and
`evidence/M12-T01/index.md`.

## Cleanup and rollback

Use isolated resolved roots and explicit test service names. Remove only manifest-owned test artifacts,
restore the prior installed payload after failure cases, and prove unrelated files and retained user data
were unchanged.

## Result update

Update M12 install/layout decisions, supported environment candidates, T02/T03/T04/T06 inputs, Phase 4
readiness, and requirement coverage without marking any untested environment supported.

## Completion condition

M12-V01 accepts installation/layout behavior and M12-V03 later confirms that the same contract packages the
complete immutable release payload; failures leave no ambiguous ownership or unrecoverable partial install.

