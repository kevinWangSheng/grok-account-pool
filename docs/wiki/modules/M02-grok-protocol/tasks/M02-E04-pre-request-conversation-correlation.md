# M02-E04 — Pre-request conversation correlation and client-wrapper contract

Status: accepted
Module: M02
Requirements: M02-R03, M02-R08, M02-R09
Depends on: accepted M13-V01 rejection of D01; M13-T01 evidence harness; supported-client launch/configuration access
Verified by: M02-V02

## Question

Can every supported new, continue, concurrent, resume, fork, and tool-bearing flow expose a stable
pool-visible logical-conversation identity before account selection, either through an existing signal or a
verified M02-owned Grok CLI wrapper/client configuration contract?

## Scope

Included: client launch/configuration, environment/config/header capabilities, process and request
correlation, auxiliary-request timing, pool-owned identity injection/round-trip, concurrent conversations,
resume, fork, cancellation, and restart. Excluded: durable bindings (M05), selection policy (M04), and
migration (M06).

## Execution procedure

1. Reproduce the accepted 0.2.93 ordered flow matrix and confirm the absence of an existing stable key.
2. Inspect supported CLI launch/configuration surfaces and request construction for a content-free identity
   that exists before the first model attempt.
3. If no existing signal qualifies, implement an isolated wrapper/configuration fixture that assigns a
   random pool-owned client, conversation, and turn identity and observe whether it reaches every relevant
   request without changing client-visible behavior.
4. Interleave two new conversations, continue both, resume one, fork one, and continue source and fork.
5. Restart the client and the pool independently and record which identities persist, rotate, or relink.
6. Produce the versioned identity/lifecycle table and update `PROTOCOL_CONTRACT.md`.

## Verification cases

- Identity exists before account selection and never depends on prompt/response content.
- Concurrent conversations never share one logical identity.
- Continue and resume preserve the accepted identity relationship; fork creates a distinct identity linked
  to its source.
- Background and auxiliary traffic cannot create or overwrite a model-conversation binding accidentally.
- Duplicate, reordered, missing, and forged identity inputs fail or degrade according to an explicit rule.
- The client-visible direct-versus-wrapper flow remains equivalent for supported behavior.
- No branch falls back to an implicit shared `default` conversation.

## Outcome rules

- `supported-existing`: an observed pre-request signal is stable and reproducible.
- `supported-wrapper`: the M02-owned wrapper/configuration injects a stable identity without semantic drift.
- `unsupported`: neither path can provide the accepted identity contract; product review is required.
- `inconclusive`: a named client capability or fixture cannot distinguish the remaining alternatives.

## Required evidence

Versioned identity table, ordered flow matrix, direct-versus-wrapper comparison, concurrent/restart results,
negative-input results, sanitized observer output, commands, environment, and
`evidence/M02-E04/index.md`.

## Cleanup and rollback

Remove temporary client state, wrapper configuration, generated identities, captures, and sessions. Do not
change retained account credentials.

## Result update

Update D01, M02/M05 accepted decisions, `PROTOCOL_CONTRACT.md`, compatibility rows, M02-T03, M05-T02,
M04 affinity dependencies, MODULES.md, PHASE2_READINESS.md, and PROGRESS.md.

## Completion condition

M02-V02 accepts one exact versioned outcome for every required flow, or records a product-level unsupported
result without weakening the accepted conversation-affinity scope silently.

## Executed result

Outcome `supported-wrapper` accepted by M02-V02 on 2026-07-17. The real Grok 0.2.93 direct/wrapper matrix, identity
lifecycle, negative inputs, cleanup, and external-impact boundary are recorded in
[M02-E04 evidence](../evidence/M02-E04/index.md) and [M02-V02](../evidence/M02-V02/index.md).
