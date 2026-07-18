# M02-E04 evidence

- Task: [M02-E04](../../tasks/M02-E04-pre-request-conversation-correlation.md)
- Date: 2026-07-17
- Result: `supported-wrapper`; independently accepted by M02-V02

## Environment and external impact

- macOS Darwin 25.1.0 arm64, Node v24.18.0, Grok CLI 0.2.93 (`f00f96316d4b`).
- The retained Grok login record was copied into a mode-0600 temporary `GROK_HOME` only so the real client
  selected its CLI-proxy transport. Every model request terminated at a local synthetic service.
- No real upstream request, quota consumption, credential rotation, authorization change, account cooldown,
  or retained conversation was created. The temporary login copy, sessions, registry, and service were removed.

## Procedure

1. Implement a wrapper-owned loopback proxy that replaces forged identity headers and injects client,
   logical-conversation, parent-conversation, and turn identities before forwarding.
2. Resolve new, explicit session, resume, continue, and fork launch arguments before starting Grok; reject
   unresolved, duplicate, conflicting, and mismatched inputs.
3. Run Grok directly and through the wrapper against the same deterministic Responses-API fixture.
4. Run two concurrent new conversations, resume one, fork it, continue the source after the fork, and run
   `--continue` after independent wrapper process restarts.
5. Exercise cancellation, forged headers, registry permissions, and missing/duplicate input negatives.

Commands:

- `npm run test:m02:followup`
- `npm run m02:e04:smoke`

## Artifacts

- [identity and lifecycle matrix](identity-matrix.json)
- [negative-input report](negative-inputs.md)
- Source: `src/protocol/identity-wrapper.mjs`, `scripts/grok-pool-wrapper.mjs`,
  `scripts/m02-e04-grok-smoke.mjs`, and `test/m02-identity-wrapper.test.mjs`.

## Observed result

- Direct control and six wrapper flows all exited 0 and parsed the same fixture output.
- Ten actual Grok `/responses` requests were observed; all eight wrapper requests carried a pre-request
  conversation ID and turn ID. Concurrent sessions had distinct IDs.
- Resume and source-after-fork retained their source ID. Fork requests used a distinct ID plus the source
  parent ID. Continue used the cwd-scoped private registry rather than a shared default.
- Client-supplied forged identity headers were replaced. Missing recent identity, duplicate IDs,
  resume/continue conflicts, fork without source, and resume/session mismatch failed explicitly.
- Wrapper cancellation closed the upstream socket within the 500 ms test deadline.
- Targeted follow-up inspected the previously unclassified native `x-grok-session-id` structurally. It was
  present but empty on an early model request and changed within each new conversation, so it is not a
  stable pre-selection identity. Native conversation/request headers were likewise observed but do not
  replace the wrapper lifecycle contract.

## Boundary

The accepted candidate contract is one logical conversation per wrapper-managed Grok process/session.
Changing sessions inside an already-running interactive TUI is not silently treated as supported by this
headless/versioned matrix; it must restart through the wrapper or receive a later verified dynamic hook contract.

## Conclusion

The evidence supports the `supported-wrapper` outcome for the declared Grok 0.2.93 launch contract. It
does not claim that the unwrapped client exposes an existing pre-request identity. M02-V02 independently
reproduced and accepted the matrix.
