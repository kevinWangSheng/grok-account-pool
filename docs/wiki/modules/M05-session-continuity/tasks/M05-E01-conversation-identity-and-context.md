# M05-E01 — Conversation identity, ownership, and context completeness

Status: accepted — D04 is conditionally portable for verified Grok CLI 0.2.93 cumulative text wrapper flows
Module: M05
Requirements: M05-R01, M05-R02, M05-R03, M05-R04, M05-R05, M05-R06
Depends on: M02-E01 accepted call matrix; two authorized real-account fixtures for ownership cases
Verified by: M13-V01
Evidence harness: [accepted M13-T01 evidence](../../M13-testing-release/evidence/M13-T01/index.md)

## Question

Which identities and context are available at each conversation lifecycle point, and what account
ownership and concurrency guarantees can M05 truthfully maintain?

## Execution procedure

1. From M02-E01 evidence, build candidate mappings among client, local route, upstream session,
   conversation, response, turn, and trace identities.
2. Exercise new, continue, two concurrent conversations, duplicate request, overlapping turns, resume,
   fork, client restart, and service restart.
3. Compare the content structure of later turns to determine whether context is complete, incremental, or
   upstream-only without retaining body contents in durable evidence.
4. Attempt read/continue operations for an account-A conversation using account B and classify ownership.
5. Model state transitions and transaction boundaries for every observed result.

## Verification cases

- Unrelated concurrent conversations never resolve to one local identity.
- Continue, resume, and fork mappings are deterministic under accepted conditions.
- Duplicate/overlapping turns have an observable coordination requirement.
- Context completeness can be classified at every migration-relevant boundary.
- Account ownership behavior is reproduced with two directions or recorded as conditional.
- Restart does not depend solely on unpersisted process memory.

## Outcome rules

Supported requires a deterministic state/identity model. Conditional records version or flow-specific
models. Unsupported identifies a required lifecycle that cannot be distinguished. Inconclusive leaves the
dependent migration task blocked.

## Required evidence

Identity map, lifecycle state diagram/table, context-completeness matrix, ownership matrix, concurrency
results, restart results, and `evidence/M05-E01/index.md`.

## Cleanup and rollback

Remove generated test conversations if supported, stop clients/services, and delete raw content-bearing
captures after redacted structural evidence is produced.

## Result update

Accept or revise M05 requirements and supply M04 binding plus M06 replay/migration preconditions.

## Completion condition

Evidence determines the production identity, lifecycle, ownership, context, and concurrency contracts or
records an explicit unsupported product behavior.
