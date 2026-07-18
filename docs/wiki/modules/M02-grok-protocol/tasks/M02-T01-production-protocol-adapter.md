# M02-T01 — Request/response forwarding and compatibility adapter

Status: accepted
Module: M02
Requirements: M02-R01, M02-R02, M02-R05, M02-R06, M02-R07, M02-R10, M02-R11
Depends on: accepted M02-E03/D09; reviewed M01 lifecycle/request-context interface; reviewed event envelope in ../PROTOCOL_CONTRACT.md and M08-R01–R04
Verified by: M02-V01, M13-V04

## What to build

Implement the versioned request/response adapter for accepted model and auxiliary calls, field forwarding,
non-stream responses, normalized HTTP/protocol errors, usage observations, and compatibility detection.

## Scope

Included: accepted request groups, forwarding, non-stream response framing, error/usage normalization, and
compatibility detection. Excluded: streaming transport (M02-T02), client/conversation correlation
(M02-T03), scheduling, durable bindings, retry/migration decisions, and storage.

## Expected behavior

- Preserve accepted method, path, query, body, status, safe headers, and non-stream framing while
  replacing/removing only fields owned by `PROTOCOL_CONTRACT.md`.
- Emit normalized request, attempt, response, usage, error, and compatibility events without durable
  business decisions or retained content.
- Detect unsupported/changed versions and fail or warn exactly as the accepted compatibility contract says.
- Reject unknown credential-like or compatibility-significant fields instead of forwarding by guess.

## How to verify

Replay sanitized accepted traces and independently constructed mock fixtures through direct and adapted
paths; compare methods, paths, queries, body shape/bytes where permitted, headers, status, non-stream
framing, errors, usage events, extensions, and version outcomes. Repeat required accepted cases against
scoped real upstream fixtures.

## Verification cases

Every accepted model/auxiliary path; non-stream success; empty response; malformed body; timeout;
4xx/429/5xx; usage present/partial/missing/duplicated; version change; credential/hop-by-hop/conflicting
framing fields; safe and unsafe unknown extensions; content-redaction cases.

## Required evidence

Wire-diff report, forwarding mutation matrix, non-stream/error/usage matrix, event-schema validation,
compatibility results, redaction scan, real/mock labels, and `evidence/M02-T01/index.md`.

## Cleanup and rollback

Remove mock processes/captures and restore any real-account fixture state per policy.

## Result update

Update M02 compatibility coverage, `PROTOCOL_CONTRACT.md`, and M01/M06/M07/M08 request/event contracts.

## Completion condition

M02-V01 accepts every forwarding, non-stream, error, usage, compatibility, and redaction row with complete
sanitized evidence.

## Executed result

Implemented and component-tested on 2026-07-17. The reviewed M01 request context, M02/M08 envelope,
forwarding/non-stream adapter, error and usage normalization, compatibility behavior, negative cases, and
redaction evidence are recorded in [M02-T01 evidence](../evidence/M02-T01/index.md). M02-V01 acceptance
was independently accepted with the assembled T02/T03 integration by M02-V01.
