# M02-T01 implementation evidence

- Task: [M02-T01](../../tasks/M02-T01-production-protocol-adapter.md)
- Date: 2026-07-17
- Result: executed; assembled M02-V01 acceptance pending M02-T02/T03

## Reviewed interfaces

- M01 [request-context contract](../../../M01-backend-foundation/REQUEST_CONTEXT_CONTRACT.md)
- M02 [protocol contract](../../PROTOCOL_CONTRACT.md)
- M08 upstream envelope and M08-R01-R04 privacy/idempotency ownership

The request context contains stable identities, route class, version source, deadline, and AbortSignal but
no credentials or content. The M02 event envelope is content-free and leaves persistence/idempotent
ingestion to M08.

## Implementation

- `src/runtime/request-context.mjs`: validated immutable request and attempt contexts.
- `src/protocol/adapter.mjs`: accepted route classification, explicit extension allowlist, credential and
  framing mutation, selected credential injection, compatibility decisions, non-stream response framing,
  error normalization, usage/source-quality observations, stable duplicate observation IDs, and event schema.
- `test/m02-protocol-adapter.test.mjs`: positive and intentional negative contract cases.

## Verification cases

| Area | Result |
|---|---|
| `/responses` and seven accepted auxiliary route shapes | pass |
| method/path/query/body preservation | pass |
| credential, identity, hop-by-hop, and framing removal/replacement | pass |
| explicit safe extension forwarding | pass |
| unknown route/extension and credential-like extension rejection | pass |
| CLI 0.2.93 allow, detected unknown reject, undetectable warn | pass |
| non-stream success/empty/status/body/header preservation | pass |
| 401/403/429/5xx/malformed/timeout/cancel/disconnect typing | pass |
| usage complete/partial/missing/duplicate observation | pass |
| nested cached/reasoning token categories | pass |
| prompt/response/tool/account/credential event fields | rejected |
| body and credential values absent from events | pass |

## Commands

- `npm run check`
- `npm run test:m02:followup` — 17 passed, 0 failed
- `npm run evidence:check` — 51 requirements, 37 tasks, zero errors/findings

## Conclusion

The T01 adapter and its shared contracts are implemented and component-tested. It remains `executed`, not
accepted, because M02-V01 deliberately verifies T01 together with the not-yet-executed T02 streaming and
T03 client integration.
