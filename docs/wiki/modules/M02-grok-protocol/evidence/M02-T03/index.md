# M02-T03 implementation evidence

- Task: [M02-T03](../../tasks/M02-T03-client-conversation-integration.md)
- Date: 2026-07-17
- Result: executed; M02-V01 acceptance pending

## Reviewed contract

M05 [logical-identity intake v1](../../../M05-session-continuity/LOGICAL_IDENTITY_CONTRACT.md) accepts only
local wrapper facts: stable client, conversation, turn, operation, and optional fork parent. D02-D04
context completeness, upstream ownership, durable binding, and reconstruction remain explicit unknowns.

## Production integration

- Wrapper client ID is atomically created once, fsynced, mode 0600, and stable across concurrent processes.
- Wrapper detects the real Grok version before launch and injects it with client/conversation/turn IDs,
  operation, and optional parent before every request.
- New, resume, continue, and fork argument resolution occurs before client launch. Missing recent identity,
  duplicate/conflicting flags, mismatched resume/session, fork without parent, and undetectable version fail.
- Pool intake validates all fields before account selection, constructs the reviewed M01 context and M02
  conversation signal, rejects `default`, and consumes wrapper/account identity headers rather than sending
  them upstream.
- Auxiliary session signals correlate only through an already validated local context and carry no binding
  authority.

## Real client matrix

- Grok CLI 0.2.93, seven processes: direct control; two concurrent new sessions; resume; fork; source after
  fork; continue after wrapper restart.
- All processes exited 0 and produced direct-equivalent fixture output.
- Ten model requests total; all eight wrapper model requests had turn/conversation/operation/version fields.
- Three distinct conversations, one stable wrapper client, all four operations, correct fork parent, stable
  resume/source, and distinct concurrent identities were observed.
- Native `x-grok-session-id` was empty on an early model request and changed later within the same
  conversation; it cannot replace the pre-request wrapper identity.
- Temporary login copy, session state, registry, sockets, and fixture service were removed; no real upstream
  or quota was used.

## Component verification

`npm run test:m02:followup` passed 25/25 cases, including duplicate/missing/forged input, stable event ID,
auxiliary correlation, atomic client-ID creation race, identity-header replacement, cancellation, and actual
pool rejection before token/upstream dispatch.

## Conclusion

T03 implements the accepted versioned wrapper launch and normalized intake contract without a shared
default or guessed D02-D04 facts. It remains `executed` until M02-V01 independently verifies the assembled
T01/T02/T03 path.
