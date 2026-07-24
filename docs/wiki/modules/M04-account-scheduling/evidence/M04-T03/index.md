# M04-T03 evidence — configurable Pool policy and decision analytics

- Task: `M04-T03`
- Execution date: 2026-07-21
- Environment: macOS 26.1 (25B78), Node.js v24.18.0, isolated temporary SQLite stores
- Result: executed; fresh task-level integration review passed, while `M13-V07` acceptance remains pending

## Procedure and commands

Run from the repository root:

```sh
node --test --test-concurrency=1 test/m04-pool-policy.test.mjs
node --test --test-concurrency=1 test/m04-scheduler-policy.test.mjs test/m04-scheduler-runtime.test.mjs test/m04-scheduler-verifier.test.mjs test/m09-*.test.mjs test/m01-gateway.test.mjs test/m01-gateway-verifier.test.mjs test/m01-runtime.test.mjs
node scripts/m04-t03-measure.mjs
npm run check
npm test
npm run evidence:check
git diff --check
```

The measurement command was serialized against other repository test and measurement processes. Test
fixtures create private temporary data directories and remove them through test cleanup hooks.

## Artifacts

- [Policy schema, defaults and examples](pool-policy-schema-and-examples.json)
- [Configured distribution and latency oracle](distribution-oracle.json)
- [Concurrency, restart and crash results](concurrency-crash.md)
- [Decision analytics reconciliation](analytics-reconciliation.md)
- [Redaction report](redaction-report.md)
- [Storage migration and runtime compatibility](compatibility.md)
- [Specialized and regression output summary](regression-summary.md)

The implementation under test is `src/scheduling/pool-policy.mjs`,
`src/scheduling/pool-policy-service.mjs`, `src/scheduling/service.mjs`,
`src/scheduling/decision-analytics.mjs`, the M04-owned pool-policy storage methods/schema, and
`scripts/m04-policy-crash.mjs`.

## Observed result

- Draft validation is side-effect free, deterministic, rejects unknown fields and reports field-level
  bounds/conflicts. The recorded operator example round-trips to the recorded normalized policy and SHA-256
  content hash.
- Activation and rollback append immutable policy versions, advance one CAS-guarded active pointer and append
  actor/time/reason audit state in one transaction. Rollback creates revision 3 from revision 1 without
  changing revisions 1 or 2.
- A scheduler admission captures one policy snapshot. A replacement activation committed during the decision
  affects the following decision; selection inputs, limits and recorded version for the in-flight decision
  remain on the captured revision.
- Each new admission stores a `scheduler_decision_envelopes` v1 row in the same transaction as its analytical
  decision/evaluation rows. The envelope preserves the complete `SchedulerPolicy.select` DTO: normalized
  request fields, selected priority/effective weight/service count, and per-candidate recovery eligibility and
  missing capabilities. Database triggers reject update and deletion. Initial response and replay both read the
  same envelope, and request-key replay remains the first durable lookup before cooldown, binding or selection.
- A compatibility test removes the envelope table/triggers from a current-v5 fixture, reopens it through normal
  `Phase2Store.open`, and verifies `CREATE IF NOT EXISTS` recreation plus readable/replayable legacy analytical
  rows. No `ALTER TABLE` or marker-version change is assumed.
- Configured priority, weight, capacity, unknown-capacity, concurrency/queue, cooldown/circuit/probe and fixed
  sticky/drain controls pass their integration cases. The 0/1/2/10/100/10,000 matrix remains arbitrary-count
  and explainable.
- The configured 1:2:7 oracle completes 100,000 selections at exactly 10,000/20,000/70,000 (zero absolute
  share error). The 10,000-candidate 100-sample p99 is 5.677375 ms against the 50 ms gate. Exact figures are
  in `distribution-oracle.json`.
- Aggregate selection, exclusion, capacity-treatment, recorded-load, migration and admission-state analytics
  reconcile with independent SQL recounts, including a half-open observation window.
- The repaired specialized task suite passes 23/23. Focused M04/M01/M09 regression passes 85/85. `npm run
  check`, `npm run evidence:check` (132 requirements, 95 tasks, zero coverage errors and zero secret findings),
  and `git diff --check` pass. The earlier full Node suite result was 340/340; a new full-suite result is not
  claimed for this repair candidate.

## Redaction and data handling

No live account or credential was used. Account identifiers are generated fixture UUID pseudonyms. Tests place
email-like labels and upstream identity hashes beside the scheduler records, then assert that policy and analytics
surfaces contain neither. Credential/content canary patterns are also scanned. This evidence stores aggregate
counts, pseudonyms, hashes, commands and conclusions only; it contains no raw prompts, responses, tokens,
credentials or personal identifiers.

## Conclusion

The four initial integration gaps and the follow-up complete-envelope Must are repaired with focused evidence.
Fresh integration review independently reproduced the repaired cases and passed the task-level packet, so
M04-T03 is `executed`; M13-V07 remains the later management/UI and cross-product parity verifier.
