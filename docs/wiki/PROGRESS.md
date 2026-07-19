# Progress

Last updated: 2026-07-17

## Current execution state

The complete product scope and 13 major modules in `SYSTEM_PLAN.md` have been accepted as the top-level
planning baseline.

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

## Module planning status

| Module | Detailed plan | Requirements | Tasks | Implementation status |
|---|---|---|---|---|
| M01 Backend foundation and request gateway | Phase 2 local complete | 9 implemented | T01/T02 executed; V01 accepted | assembled production gateway verified |
| M02 Grok protocol and client integration | production adapter accepted | 11 requirements | E03/E04/E05/V02 and T01/T02/T03/V01 accepted | accepted wrapper flows; M13-V04 accepted |
| M03 Account and OAuth management | Phase 2 accepted module | local and destructive real lifecycle accepted | T01/T02 and V01/V02 accepted | account/OAuth production path verified |
| M04 Multi-account pool and scheduling | Phase 2 local complete | 9 implemented | T01/T02 executed; V01 accepted | policy and durable runtime verified |
| M05 Session and conversation continuity | Phase 2 accepted module | lifecycle/recovery and conditional D04 text portability accepted | E01/E02/T01/T02 executed or accepted; V01/V02 accepted | production state verified |
| M06 Failure handling and account migration | Phase 2 accepted module | bounded matrix and conditional real text portability accepted | T01/T02 executed; V01 accepted | production decision/migration path verified |
| M07 Quota, usage, and token accounting | Phase 2 accepted module | R01-R08 accepted within D07 boundary | E01/T01/T02/V01 accepted | assembled usage linkage executed |
| M08 Request logs and observability | Phase 2 accepted platform | 9 accepted | T01/T02/V01 accepted | assembled producers integrated locally |
| M09 Persistence and security | Phase 2 local complete | 10 implemented | T01/T02/T03 executed; V01/V02 accepted | persistence/security verified |
| M10 Management API | canonical 45-operation v1 accepted | 13 implemented | T01–T04 executed; V01 accepted | assembled protected API/SSE/restore runtime verified |
| M11 Web management UI | Redesigned UI implemented (Direction C); Phase 3 architecture accepted | 14 implemented | E01/V02 accepted; T01–T04 executed; redesign A–E automated self-check passed; V01 human-gated | automated Chromium/WebKit and assembled product verification passed |
| M12 Local operations and maintenance | Phase 4 planning/readiness complete | R01–R16 reviewed | T01 ready; T02–T07/V01–V03 task-gated | no implementation or verification executed |
| M13 Testing, compatibility, and release | Phase 1/2 accepted; Phase 3 human-gated; Phase 4 planned | R01–R09 reviewed | M13-T03/T04 executed; V04 accepted; V05 automated pass/human pending | final release work complete-RC gated |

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
