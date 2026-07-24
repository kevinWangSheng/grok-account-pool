# Progress

Last updated: 2026-07-24

## Current execution state

The complete product scope and 13 major modules in `SYSTEM_PLAN.md` have been accepted as the top-level
planning baseline.

The codex-lb parity correction is now planned as a complete-product extension rather than a Dashboard-only
redesign. [CODEXLB_FULL_PRODUCT_PARITY.md](CODEXLB_FULL_PRODUCT_PARITY.md) records the checked source/current
surface mapping and exclusions; [FULL_PRODUCT_EXECUTION_PACKET.md](FULL_PRODUCT_EXECUTION_PACKET.md) adds
M04-T03, M08-T04/T05, M10-T06–T09, M11-T06–T09 and M13-T06/V07; and
[FULL_PRODUCT_TEST_PLAN.md](FULL_PRODUCT_TEST_PLAN.md) fixes the non-Dashboard/cross-product fixtures,
`PRD-*` cases, browser journeys, 72-image visual-candidate matrix, M12 operational consumption and final
acceptance rule. Extension execution has now started: M04-T03, M08-T03 and M10-T06 are executed with fresh
task-level review passed; M07-E03/V03 accepted one clean, restricted CLI OAuth source contract and made
M07-T03 ready. The M13-V06/V07 assembled, browser, visual and human acceptance gates remain open; no
installation, release or visual-baseline approval is claimed.

The independent planning eval's 16 findings and eight contradictions were reconciled in
[FULL_PRODUCT_EVAL_REMEDIATION.md](FULL_PRODUCT_EVAL_REMEDIATION.md). That correction removed the M13-V07
self-verification cycle, normalized readiness/status/dependency language, separated V07 parity acceptance
from V03 release acceptance, fixed metric/live-event ownership and recorded the exact 76 Dashboard/72
full-product test-ID counts. This is documentation validation, not execution evidence.

### R2 batch 1 — request-list defect pass (executed 2026-07-24)

R2 (owner walkthrough 2026-07-24, [CODEXLB_ALIGNMENT_R2_HANDOFF.md](CODEXLB_ALIGNMENT_R2_HANDOFF.md))
batch 1 executed as a result-update pass on the executed M10-T06/M11-T06 tasks (sections "R2 batch 1
result update" in both task files). Request list/detail DTOs now carry account (pseudonym + label with
privacy-blur; owner decision 2026-07-24), model, per-category tokens incl. cached, duration, attempt
count and failure class from `request_operational_facts` plus index-covered lookups (no N+1); order
stays server-fixed newest-first matching the audited codex-lb behavior (owner decision: no sortable
columns; the observed defect was the Dashboard caller omitting `sort=-receivedAt`); the Dashboard
event-stream block is replaced by the shared codex-lb-parity Request Logs table; JSONL export strips
labels. Gates 2026-07-24: Node 400/400, tsc/build/CSP/evidence clean, fixture 98 passed (m12's 6
failures reproduce on the pre-change baseline — pre-existing), product 20/20 (one baseline-reproducing
webkit flake), journeys 22/22. Visual candidates regenerated for dashboard/requests only; human visual
gates and M13-V07 acceptance remain open. Batch 1 addendum: a Plan badge column was added on owner
review. R2 batch 2 (M10-T05/M11-T05) moved to ready with the 2026-07-24 R2 parity addenda; batches
3–4 (account detail usage panes, M10-T07/M11-T07 usage report) remain draft.

### R2 batch 2 — Dashboard snapshot + codex-lb layout (executed 2026-07-24)

Executed in order M08-T03 result update → M10-T05 → M11-T05 per the R2 parity addenda (sections
"R2 batch 2 result update" in the three task files; evidence in `M10-management-api/evidence/
M10-T05` and `M11-web-management-ui/evidence/M11-T05`). Backend: `aggregateWindow` buckets gained
per-bucket tokens + average latency (same source rows); `GET /dashboard?timeframe=1d|7d|30d`
(default 7d) now returns the typed `grok-pool-dashboard-snapshot/v1` body composed inside one
reentrant `readSnapshot` boundary — operational KPIs/trends/comparison (M08), pseudonymous quota
windows/aggregates and prerequisites-gated projections (M07, plan via the tier-label fallback),
typed `unavailable[]`; legacy `usage`/`capacity` fields removed with contract/client regenerated
(49 ops). UI: DashboardV3 rebuilt to the codex-lb block layout (5 sparkline KPI cards with Δ
badges — error-rate bad-up red is the recorded deviation; Credits card + observed-periodKind
donuts + pace card; accounts grid with plan badges/usage bars/reset countdowns/persisted sort;
batch-1 request logs; StatusBar obs-time + version; 5s poll kept + 30s snapshot refetch). Fixture
server serves the schema-validated snapshot in every state. Gates 2026-07-24: Node 404/404 (incl.
new `m10-t05-dashboard-snapshot` 4/4), tsc/build/CSP/evidence/contract clean, fixture 104 passed
(the 6 m12-operations failures remain the documented pre-R2 baseline), product 19/20 + known
webkit toast flake (passes solo), journeys 24/24 (new J11 dashboard-snapshot journey; J7 updated
to the new accounts-header semantics). Owner visual walkthrough passed 2026-07-24 (fixture + restarted
real pool); dashboard baselines promoted from the M11-T05 candidates. M13-V06 non-visual checks
stay open.

### R2 batch 3 — account detail usage panes (executed 2026-07-24)

Planned and executed same-day after owner sign-off on the four decisions (credits substitution;
honest-gap trend; routing dropped; exclusions incl. auth export). Fresh codex-lb account-detail
audit fixed the spec (trend = quota REMAINING-percent, Token Status = OAuth health) — no new M10
contract surface or storage query was needed; the only contract change declares getQuotaHistory's
already-implemented Cursor/Limit params. New `web/src/components/account-usage.tsx` panes (Usage
card, 7-day remaining-% trend from paged quotaHistory, Token status) merged into the AccountsV3
detail (M11-T06 "R2 batch 3 result update"). Same commit: owner-feedback density polish across the
dashboard/request-logs, and an M10-T05 composer fix aggregating periodKind-null quota windows (the
live pool's empty Credits card defect). Gates: Node 405/405, fixture 106 (+6 pre-existing m12),
product 20/20, journeys 24/24, tsc/build/CSP/evidence/contract clean; verified live on the real
pool and owner-accepted in a live walkthrough. Follow-up commit 62068db added chart entrance
animation (reduced-motion gated) and visual softening on two rounds of owner feedback. Batch 4
(Usage Report) remains unplanned — codex-lb Cost Report field-level audit is its hard
prerequisite.

### Parity-extension task status

These are individual task states, not compressed module completion claims:

| Slice | Task | Status |
|---|---|---|
| Dashboard | M07-E02 | in-progress; observed source evidence has an unresolved two-lineage provenance defect |
| Dashboard | M07-V02 | in-progress; fresh verification rejected the mixed capture lineage |
| Dashboard | M07-E03 | accepted; one clean four-route lineage, zero refreshes and zero retries |
| Dashboard | M07-V03 | accepted; restricted provider/account-class source decisions independently verified |
| Dashboard | M07-T03 | executed 2026-07-24; awaits M13-V06 |
| Dashboard | M08-T03 | executed; R2 batch-2 result update (per-bucket tokens/latency) executed 2026-07-24; awaits M13-V06 |
| Dashboard | M10-T05 | executed 2026-07-24 (R2 batch 2); awaits M13-V06 |
| Dashboard | M11-T05 | executed 2026-07-24; owner visual walkthrough passed (dashboard baselines accepted); M13-V06 non-visual checks open |
| Dashboard | M13-T05 | ready |
| Dashboard | M13-V06 | draft |
| Full product | M04-T03 | executed; task-level review passed; awaits M13-V07 |
| Full product | M08-T04 | executed 2026-07-24; awaits M13-V07 |
| Full product | M08-T05 | ready |
| Full product | M10-T06 | executed; task-level review passed; awaits M13-V07 |
| Full product | M10-T07 | draft |
| Full product | M10-T08 | draft |
| Full product | M10-T09 | draft |
| Full product | M11-T06 | executed 2026-07-24 incl. R2 batch-3 usage panes; awaits M13-V07 and human gates |
| Full product | M11-T07 | draft |
| Full product | M11-T08 | draft |
| Full product | M11-T09 | draft |
| Full product | M13-T06 | ready |
| Full product | M13-V07 | draft |

The 2026-07-21 execution batch used independent producer and fresh-review passes. M04-T03 now has versioned
Pool policy activation/rollback, effective per-account admission limits, complete immutable decision replay
and reconciled decision analytics. M08-T03 now has transaction-maintained request/session facts and
forced-aggregate-miss p95 of 12.357/46.415/83.475 ms for 1d/7d/30d on the declared 100,000-request dataset.
M10-T06 now exposes bounded operator account/OAuth/detail projections and account-filtered related pages; the
current 49-operation registry is exactly 45 M10-V01-accepted baseline operations, post-baseline
`getCliConnection`, and three executed M10-T06 operations—not 49 accepted operations.

M07-E02 is not accepted. Independent V02 review found two retained capture lineages: the original 03:53Z
attempt/bundle lineage and a 03:55Z raw-wrapper lineage. Their GET bodies agree, but the minimal response and
refresh metadata do not; current evidence therefore cannot prove the claimed four-request provenance or
authorization compliance. Both E02 and V02 remain `in-progress`, and all retained private material is
preserved as incident history.

The separately authorized M07-E03 clean run completed once with run ID
`df359635-3cd0-4596-83c2-f79a01ab2880`: three required GETs plus one conditional non-stored minimal response,
one attempt per route, zero credential refreshes and zero retries. Independent M07-V03 replayed no upstream
request and reconciled all four raw captures to their sanitized metadata and completion marker. It accepts
billing-period metadata and the subscription label only for the observed CLI OAuth account class; numeric
billing/history fields, cost ticks and rate-limit limit/remaining shapes remain conditional under explicit
unit/window restrictions. Reset headers, plan-specific exhaustion, cross-account stability, Web SSO and API-key
behavior remain unverified. M07-T03 is therefore `ready` only for this restricted contract.

Current code also contains an unaccepted UI spike/transition state: `web/spike.html` and `web/src/spike/`
form a second Vite entry; shadcn/Radix/Tailwind-v4 components exist under `web/src/components/`; and the
legacy `Accounts.tsx`, `System.tsx`, `Pool.tsx`, `Requests.tsx` and `Sessions.tsx` page files are not imported
by the current `web/src/App.tsx`. These facts do not prove parity completion and must be reconciled or removed
only by an authorized implementation task; this planning pass does neither.

Phase 1 execution and M13-V01 verification are complete. M13-T01/V02, M02-E03, M07-E01, and M13-V01 are
accepted. M02-E01, M02-E02, M03-E01, M05-E01, and M06-E01 were initially executed to their declared
fixture boundary and blocked after adversarial review. The later two-account follow-up accepted conditional
D04 text portability and the bounded D06 matrix; remaining unknown behavior is not treated as a production
contract. Evidence and follow-up gates are recorded in `DISCOVERY.md`.

Phase 2 production-backend local execution has completed after its planning packet was reviewed. Its scope,
evidence gates, task order, entry/exit criteria, and full test strategy are in [PHASE2.md](PHASE2.md) and
[PHASE2_TEST_PLAN.md](PHASE2_TEST_PLAN.md). M13-T03 is `executed`; the local assembled, real D04/D06 text,
and destructive D08 packets pass, and M13-V04 accepts Phase 2. Other Phase 2 tasks retain their exact evidence and
interface gates. M02 has explicit D01/D05 follow-up evidence tasks, a versioned draft protocol contract, and
separate forwarding, streaming, and client-correlation implementation tasks.

M02-E04/E05 and M02-V02 accepted the wrapper identity and rejected the legacy proxy transport. Grok CLI
0.2.93 has a pre-request wrapper identity contract for new/concurrent/resume/fork/source/continue launches.
M02-T02 replaced the rejected transport rather than narrowing or weakening its thresholds.

M02-T01/T02/T03 and M02-V01 are accepted. The production adapter owns safe request mutation, non-stream
framing, typed errors, usage/source quality, redacted normalized events, bounded drain-aware streaming,
linked cancellation, and validated pre-selection wrapper identity with no default fallback. Independent
verification passed 26 M02 cases and seven real Grok processes against a synthetic upstream. It reproduced
exact 8/32/64 MiB wire, a 24,510,464-byte 64 MiB RSS delta, 0.2075855152 memory slope, 22.163709 ms
100-run cancellation p99, and descriptor delta -4 under unchanged gates. The client's native session
header remains unusable because it is empty early and changes later.

M01-T01/T02 are executed and M01-V01 is accepted against the v4 M09 writer/schema boundary. Typed/source-attributed
configuration, owner-only cross-process writer leasing, schema preflight, deterministic startup/rollback,
live/ready/degraded health, bounded drain and forced cancellation, reverse module closure, redacted runtime
diagnostics, and separate model/management route profiles are composed with the production HTTP gateway.
The gateway durably links sessions, scheduling, attempts, scoped credentials, streaming, usage, recovery
decisions, and content-free events. An independent 100-request/10-account verifier reconciles every graph
row and holds upstream concurrency at or below 32.

M05-E02 is accepted after two isolated real-client/synthetic-upstream runs. The 0.2.93 wrapper resolves
D02 before selection across process restart, resume, continue, concurrency, and fork. D03 is conditionally
complete for uncompressed text flows: later bodies contain exact prior user/assistant turns, fork inherits
source history, and later source continuation excludes fork-only turns. Tool/compaction context remains
unknown. The later two-account real follow-up accepted bidirectional cumulative uncompressed text
continuation; tool/compaction portability remains unknown and fail-closed.

The credential-bearing prototype `accounts.json` was found mode 0644 during the current Phase 2 audit. It
is now mode 0600, startup hardens existing stores, atomic replacements are created mode 0600 and fsynced,
and an actual-process regression test covers the permission correction. This legacy prototype store remains
plaintext and is not the Phase 2 credential vault; the Phase 2 M09 encryption/key lifecycle is implemented
and verified separately below.

M09-T01 is executed using Node's built-in SQLite. The complete strict v4 Phase 2 schema represents arbitrary
accounts, opaque credential references, conversations/bindings, turns/requests/attempts, quota/usage,
OAuth/refresh state, scheduler decisions/admissions/health, session recovery/links, sequenced migrations,
events/audits, settings, idempotency, and entity leases. Tests include
0/1/2/10/100 accounts, exact semantic deduplication, stale CAS conflicts, real second-process exclusion,
rollback after each of six graph writes, SIGKILL at each of six transaction checkpoints, restart, immutable
audits, and credential/content canaries. M09-V01 is accepted; conditional D04 behavior is represented
without widening unknown context classes, and destructive D08 remote behavior is accepted by M03-V02.

M03-T01 and M03-V01 are accepted for arbitrary-count account controls. Zero/1/2/10/100 accounts, all 16
administrative transition cells, label/priority/weight bounds, binding-safe drain/disable/remove, CAS,
exact idempotency, pseudonymous immutable audit, rollback, and restart pass 13 combined implementation and
independent-verifier cases. M03-T02 is now executed locally: PKCE/OIDC callback validation, encrypted
restart-safe state, atomic identity/account/credential/metadata commit, sequential and concurrent identity
deduplication, refresh coalescing, durable generation recovery at two actual SIGKILL boundaries, metadata
freshness, shared master-key rotation, and cleanup pass 14 focused cases. M03-V02 is accepted after the
disposable account rotated, was revoked, rejected as `invalid_grant`, deduplicated on reauthorization, and
refreshed successfully with another rotation.

M08-T01/T02 and M08-V01 are accepted. The versioned 25-type event catalog, protocol/audit normalization,
correlation/causality, semantic idempotency, keyed pseudonyms, signed stable snapshot cursors, filters,
reference-safe bounded retention, sanitized bounded export, diagnostics, and live resume/backpressure/gaps
pass 23 cases including four independent oracles. A 10,000-row/100-query run measured 0.828167 ms p99
against the predeclared 50 ms bound and 32,663.70 ingested rows/s. The accepted M13-V04 assembled check
confirmed the M04–M07 producer wiring.

M07-T01/T02 and M07-V01 are accepted for the D07-supported and explicit-unknown boundary. The ledger
(introduced in schema v2 and retained in current v4) keeps account/request/attempt/conversation/model/time attribution, all token categories, source,
quality, freshness, reset and non-branching immutable corrections. Aggregates select active correction
leaves; scheduler snapshots enforce authoritative precedence and stale/reset degradation; projections need
two positive-time observations and remain derived/estimated outputs that cannot override capacity. Fourteen
M07 cases pass, including 0/1/2/10/100 accounts, all eight capacity classes, 1,001-row pagination,
interleaved committed reads/writes, restart, M08 pseudonymous event mapping, and independent raw-row
recomputation. Real plan-specific exhaustion/reset remains unknown; M13-V04 accepted the assembled
integration without widening that external-data boundary.

M09-T02 is executed under the accepted local D08 safety boundary. Schema v4 separates AES-256-GCM
credential envelopes from general records and binds ciphertext to account, generation, and key version.
The explicit owner-only file key source, optional refresh replacement, access cache, generation CAS,
all-record credential/OAuth-envelope key rotation, retirement, tamper/wrong/missing-key failure, and logical
deletion pass the focused security suite. This does not claim xAI remote revocation or server rotation.
M09-V02 remains paired with T03 backup/restore verification.

M09-T03 is executed and M09-V02 is accepted. Authenticated owner-only backup bundles, v2-to-v3-to-v4 and
v3-to-v4 migration,
integrity/foreign-key validation, conservative four-phase restore journaling, external-key credential
verification, unsupported/corrupt rejection, and old-vs-new recovery pass injected faults and seven real
SIGKILL checkpoints. Independent byte/HMAC/table-row oracles match restored state and rejected bundles
leave active state unchanged. M09-V01/V02 are accepted; stale writer locks are never auto-deleted.

M04-T01/T02 are executed and M04-V01 is accepted. Candidate construction records every lifecycle, capability, capacity,
quality/freshness, load, manual, and recovery reason; deterministic priority/weighted selection supports
10,000 accounts. The measured 10,000-account p99 is 4.537709 ms against 50 ms, and 100,000 selections at
weights 1:2:7 produced exact 10%/20%/70% shares. Durable affinity, per-account/global admission, bounded
FIFO queue, timeout/cancellation/overload, drain/disable, cooldown/circuit/probe, restart, 100-account load,
and three real SIGKILL transaction points pass. D04 ownership remains outside scheduler-owned claims.

M05-T01/T02 are executed locally. Wrapper client/conversation/turn/parent identities drive durable
new/continue/resume/fork state; hashed upstream mappings reject collisions; a partial unique index prevents
overlapping active turns; duplicate turns are idempotent; context and ownership remain explicit. One hundred
unrelated conversations stay distinct. Usage/migration links and cleanup preserve structural history. Four
actual SIGKILL boundaries either roll back all session state or recover a committed running turn as failed,
never completed. Nine implementation/independent cases pass. M05-V01/V02 are accepted after six real
two-account wrapper flows established bidirectional conditional text portability with no 401/403 denial.

M06-T01/T02 are executed locally. Typed failures feed a versioned Cartesian decision engine; every
automatic action requires no output, no side effect, proven replay safety, complete cumulative uncompacted
context, bounded attempts, and the relevant source/target/ownership facts. Durable migration records
sequenced proposed/eligible/reconstructing/ready/committed or manual/failed transitions. Reconstruction
proofs are structural, active turns block commit, and binding/state/history are one transaction. Four real
SIGKILL commit points preserve source before commit and expose target only after commit. Nine focused cases
pass. M06-V01 accepts the conditional real text portability cell while keeping every tool, compacted,
post-output, side-effect, and unknown cell manual, terminal, or fail-closed.

Phase 3 implementation and automated assembled verification are complete over the accepted Phase 2 backend.
M10-T01–T04 expose the canonical 45-operation v1 contract through the protected same-origin runtime;
M10-V01 is accepted. M11-E01/V02 remain the accepted React/TypeScript/Vite architecture, M11-T01–T04 are
executed, and the fixture plus assembled Chromium/WebKit suites cover every operation, critical OAuth/
account/download/restore workflow, accessibility, responsive behavior, live delivery, privacy, and
thresholds. The real assembled large run additionally traverses exactly 1,000 accounts, 10,000 requests,
1,000 sessions, and 10,000 events; request-list p95 was 5.0105 ms, bounded pages stayed below 1 MiB, and
100 rendered request cards used 2,073 DOM nodes. M11-V01 and M13-V05 are intentionally not accepted until the explicit human visual and
screen-reader gate is completed.

The M11 Web Management UI was reimplemented (2026-07-18) against the approved redesign package in
`docs/wiki/modules/M11-web-management-ui/redesign/` (Direction C — Instrument, paired light/dark themes).
The protocol layer (generated 45-operation client, protection-token/If-Match/idempotency/actor mutation
guards, SSE LiveCoordinator, LRU+TTL snapshot cache) is preserved; the UI layer, the fixture harness, and
all three Playwright suites were rewritten to the new information architecture (7 tabs, 10 routes, 13
shared data states, `data-surface` anchors). Automated verification: Node 269/269, fixture suite 48/48,
assembled product suite 18/18, scale suite 1/1; axe runs now cover both themes at two viewports; the A3
assertion mapping table and the A–E evidence pack live in `redesign/test-migration-mapping.md` and
`evidence/M11-REDESIGN/`. The F-group human visual/screen-reader gate (review-rubric.md) remains open for
the product owner, so M11-V01 stays unaccepted.

Phase 4 local-operations and final-release planning is now complete. [PHASE4.md](PHASE4.md),
[PHASE4_TEST_PLAN.md](PHASE4_TEST_PLAN.md), and [PHASE4_READINESS.md](PHASE4_READINESS.md) define M12-R01–R16,
M12-T01–T07, independent M12-V01–V03, and Phase 4 ownership of M13-T02/V03. M12-T01 is `ready` from the
accepted M01/M09 interfaces; T02–T06 can become ready through their own predecessors while Phase 3 runs.
T07/V02 wait for their exact M10/M11 operational tasks, and V03 plus M13-T02/V03 wait for M13-V05 and one
immutable complete M01–M12 release candidate. No Phase 4 implementation, operational test, installation,
upgrade, soak, or release action has run.

The final local Phase 2 regression is 229/229. Evidence coverage reports 88 requirements and 52 tasks with
no errors or secret findings; the Phase 1 audit remains green. Focused M03/M05/M06 and both real D04/D08
packets pass. M13-V04 accepts Phase 2.

The current 2026-07-21 combined worktree gate passes 352/352 Node tests. Syntax checks, the 49-operation
management contract/registry/generated client, TypeScript, production Web build, CSP scan and the 16/16
Phase 3 harness pass. Current evidence coverage is 132 requirements / 95 tasks with zero coverage errors and
zero secret findings. These gates support task-level `executed` status only; they do not substitute for
M13-V06/V07, visual/screen-reader review, operations verification or release acceptance.

## Module planning status

| Module | Detailed plan | Requirements | Tasks | Implementation status |
|---|---|---|---|---|
| M01 Backend foundation and request gateway | Phase 2 local complete | 9 implemented | T01/T02 executed; V01 accepted | assembled production gateway verified |
| M02 Grok protocol and client integration | production adapter accepted | 11 requirements | E03/E04/E05/V02 and T01/T02/T03/V01 accepted | accepted wrapper flows; M13-V04 accepted |
| M03 Account and OAuth management | Phase 2 accepted module | local and destructive real lifecycle accepted | T01/T02 and V01/V02 accepted | account/OAuth production path verified |
| M04 Multi-account pool and scheduling | Phase 2 accepted plus full-product extension executing | 9 accepted requirements | T01/T02/T03 executed; V01 accepted; T03 awaits V07 | configurable Pool task-level review passed |
| M05 Session and conversation continuity | Phase 2 accepted module | lifecycle/recovery and conditional D04 text portability accepted | E01/E02/T01/T02 executed or accepted; V01/V02 accepted | production state verified |
| M06 Failure handling and account migration | Phase 2 accepted module | bounded matrix and conditional real text portability accepted | T01/T02 executed; V01 accepted | production decision/migration path verified |
| M07 Quota, usage, and token accounting | Phase 2 accepted module plus restricted Dashboard source contract | R01-R08 accepted within D07 boundary; E03/V03 source restrictions accepted | E01/T01/T02/V01/E03/V03 accepted; E02/V02 incident in progress; T03 ready | T03 implementation and M13-V06 remain open |
| M08 Request logs and observability | Phase 2 accepted plus full-product extension executing | 9 accepted requirements | T01/T02/V01 accepted; T03 executed; T04/T05 ready | Dashboard analytics task-level review passed |
| M09 Persistence and security | Phase 2 local complete | 10 implemented | T01/T02/T03 executed; V01/V02 accepted | persistence/security verified |
| M10 Management API | canonical 45-operation v1 accepted plus full-product extension executing | 13 accepted requirements | T01–T04/T06 executed; V01 accepted; T05/T07–T09 draft | account operator contract task-level review passed |
| M11 Web management UI | Direction C implemented; complete-product parity planned | 14 accepted requirements | E01/V02 accepted; T01–T04 executed; T06 ready; T05/T07–T09 planned; human gates pending | supplemental product areas not started |
| M12 Local operations and maintenance | Phase 4 planning/readiness complete | R01–R16 reviewed | T01 ready; T02–T07/V01–V03 task-gated | no implementation or verification executed |
| M13 Testing, compatibility, and release | Phase 1/2 accepted; complete-product testing planned | R01–R09 reviewed | T03/T04 executed; V04 accepted; T05/T06 ready; V05/V06/V07 human/dependency gated | parity harness tasks not yet executed |

## Checked current facts

- Two distinct accounts completed real OAuth and model requests; the D04 matrix completed bidirectional
  cumulative-text continuation, and the disposable account completed D08 revoke and reauthorization.
- The legacy `pool.mjs` discovery proxy still uses one in-memory/default-bucket path; it is retained for
  historical real-fixture work and is not the Phase 2 production backend.
- `npm run start:phase2` starts the v4 assembled backend with durable arbitrary-account scheduling,
  wrapper identity, scoped credential access, accounting, events, and fail-closed recovery.
- The management page in legacy `pool.mjs` remains a prototype; M10/M11 are Phase 3 work and are not part
  of the M01–M09 backend acceptance claim.

## Completed planning work

- [x] Complete product definition.
- [x] Arbitrary-count multi-account scope.
- [x] Backend and management UI included in one product boundary.
- [x] Thirteen major modules and their responsibilities.
- [x] Cross-module contracts and dependency map.
- [x] Whole-product completion standard.
- [x] Task content and verification template.
- [x] Task types, status flow, readiness, evidence, result-update, and acceptance rules.
- [x] Cross-module discovery register and blocking relationships.
- [x] Draft requirements for M02, M03, M05, M06, M07, and M13.
- [x] First executable experiment and verification task packet drafted.
- [x] Every current experiment and implementation task names its verification owner.
- [x] Independent verification plans for evidence harness, account controls, session recovery, discovery
  conclusions, and final release acceptance.
- [x] Real-account experiment policy, version fixtures, compatibility matrix, account-count matrix, and
  failure-injection catalog.
- [x] First-packet readiness review: [READINESS.md](READINESS.md).
- [x] Canonical Phase 1 scope, exclusions, test strategy, entry/exit criteria, execution order, and coverage
  matrix: [PHASE1.md](PHASE1.md).
- [x] Draft Phase 2 M01–M09 production-backend boundary, dependency/evidence gates, execution order, and
  entry/exit criteria: [PHASE2.md](PHASE2.md).
- [x] Draft Phase 2 test levels, fixtures, scenario suites, non-functional thresholds, evidence, and
  cleanup rules: [PHASE2_TEST_PLAN.md](PHASE2_TEST_PLAN.md).
- [x] Phase 2 planning/readiness dependency review: [PHASE2_READINESS.md](PHASE2_READINESS.md).
- [x] Draft M01, M04, M08, and M09 requirements/plans and complete Phase 2 implementation plus independent
  verification packets across M01–M09/M13.
- [x] Draft complete Phase 3 M10/M11 management-plane requirements, implementation/evidence tasks,
  independent verifiers, API/UI/backend ownership matrix, browser matrix, test plan, readiness review, and
  M13 assembled acceptance packet.
- [x] Complete Phase 4 M12 local-operations and M13 final-release boundary, M12-R01–R16, T01–T07,
  independent V01–V03, install/config/lifecycle/supervision/crash/log/data/backup/restore/upgrade/migration/
  rollback/import-export/diagnostic coverage, final soak/resource gates, task-level Phase 3 dependencies,
  and readiness review: [PHASE4.md](PHASE4.md), [PHASE4_TEST_PLAN.md](PHASE4_TEST_PLAN.md), and
  [PHASE4_READINESS.md](PHASE4_READINESS.md).

## Completed execution work

- [x] M11-E01 same-origin React/TypeScript/Vite architecture fixture and M11-V02 independent Chromium/WebKit,
  CSP, schema/state, keyboard/accessibility, narrow/zoom, visual, asset-budget, import-boundary, and cleanup
  verification; owner architecture acceptance recorded on 2026-07-17.
- [x] M13-T04 Phase 3 management contract/browser harness with deterministic 0/1/2/10/100/1,000-account and
  large resource fixtures, protection/cursor/retention/restore/live/privacy/visual/threshold negative cases,
  16/16 Node self-tests and 12/12 architecture browser cases. Assembled M13-V05 automation also passes
  M10 35/35, whole Node 269/269, M11 fixture 42/42, product 18/18, and the real assembled large fixture
  1/1 with exact durable counts/cursor traversal/live recovery; the human M11 gate remains.
- [x] M02-E04/V02 accepted Grok 0.2.93 wrapper identity across direct, concurrent, resume, fork/source,
  continue, invalid-input, restart, and cleanup checks.
- [x] M02-E05/V02 accepted the explicit current-transport rejection: exact 8/32/64 MiB wire fidelity and
  cleanup pass; memory/backpressure and cancellation thresholds fail reproducibly.
- [x] M02-T01/T02/T03 and M02-V01 accepted: production forwarding/non-stream/error/usage adapter, bounded
  streaming/cancellation transport, versioned wrapper identity, real-client matrix, unchanged resource
  thresholds, compatibility negatives, redaction, actual-pool boundaries, and cleanup all pass.
- [x] M01-T01 typed configuration, cross-process writer lease, schema preflight, ordered lifecycle,
  health/readiness/degraded state, bounded drain/cancellation, route separation, redacted diagnostics, and
  focused task evidence executed.
- [x] M01-T02/V01 assembled production application and gateway with real HTTP, exact streaming, durable
  cross-module correlation, usage/events/recovery wiring, bounded admission, clean boot/shutdown, and an
  independent 100-request/10-account reconciliation.
- [x] M04-V01 independent eligibility/fairness/load/restart/crash verification and M09-V01 independent
  schema/transaction/recovery verification.
- [x] M05-E02 two-run wrapper identity and exact synthetic context matrix accepted for D02/D03; text
  resume/fork/source histories are classified without retaining content, while tool/compaction and D04
  ownership stay explicit unknowns.
- [x] Credential-bearing prototype store permission corrected to 0600 with startup/write regression coverage.
- [x] M09-T01 complete strict Phase 2 schema, bounded repositories, transaction/CAS/idempotency mechanics,
  cross-process writer exclusion, crash rollback, restart, immutable audit, and secret separation executed.
- [x] M09-T02 AES-GCM credential envelopes, separate protected key source, generation concurrency,
  cache invalidation, key rotation/retirement, tamper detection, and logical deletion executed.
- [x] M09-T03/V02 authenticated consistent backup, v2-to-v3-to-v4 and v3-to-v4 migration, corruption rejection, journaled
  restore, real SIGKILL recovery, and independent security/row-equivalence verification.
- [x] M03-T01/V01 arbitrary-count account controls accepted across full state matrix, metadata, bindings,
  CAS/idempotency, audit privacy, rollback, cardinality, and restart.
- [x] M08-T01/T02/V01 event/privacy, correlation, query/cursor, retention, export, diagnostics, live-gap,
  restart, load threshold, and independent adversarial verification accepted.
- [x] M07-T01/T02/V01 attributed immutable quota/usage ledger, correction reconciliation, category
  aggregates, reset/freshness capacity snapshots, non-authoritative projections, M08 event mapping, and
  independent raw-ledger verification accepted.
- [x] M13-T03 Phase 2 isolated verification harness, deterministic fixtures, fault/load/crash controls,
  assembled coverage, redaction checks, cleanup checks, and evidence packet; M13-V04 subsequently accepted it.
- [x] M13-T01 private evidence bundle and environment record.
- [x] Secret-class scanner with non-echoing negative tests.
- [x] Requirement ownership and verifier coverage report.
- [x] Programmable success, status/body, delay/cancel, malformed, and partial-disconnect mock upstream.
- [x] Account-count and planning-matrix metadata checks.
- [x] M13-V02 two-run independent verification and sanitized evidence.
- [x] M02-E01 real CLI 0.2.93 flow matrix and explicit identity blocker.
- [x] M02-E02 stream/error/output-boundary matrix.
- [x] M02-E03 forwarding and compatibility contract.
- [x] M03-E01 controlled OAuth/rotation matrix and disposable-account blocker.
- [x] M05-E01 identity/context/ownership matrix and two-account blocker.
- [x] M07-E01 quota/source-quality/accounting matrix.
- [x] M06-E01 replay/migration/crash matrix and real-migration blocker.
- [x] M13-V01 adversarial verification and D01-D09 reconciliation.
- [x] M02 Phase 1 result reconciliation: versioned draft contract, D01/D05 follow-up packets, decomposed
  production tasks, and corrected compatibility/readiness state.

## Accepted Phase 1/2 conditional boundaries

- The accepted M02 integration requires the versioned Grok CLI 0.2.93 wrapper; unwrapped identity remains
  unsupported.
- Cross-account tool-bearing and compacted-context portability remains conditional and fail-closed; M13-V04
  does not widen the accepted cumulative-text evidence into those unverified guarantees.

The former disposable-account and second-account blockers were resolved by the accepted D04/D06 and D08
packets recorded in [M13-V04](modules/M13-testing-release/evidence/M13-V04/index.md).

## 2026-07-19 — Native (wrapper-less) identity + configure-once client flow

Supersedes the M05 "wrapper-only identity" decision. Verified against live Grok CLI 0.2.106
traffic: the CLI natively stamps `x-grok-conv-id`/`x-grok-session-id` (= session UUID),
`x-grok-req-id`, `x-grok-turn-idx`, `x-grok-client-version` on every turn request, plus one
identity-less warmup `/responses` per launch.

- Gateway now accepts native identity (`src/protocol/conversation.mjs` parseNativeConversationIdentity);
  wrapper headers still win when present. Turn-scoped auxiliary attaches via the path session id to the
  conversation's latest turn. Identity-less warmups are forwarded, not persisted.
- Fixed: no automatic access-token refresh existed on the model path — every request 503'd
  (`access-token-expired`) once the stored token aged out (~15 min). Gateway now refreshes through the
  OAuth service and retries once (`credentialRefresher` wiring in `src/runtime/application.mjs`).
- Client setup is configure-once: `GROK_CLI_CHAT_PROXY_BASE_URL` exported from `~/.zshrc`
  (`cli_chat_proxy_base_url` in grok config.toml was tested in `[cli]`/top-level/`[auth]`/`[session]`
  and does NOT take effect in build 0.2.106 — env/flag only). launchd plist at
  `scripts/com.grok-account-pool.server.plist`.
- Wrapper default port fixed 8787→4789. 0.2.106 added to supported clients.
- Evidence: 294/294 unit+integration green; real `grok -p` through the pool recorded
  conversation/turn/requests/binding/usage in phase2.sqlite (conversation 019f7d13-…, 2026-07-20T01:11Z).
- Known gap: `.writer.lock` has no stale-holder reclaim; a SIGKILL'd server leaves a lock that blocks
  restart (matters for launchd KeepAlive).

## 2026-07-19 — REDESIGN_V3 §8-1 Spike 完成(Tailwind v4 + shadcn + recharts CSP)

- 新增依赖:tailwindcss@4 + @tailwindcss/vite、recharts、clsx/tailwind-merge/cva、
  lucide-react(react-router/react-query 等按 V3 §6 不引入)。
- `web/spike.html` 独立入口 + `web/src/spike/`(OKLCH token css、shadcn 式
  Button/Badge、recharts 面积图/环形图懒加载);vite.config 加 tailwind 插件与双入口;
  主应用代码零改动、构建后正常挂载。
- **CSP 结论:recharts 在严格 CSP 下 0 违例,方案定为 recharts,CSP 不放宽**
  (已写入 V3 §6)。体积:主 bundle gzip 96.3KB,recharts 懒加载 chunk 104.5KB。
- 验证:`tsc --noEmit` + `vite build` 过;Playwright 冒烟 light/dark 双主题
  (图表 path 存在、tooltip、securitypolicyviolation 计数 0);真机 Chrome 目检(codex 代检)五项全过。

## 2026-07-19 — V3 §8-2/8-3/8-4 完成(布局壳、Accounts 双栏、Dashboard)

- §8-2 布局壳:5 pill 导航新 IA + 旧路由重定向、sticky 毛玻璃顶栏、底部 StatusBar
  (live/last-sync、契约版本、池子概况、Audit 入口)、主题 light/dark/auto(
  `grok-pool.theme`,auto 跟随系统)、隐私模糊(`grok-pool.privacy` + `.privacy-blur`)。
  验证:test/browser/v3-shell.spec.ts 14/14(chromium+webkit,双主题 axe 0 违例)。
- §8-3 Accounts:左列表(搜索/排序/6 状态过滤/`?selected=` 深链)右详情
  (why-not-serving、Authorization/Plan/Scheduling、全操作、If-Match 409 冲突面板、
  Remove 二次确认);V3 §4 六色 badge + §5 容量等级条(components/status.tsx);
  fixture 补 If-Match 409。验证:v3-accounts.spec.ts 15 过 + 证据截图 ×4。
- §8-4 Dashboard:KPI 卡行(无 sparkline——24h 分桶数据源未确认,按 V3 §5 显式放弃)、
  账户卡片/列表切换持久化、Recent requests + Dialog(Attempts/Timeline)、事件流;
  StatusBar 池子概况接通。验证:v3-dashboard.spec.ts 11 过(双主题 axe 0)+ 截图 ×2。
- shadcn 原语组件移植(web/src/components/ui,16 文件)由 sonnet 子代理完成,typecheck 绿。
- 遗留:旧 m11-*.spec 断言仍指旧 UI,预期红,§8-8 统一清理重写。

## 2026-07-19 — V3 §8-5/8-6/8-7 完成 + §8-8 收尾进行中

- §8-5 Activity(sonnet 子代理实现,主线验收):Requests 宽表(state/routeClass/时间三维筛选、
  Rows 页大小、Dialog 详情复用、Export JSONL)+ Sessions/migrations 新表与详情;
  v3-activity.spec.ts 绿。列表 DTO 无 attempts/account 字段,列显式 '—'(不 N+1 拉详情)。
- §8-6 Usage(主线实现):分桶结论落定——服务端 groupBy 仅 account/model/session
  (query-service.mjs:180),面积图按桶多次窗口查询(24h→8×3h、7d→7×1d),无界窗口
  显式不出图;环形图 by model + 图例;明细表 groupBy 切换;Quota history 并入;
  unknown 全程显式,无伪造百分比。v3-usage.spec.ts 绿(双主题 axe 0)。
- §8-7 System(sonnet 子代理实现,主线接线+修锚点):Settings 读写/写冲突 409、
  Backups 创建/下载/恢复 stepper、Diagnostics;fixture 补 settings If-Match 409。
  v3-system.spec.ts 12/12。
- 重要修复:legacy styles.css 的 --accent/--border 与新 token 同名冲突(styles.css 后加载
  覆盖),V3 token 更名 --v3-accent/--v3-border;light 主题 badge 文本对比度统一提档
  (600→700,amber/emerald→800),各页 axe serious/critical 0。
- §8-8 已做:CSP 合规扫描脚本 scripts/web-csp-check.mjs(npm run web:csp-check,绿);
  L3 基线矩阵 24 张(docs/wiki/testing/evidence/v3/baselines/);旧 m11-*.spec 删除;
  fixture 全套 v3 spec 80 过。进行中:journeys e2e(真实后端)核对。
- 已知遗留:/audit 仍渲染旧 ActivityPage(Audit 降级后未重建,styles.css 因此保留);
  主 bundle gzip 116KB(<300KB 阈值)。

## 2026-07-19 — codex-lb / Grok Dashboard 能力缺口调研完成

- 已落地调研计划与字段级报告：`CODEXLB_GROK_DASHBOARD_RESEARCH_PLAN.md`、
  `CODEXLB_GROK_DASHBOARD_RESEARCH_REPORT.md`。
- 根因确认：Request/Session management query 已创建但未注入 Dashboard handler，导致
  Req/hr、error rate、Sessions 固定为 unknown；token/request/error 趋势缺统一分桶聚合契约。
- codex-lb 对标结论：activity KPI 可由本地事实实现；quota/depletion/weekly pace 必须以
  full/remaining/reset/window 与历史观测为前提，不能用 fixture 或 token 数量代替 credits。
- 外部源码交叉验证：grok2api 与 sub2api 均针对相同 CLI OAuth upstream 实现
  `/v1/billing?format=credits` 与 `/v1/billing`，但目前只属于 source-code 证据。
- 下一边界：Batch A/B 可直接实施；真实账户 E1 billing 只读探测需人工授权后，才能确定
  quota/pace 的最终 Grok 字段范围。

## 2026-07-19 — Dashboard 调研已转换为执行级 Task 文档（未执行）

- 新增 `DASHBOARD_EXECUTION_PACKET.md`，固定跨模块依赖、产品语义、验证梯级、证据布局、
  execution-session 启动规则和视觉人工门槛。
- 新增 M07-E02/T03、M08-T03、M10-T05、M11-T05、M13-T05/V06 七个 Task，覆盖真实来源发现、
  quota history/projection、operational analytics、强类型 Dashboard API、完整 UI、独立 harness 与验收。
- 验证契约不以单测为终点：要求 isolated storage/domain、真实 loopback HTTP、assembled production
  runtime、Chromium/WebKit 基础操作、状态矩阵、axe/keyboard/zoom/CSP/privacy、视觉 diff 与人工评审。
- 本次只修改规划/Wiki 文档；没有改业务代码、调用真实 Grok 账户、启动服务、执行测试或更新视觉基线。

## 2026-07-19 — Dashboard 详细测试执行计划完成（未执行）

- 新增 `DASHBOARD_TEST_PLAN.md`，为 M07/M08/M10/M11/M13 固定 DSH-SRC/U/DB/API/RT/BR/A11Y/
  SEC/VIS/PERF 测试 ID、归属和 Gate G0–G7。
- 固定 UTC 1d/7d/30d bucket、request/attempt/error-rate/latency/session 算法，以及带精确手算结果的
  operational/quota golden fixtures、partial/schema-negative/scale fixtures。
- 固定 production-server J11 浏览器操作、状态矩阵、Chromium/WebKit 分工、12 张视觉候选的命名与
  diff/人工批准规则、性能采样方式、证据 schema、缺陷回流和 cleanup 契约。
- 本次仍仅为文档规划；没有创建测试代码、运行命令、启动服务、访问真实账户或变更已有 baseline。

## 2026-07-20 — V3 §8-8 完成:全量 L1–L4 绿,提请 L5 人工 walkthrough

- 旧断言重写完毕(全部由 sonnet 子代理执行、主线定映射并验收):journeys J1–J10
  (test/journeys,22/22 双浏览器绿)、product 套件(v3-product.spec.ts,20/20)、
  scale 套件(1/1)。旧 m11-* fixture 断言已删除。
- 途中抓到并修复两个真实缺陷:
  1) `limited` 状态徽标 light 主题对比度 4.42<4.5(status.tsx orange-700→800);
  2) **cooldown 自愈回归**:DB 端过期恢复靠管理端 listAccounts 读时扫
     (management-service.mjs #recoverCooldowns),旧 Pool 页 2s 轮询驱动它,
     新 AccountsV3 最初没有轮询导致 J6-C 卡死——已补 5s 轻轮询并在代码注释写明依赖。
- 最终验证:tsc + vite build + web:csp-check 绿;fixture v3 全套 82 过(双主题 axe
  serious/critical 全零);journeys 22/22;product 20/20(WCAG A/AA 全量断言);scale 1/1;
  L3 基线 24 张已生成。
- L1–L4 全绿 → 按计划提请 L5 真机 walkthrough(task #16,需 owner 在场,连真实池)。

## 2026-07-24 — M07-T03 / M08-T04 / M11-T06 executed (task level)

The three in-progress parity-extension tasks completed execution with fresh producer runs:

- **M07-T03**: management-refresh trigger wired at the domain layer (`refreshQuota` on the
  account management service; no HTTP shaping per task boundary); new
  `test/m07-t03-quota.test.mjs` 28/28 covering every declared verification-case group incl.
  a v5→v6 migration case; evidence at `modules/M07-quota-usage/evidence/M07-T03/`. One real
  source bug fixed: subscription-tier ingest threw on responses without a metrics array.
- **M08-T04**: the 2026-07-21 self-recorded scale failure (recompute p95 5,706 ms vs 250 ms)
  corrected by index-only distribution plans (covering-index reshape, forced 30d recompute
  5.7 s → 1.4 s) plus a watermark-validated report cache with the Dashboard cache's exact
  consistency contract; regenerated 100k measurement: warm p95 0.035 ms ≤ 250 ms,
  forced-miss p95 1,441 ms against a new declared 1,500 ms bound (M13-V07 judges the bound);
  reconciliation/parity green; focused suite 14/14.
- **M11-T06**: privacy-blur and dialog focus-trap/Escape/focus-return assertions added;
  20 visual candidates (list/detail/error/OAuth × light/dark × desktop/narrow) regenerated
  against the current UI; evidence index written. Journeys initially failed 20/22: the new
  quota wiring's `Proxy` around the OAuth service broke the private-field brand check and
  500'd every production OAuth callback — fixed by rebinding proxied methods to the real
  instance; a J6 selector was updated to the renamed "Scheduling & bindings" heading.

Gates on 2026-07-24: Node 400/400 (two stale schema-version assertions corrected to
`currentSchemaVersion` after the v6 bump), fixture 98 passed, accounts spec 31/31, product
20/20, journeys 22/22 (Chromium+WebKit), tsc/build/CSP/evidence-check clean, contract
regenerated at 49 operations. These are task-level `executed` claims only: M13-V06/V07,
the human visual/screen-reader gates, M12 and release acceptance all remain open.
