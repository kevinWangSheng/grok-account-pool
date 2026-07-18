# M01-T02 evidence — assembled streaming request gateway

Result: executed on 2026-07-17.

## Commands

- `node --test test/m01-gateway.test.mjs`
- `npm test`
- `npm run evidence:check`

## Observed

- `src/runtime/gateway.mjs` composes wrapper identity, durable session intake, scheduler admission/affinity,
  scoped vault access, M02 adaptation/transport, attempts, usage, recovery decisions, and M08 events.
- `src/runtime/application.mjs` and `npm run start:phase2` provide clean v4 first boot, one-writer lifecycle,
  real HTTP serving, health, drain, and shutdown.
- Seven gateway cases cover exact SSE bytes, new/continue/resume/fork/tool, header/body and compatibility
  rejection, zero-account rejection, FIFO queue/overload, partial disconnect, clean boot, and cleanup.
- Response content and access-token canaries are absent from durable event payloads. Usage stores only
  accepted numeric categories and links them to request, attempt, account, and conversation.

## Boundary

This is local production/mock-upstream execution. It does not claim D04 cross-account ownership or D08
remote xAI rotation/revocation behavior.
