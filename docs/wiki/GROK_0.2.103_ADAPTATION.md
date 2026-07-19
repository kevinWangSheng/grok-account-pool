# grok CLI 0.2.103 protocol adaptation

Discovered 2026-07-19 by transparent capture (grok 0.2.103 ↔ real cli-chat-proxy).
The pool was built and verified against grok 0.2.93 only; 0.2.103 fails end-to-end.
The **core model protocol is unchanged** — `POST /responses` and its SSE Responses-API
event stream work as-is. All failures are in the **routing / auxiliary layer**.

## Ground truth: endpoints grok 0.2.103 calls (per `grok -p` run)

| Method + path | Pool today | Note |
|---|---|---|
| `POST /v1/responses` | ✅ accepted (model) | Body keys: include, input, max_output_tokens, model, reasoning, store, stream, temperature, tool_choice, tools, top_p. Protocol unchanged. |
| `GET /v1/models` | ✅ accepted (auxiliary) | — |
| `GET /v1/settings` | ❌ `route-not-found` | Route table has `/settings`, not the `/v1/settings` variant. |
| `GET /v1/feedback/config` | ❌ `route-not-found` | Route table has `/feedback/config`, not `/v1/feedback/config`. |
| `GET /v1/user?include=subscription` | ❌ `route-not-found` | **New endpoint** — subscription lookup, absent from the route table entirely. |

SSE `/responses` event types observed (all standard Responses API, passed through
untouched by transport.mjs — no adaptation needed): `response.created`,
`response.in_progress`, `response.output_item.added/done`,
`response.content_part.added/done`, `response.output_text.delta/done`,
`response.reasoning_summary_part.added/done`, `response.reasoning_summary_text.delta/done`,
`response.function_call_arguments.delta/done`, `response.completed`.

## Root causes (verified from gateway debug + code)

1. **Version gate** — `src/protocol/adapter.mjs` `SUPPORTED_CLIENTS = {'0.2.93'}` rejects
   0.2.103 as `unsupported-client-version` before anything else.
2. **Route table gaps** — `src/runtime/routing.mjs` `classifyRuntimeRoute` and
   `src/protocol/adapter.mjs` `classifyProtocolRoute` don't recognize `/v1/settings`,
   `/v1/feedback/config` (only the non-`/v1` forms) or `/v1/user` (new) → `route-not-found`.
3. **Stateless-auxiliary turn gate** — `src/runtime/gateway.mjs:184` requires every
   `model-auxiliary` request to correspond to an already-accepted turn. But `/models`,
   `/settings`, `/user`, `/feedback/config` are **pre-flight** config/user GETs made before
   any `/responses` turn exists, so they 409 `conversation-not-found`.

## Adaptation scope

1. **Accept 0.2.103**: add it to `SUPPORTED_CLIENTS` (and make the set env-extensible via
   `GROK_POOL_SUPPORTED_CLIENTS` for future CLI builds).
2. **Routing**: recognize `/v1/user` and normalize the `/v1` prefix consistently so
   `/v1/settings`, `/v1/feedback/config`, `/v1/user` classify as `model-auxiliary`
   (both `classifyRuntimeRoute` and `classifyProtocolRoute`). Prefer normalizing (strip a
   leading `/v1`) over enumerating every variant.
3. **Stateless auxiliary passthrough**: distinguish turn-scoped auxiliary
   (`/sessions/{id}/signals|turn-deltas` — keep the accepted-turn requirement) from
   stateless auxiliary (`/models`, `/settings`, `/user`, `/feedback/config` — no turn
   required; select an eligible account, swap credentials, pass through, do not create a
   conversation turn/binding). Design the account selection for stateless aux to reuse the
   scheduler's account choice without pinning a conversation.
4. **Credential swap unchanged**: stateless aux still needs a real account's bearer — verify
   `/v1/user?include=subscription` returns that account's subscription correctly.

## Verification (must pass before claiming done)

- End-to-end on this machine: `GROK_POOL_BASE_URL=http://127.0.0.1:4789/v1 node
  scripts/grok-pool-wrapper.mjs -p "say hi"` returns a real model answer through the pool
  (grok is installed 0.2.103, the operator is logged in). All five endpoints succeed.
- Existing suites stay green: `npm test`, default Playwright, product, `web:test:e2e`.
- Add L0 coverage: route classification for the three new/`/v1`-prefixed paths; stateless
  auxiliary passes without an accepted turn; turn-scoped auxiliary still requires one.
- Capture-based regression: the discovery capture proxy
  (`scratchpad/capture-proxy.mjs`) can re-verify the endpoint set if the CLI updates.

## Non-goals

- The `/responses` model protocol and SSE event handling — unchanged, do not touch.
- Full JWKS identity verification — separate, still `derived` (see README limitations).
