# M06-E01 evidence

- Date: 2026-07-18
- Result: conditional real cross-account text portability accepted; complete safe-default matrix retained

| Output/context boundary | Replay outcome |
|---|---|
| no output, complete context, replay-safe | automatic with bounded attempts |
| no output, complete context, side-effect uncertain | conditional |
| no output, incomplete context | inconclusive; do not retry |
| partial text | terminal; expose recovery state |
| tool or external side effect | manual-action |
| terminal event | terminal/idempotent completion handling |

Migration transaction crashes at proposed, reconstructing, and ready recover to the truthful source
binding; only committed state changes binding. Mock tests cover text/tool boundaries, duplicate terminal,
attempt safety, and recovery.

The two-account D04 follow-up accepted bidirectional cumulative uncompressed text continuation on the
opposite account with a complete response and no ownership/authorization denial. This supplies the real
portability predicate for the already bounded pre-output reconstruction cell. It does not make tool,
compacted, partial-output, side-effect, or unknown cells automatic; those remain manual, terminal, or
fail-closed exactly as declared above.
