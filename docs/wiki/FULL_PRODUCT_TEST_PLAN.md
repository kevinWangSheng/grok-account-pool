# Full-product execution and verification test plan

Status: planned, not executed
Scope: complete product parity beyond Dashboard
Owners: M13-T06 implementation; M13-V07 independent acceptance
Related: [Full-product parity](CODEXLB_FULL_PRODUCT_PARITY.md),
[execution packet](FULL_PRODUCT_EXECUTION_PACKET.md), [Dashboard test plan](DASHBOARD_TEST_PLAN.md)

## 1. Purpose and acceptance boundary

This plan verifies the complete Grok account-pool product: shared shell, Dashboard, Accounts, Reports,
Activity, Pool and System. Dashboard truth remains governed by `DASHBOARD_TEST_PLAN.md` and M13-V06; this
plan consumes that accepted packet and defines all non-Dashboard and cross-product verification.

Planning this matrix does not claim that any command, browser journey, real-account call, lifecycle action or
visual review has run. M13-V07 is accepted only against one immutable candidate after every mandatory gate,
including the applicable M12 operational gates, passes.

## 2. Test identifiers and result rules

| Prefix | Area |
|---|---|
| `PRD-SHL` | shared shell, navigation, status and compatibility redirects |
| `PRD-ACC` | Accounts and OAuth lifecycle |
| `PRD-RPT` | Reports and historical Usage |
| `PRD-ACT` | Requests, Sessions, Migrations and Audit |
| `PRD-POL` | Pool policy, decisions and health |
| `PRD-CLI` | local client access and compatibility diagnostics |
| `PRD-SYS` | settings, backups, diagnostics and live status |
| `PRD-OPS` | install, process lifecycle, upgrade and rollback |
| `PRD-XPG` | cross-page and source-to-DOM reconciliation |
| `PRD-A11Y` | accessibility, responsive input and reduced motion |
| `PRD-SEC` | security, privacy, CSP and redaction |
| `PRD-VIS` | visual candidate capture and human review |
| `PRD-PERF` | scale and responsiveness |
| `PRD-REAL` | capability-dependent real-account checks |

This plan contains 72 unique `PRD-*` IDs: 68 behavioral/operational/security/accessibility/performance cases
and four visual-control cases (`PRD-VIS-001`–`004`). Every result is `pass`, `fail`, `blocked` or `not-run`.
`skipped`, `quarantined`, `flaky-pass`, fixture-only
success, a newly accepted snapshot, or an unavailable M12 capability cannot be converted into `pass`.
Each ID maps to one command/procedure, fixture, expected oracle, artifacts and cleanup entry in the generated
manifest.

## 3. Deterministic fixtures

| Fixture | Required state and oracle |
|---|---|
| `FP-F00-empty` | no accounts/events/policies beyond defaults; all empty states are explicit |
| `FP-F01-one-account` | one active account, no history, default policy and known capability set |
| `FP-F02-two-lifecycle` | two pseudonymous accounts spanning active, expired, reauth, remove/re-add and reset times |
| `FP-F03-account-scale` | 100 visible accounts and 10,000 scheduler candidates with deterministic search/order/distribution |
| `FP-F04-report-history` | frozen 30-day request/token/cache/model/account/user-agent data with independent daily/total oracle |
| `FP-F05-causal-incident` | completed, failed, cancelled, retried and migrated requests with request/attempt/session/migration/audit graph |
| `FP-F06-policy` | versioned default/draft/active/rollback policies, fairness oracle, drain/cooldown/circuit/unknown capacity |
| `FP-F07-system` | settings revisions/conflicts/write-only secret, valid/corrupt backups and healthy/degraded diagnostics |
| `FP-F08-client` | supported/unsupported protocol/model plus reachable/unreachable/unauthorized upstream states |
| `FP-F09-failures` | delay, disconnect, schema drift, retained relation, disk/config failure and restart interruption |
| `FP-F10-scale` | 100k requests/events, 10k accounts, 365 daily buckets and accepted payload/page bounds |
| `FP-F11-canaries` | unique credential, email, prompt and response canaries prohibited from public/evidence surfaces |

Fixtures use a frozen UTC clock, isolated ports/storage/keys/config/browser profiles and deterministic IdP/
upstream processes. Independent oracles must not import production reducers, validators or selection formulas.

## 4. Layered execution gates

| Gate | Mandatory evidence | Failure meaning |
|---|---|---|
| FP-G0 static | format/lint/type/build, OpenAPI-client parity, link/task/test-ID checks | candidate or plan is structurally inconsistent |
| FP-G1 unit/property | reducers, schemas, filters, revisions, URL state, redaction and policy invariants | local logic cannot support contract |
| FP-G2 component/contract | all UI states, API positives/negatives, generated-client compilation | boundary or state rendering is wrong |
| FP-G3 integration | durable storage, concurrent ingestion/writes, restart and rollback | modules do not compose durably |
| FP-G4 assembled E2E | production entry path with public M10 client and deterministic dependencies | fixture-only behavior differs from product |
| FP-G5 browser operation | Chromium and WebKit pointer/keyboard/deep-link/download/reconnect journeys | operator workflow is incomplete |
| FP-G6 quality/security | a11y, responsive, CSP/console, redaction, scale and visual candidates | product quality/privacy gate fails |
| FP-G7 operational | M12 install/start/stop/restart/doctor/backup/upgrade/rollback | deployable product lifecycle is unproven |
| FP-G8 parity acceptance | immutable manifest, risk rerun and IA/visual human decision | product parity cannot be accepted |

`G0`–`G8` shorthand inside this document's case tables always means `FP-G0`–`FP-G8`; Dashboard gates retain
their separate `DSH-G0`–`DSH-G7` namespace and semantics.

M13-T06 must register stable repository commands for `verify:full-product:contract`,
`verify:full-product:component`, `verify:full-product:e2e`, `verify:full-product:browser`,
`verify:full-product:quality`, `verify:full-product:ops` and `verify:full-product:manifest`. These names are
an implementation contract deliberately distinct from existing `web:test:product`; the task may map them to existing
underlying suites, but the top-level commands and ID manifest must exist before M13-V07.

## 5. Shared shell and route compatibility

| ID | Level | Procedure and pass oracle |
|---|---|---|
| PRD-SHL-001 | G2/G5 | desktop/narrow nav exposes Dashboard, Reports, Accounts, Activity, Pool, System in accepted order and labels |
| PRD-SHL-002 | G5 | old `/usage`, `/audit`, Settings/Backups/Diagnostics deep links redirect or adapt without losing resource/filter state |
| PRD-SHL-003 | G5 | reload, copied URL, back/forward and direct open preserve safe route/query state for every area |
| PRD-SHL-004 | G2/G4 | live/sync/version/account-serving status uses typed data and explicit stale/degraded/disconnected states |
| PRD-SHL-005 | G5 | theme/privacy controls persist according to contract and do not leak hidden values |
| PRD-SHL-006 | G5/G6 | global loading/error/404/offline/reconnect views retain navigation and recovery action |

## 6. Accounts and OAuth

| ID | Level | Procedure and pass oracle |
|---|---|---|
| PRD-ACC-001 | G2/G4 | empty, 1, 2, 100-account list reconciles exact state/count/capability/load and stable search/order |
| PRD-ACC-002 | G4/G5 | automatic OAuth add follows pending/authorized/failed/cancelled/expired states and yields exactly one account |
| PRD-ACC-003 | G4/G5 | manual OAuth flow validates input, survives refresh where supported and never exposes credential material |
| PRD-ACC-004 | G4/G5 | expiry and invalid-grant lead to reauthorization; success restores eligibility without changing identity |
| PRD-ACC-005 | G4/G5 | detail shows typed plan/workspace/capability/quota/health/load/session/request/usage fields with provenance |
| PRD-ACC-006 | G4/G5 | enable, disable, drain, probe and allowed account controls have confirm/progress/result/recovery behavior |
| PRD-ACC-007 | G4/G5 | remove/re-add respects binding and migration contracts and leaves an auditable lifecycle trail |
| PRD-ACC-008 | G3/G5 | concurrent update conflict preserves input, reloads current revision and never applies a silent last-write win |
| PRD-ACC-009 | G2/G5 | unknown/stale/partial quota or capability is labeled and never displayed as authoritative zero/availability |

## 7. Reports

Cost is absent until M07 accepts an authoritative Grok cost source. Tests must fail if an unsupported cost is
fabricated or inferred from token counts.

| ID | Level | Procedure and pass oracle |
|---|---|---|
| PRD-RPT-001 | G1–G4 | 1d/7d/30d/custom range totals and buckets equal the independent request/token/cache oracle |
| PRD-RPT-002 | G2/G5 | account/model/user-agent/state filters compose, serialize into URL and survive reload/back/forward |
| PRD-RPT-003 | G2/G5 | summary, comparison, daily charts, distributions and table reconcile for the same range and filters |
| PRD-RPT-004 | G2/G5 | hover/focus/legend/table alternatives expose exact chart values by mouse and keyboard |
| PRD-RPT-005 | G2/G4 | empty/zero/missing/stale/partial/retained data remain semantically distinct |
| PRD-RPT-006 | G3/G4 | timezone and UTC bucket boundaries, late events and concurrent ingestion do not double count or drift |
| PRD-RPT-007 | G5 | historical `/usage` route preserves its selected range/filter and resolves into Reports |

## 8. Activity investigation

| ID | Level | Procedure and pass oracle |
|---|---|---|
| PRD-ACT-001 | G2–G5 | Requests list/detail supports typed filters, stable pagination, copied deep links and exact outcomes |
| PRD-ACT-002 | G4/G5 | completed/failed/cancelled/retried request traverses attempts, session, account, usage and audit in both directions |
| PRD-ACT-003 | G4/G5 | cooldown migration traverses source/target/session/migration/decision/audit with one coherent chronology |
| PRD-ACT-004 | G2/G5 | Sessions show active/closed/interrupted/migrated states and related requests without invented active counts |
| PRD-ACT-005 | G2/G5 | Migrations show eligibility, trigger, transaction state and failure/recovery without claiming replay safety falsely |
| PRD-ACT-006 | G2/G5 | Audit list/detail/filter/export is under Activity and the old direct route remains compatible |
| PRD-ACT-007 | G3/G5 | retained/missing/corrupt relation displays explicit availability reason and preserves remaining causal context |
| PRD-ACT-008 | G3/G5 | live updates/reconnect do not reorder the inspected row, lose filters or duplicate records |

## 9. Pool policy and decisions

| ID | Level | Procedure and pass oracle |
|---|---|---|
| PRD-POL-001 | G1–G5 | default policy round-trips with type/bounds/source/effective values and immutable version |
| PRD-POL-002 | G2–G5 | invalid draft is side-effect free and returns field-level validation; valid activation is atomic/audited |
| PRD-POL-003 | G3/G5 | concurrent revision conflict preserves draft and supports explicit reload/reapply |
| PRD-POL-004 | G3–G5 | rollback creates a new version, survives restart and never rewrites decision history |
| PRD-POL-005 | G1/G3 | priority/weight/capacity/load changes meet independent 0/1/2/10/100/10k distribution/fairness oracles |
| PRD-POL-006 | G3–G5 | sticky/drain/cooldown/circuit/probe changes preserve existing-binding semantics and explain exclusions |
| PRD-POL-007 | G2–G5 | healthy/degraded/no-eligible/overloaded states reconcile aggregate cards with immutable decisions |
| PRD-POL-008 | G2/G4 | no scheduled-prompt automation, proxy-pool or model-source control appears as partial hidden behavior |

## 10. Client access and System

| ID | Level | Procedure and pass oracle |
|---|---|---|
| PRD-CLI-001 | G2/G5 | client page exposes copy-safe loopback endpoint/model/protocol guidance but never credentials |
| PRD-CLI-002 | G3–G5 | diagnostics distinguish reachable, compatible, authenticated and model-capable states |
| PRD-CLI-003 | G2/G4 | unsupported remote API-key/firewall/guest features are absent and not advertised by schema |
| PRD-SYS-001 | G2–G5 | settings render type/default/effective/source/bounds/sensitivity/revision/restart metadata exactly |
| PRD-SYS-002 | G3/G5 | no-op/change/conflict/restart-required flows preserve revision rules and actionable recovery |
| PRD-SYS-003 | G2–G6 | write-only secret accepts replacement but never round-trips into API, DOM, URL, log or evidence |
| PRD-SYS-004 | G3–G5 | backup create/list/restore succeeds in isolation; corrupt/incompatible backup fails before mutation |
| PRD-SYS-005 | G3–G5 | Diagnostics truthfully reports process/config/storage/upstream health and redacted export |
| PRD-SYS-006 | G3/G5 | live status disconnect/reconnect and audit links preserve state and do not invent health |

## 11. Cross-product, quality and scale

| ID | Level | Procedure and pass oracle |
|---|---|---|
| PRD-XPG-001 | G4/G5 | account add → Pool eligible → request → session → Reports/Activity/Audit values reconcile |
| PRD-XPG-002 | G4/G5 | account expiry → failure → reauth → recovery changes every affected area consistently |
| PRD-XPG-003 | G4/G5 | cooldown → migration → decision → Activity/Reports/account detail preserves identity and counts |
| PRD-XPG-004 | G3–G5 | policy/settings change → restart retains effective version, status and audit record |
| PRD-XPG-005 | G4/G5 | deletion/retention does not create dangling navigation or reinterpret missing data as zero |
| PRD-A11Y-001 | G5/G6 | all primary journeys complete with keyboard only; focus order/return/visible focus are deterministic |
| PRD-A11Y-002 | G6 | no serious/critical axe findings; landmarks, names, status/live regions and table/chart alternatives pass |
| PRD-A11Y-003 | G6 | 200% zoom and 390x844 layout have no blocking horizontal overflow or hidden action |
| PRD-A11Y-004 | G6 | reduced motion disables nonessential animation without hiding status change |
| PRD-SEC-001 | G2–G6 | `FP-F11-canaries` absent from API/log/URL/DOM/a11y tree/clipboard/screenshot/download/evidence |
| PRD-SEC-002 | G5/G6 | zero unexpected console errors, CSP violations, mixed content or external credential-bearing requests |
| PRD-SEC-003 | G2–G5 | malformed ID/filter/cursor/schema/error content cannot inject markup or expose internals |
| PRD-PERF-001 | G3/G6 | accepted p95 API/page/interaction budgets pass for `FP-F03` and `FP-F10`; budgets are recorded before run |
| PRD-PERF-002 | G5/G6 | long lists/charts remain responsive and pagination/virtualization preserves accessibility and exact totals |

## 12. Operational and real-account verification

| ID | Level | Procedure and pass oracle |
|---|---|---|
| PRD-OPS-001 | G7 | clean install produces declared files/config/permissions and `status`/`doctor` agree with actual process state |
| PRD-OPS-002 | G7 | start/stop/restart/crash/autostart retain durable account/policy/settings state and clear stale process metadata |
| PRD-OPS-003 | G7 | backup/restore on installed target restores exact compatible state and rejects corrupt/incompatible input |
| PRD-OPS-004 | G7 | upgrade preserves state/config/contracts and reports progress/version truthfully |
| PRD-OPS-005 | G7 | failed upgrade rolls back to healthy previous version with preserved data and client compatibility |
| PRD-REAL-001 | G8 | accepted real account classes complete add, request, continuation, expiry/reauth and removal with redacted evidence |
| PRD-REAL-002 | G8 | live service quota/capability fields are shown only when their owning evidence task accepted them |

`PRD-OPS-*` consumes M12-T01–T07 and M12-V01–V03; it does not duplicate their procedures. `PRD-REAL-*`
runs only with explicit execution authorization and isolated test accounts. Real account count is a fixture,
not a supported-product limit.

## 13. Exact visual candidate matrix

Capture the following 18 scenes in light and dark themes at `1280x900` and `390x844`, for 72 candidate
images per browser-review candidate. Chromium is the pixel-reference browser; WebKit repeats semantic layout
and captures only failures unless the reviewer requests a complete second set.

1. Shell normal; 2. shell degraded/offline; 3. Accounts list; 4. account detail; 5. OAuth pending/error;
6. Reports ready; 7. Reports empty/partial; 8. Activity requests/detail; 9. Activity session/migration;
10. Activity audit; 11. Pool healthy; 12. Pool degraded/no eligible; 13. Pool policy edit/conflict;
14. Client access/diagnostic; 15. Settings normal/conflict; 16. Backups restore preflight; 17. Diagnostics
degraded; 18. global error/404.

| ID | Pass oracle |
|---|---|
| PRD-VIS-001 | capture metadata includes candidate hash, route, fixture, theme, viewport, browser, commit and timestamp |
| PRD-VIS-002 | automated geometry/diff thresholds are predeclared and deliberate below/above-threshold mutations prove the detector |
| PRD-VIS-003 | semantic DOM/a11y assertions pass independently of pixel result |
| PRD-VIS-004 | human reviewer accepts/rejects each changed scene and records reason; no script self-accepts candidates |

The 72 images remain candidate evidence until the human visual gate. Existing baselines are not overwritten by
test execution, `--update-snapshots`, regeneration or a successful pixel threshold alone.

## 14. Browser journey run order

Use a fresh isolated profile for each numbered journey and retain trace/video/screenshot only after redaction:

1. Shell/deep-link/theme/privacy and degraded reconnect.
2. Add two accounts, inspect detail, expire/reauth, drain, remove/re-add.
3. Generate frozen history; filter Reports; reconcile chart/table; open related account/activity.
4. Follow failed request and migrated request across request/session/migration/account/usage/audit.
5. Validate/activate/conflict/rollback Pool policy; verify distribution and restart persistence.
6. Copy client setup; run compatible/incompatible/unreachable diagnostics.
7. Change settings with conflict/write-only secret; backup, corrupt restore, valid restore and diagnostics.
8. Execute the installed-product lifecycle/upgrade/rollback journey when M12 is accepted.
9. Repeat the primary happy and recovery paths keyboard-only in Chromium and WebKit.
10. Capture the exact visual matrix and stop at the human visual gate.

## 15. Evidence layout and cleanup ledger

Raw traces, profiles, recordings, stores, credentials and candidate captures remain under ignored `.local/` or
test-result storage. Repository evidence contains sanitized summaries/hashes and links under:

```text
docs/wiki/modules/M13-testing-release/evidence/M13-T06/
  index.md
  manifest.json
  fixtures.md
  commands.md
  contract-component.md
  assembled-browser.md
  accessibility-security.md
  visual-review.md
  operational.md
  cleanup.md
```

Cleanup must stop all child processes, release ports, restore versioned policy/settings, remove isolated
accounts/config/database/keys/backups/profiles/downloads/captures and scan repository evidence for all canaries.
Cleanup failure fails the run even when behavioral assertions passed.

## 16. M13-V07 product-parity decision rule

Acceptance requires: M13-V06 accepted; every mandatory non-Dashboard and cross-product ID passes; M12-V01–V03
and `PRD-OPS-*` pass on the immutable parity candidate; `PRD-REAL-*` passes where an accepted requirement
depends on live service behavior; the IA/visual human gate is recorded; cleanup passes; MODULES, PROGRESS and
requirement coverage link the immutable evidence. Any unmet condition is a rejection or named blocker, not
justification to relabel the complete-product scope as Dashboard-only or an MVP.

M13-V07 is not the release decision. After it is accepted, M13-T02/M13-V03 independently bind the
distributable package, reproduce install/upgrade/rollback in a fresh release environment, run the declared
soak and apply the separate release human gate.
