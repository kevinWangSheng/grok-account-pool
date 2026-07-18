# M03-T01 arbitrary-count account controls evidence

- Task: [M03-T01](../../tasks/M03-T01-account-model-and-controls.md)
- Date: 2026-07-17
- Environment: Node v24.18.0, M09 SQLite store, synthetic accounts only
- Result: executed and accepted by M03-V01

## Contracts and implementation

- [M05 binding-control contract](../../../M05-session-continuity/BINDING_CONTROL_CONTRACT.md)
- [M08 administrative-audit contract](../../../M08-observability/ADMIN_AUDIT_CONTRACT.md)
- `src/accounts/service.mjs`: arbitrary collection, register, enable/disable/drain/remove, label, priority,
  weight, CAS, idempotency replay, HMAC pseudonyms, and transactional audit.
- `src/storage/store.mjs`: M09-T01 account, binding, idempotency, and immutable audit repositories.

Drain blocks new assignment and preserves existing bindings. Disable blocks new assignment and leaves
existing bindings for typed manual/later recovery. Remove is terminal and atomically rejected until all
bindings are released. It records a required future vault-cleanup effect; it does not claim M03-T02/M09-T02
credential deletion is implemented.

## Implementation verification

Nine implementation cases passed:

- exact 0, 1, 2, 10, and 100 account checkpoints without fixed slots;
- complete enable/disable/drain/remove allowed and rejected transitions;
- binding-preserving drain/disable and binding-gated remove;
- label/priority/weight boundaries with no partial mutation;
- exact idempotent replay with one audit;
- stale competing CAS with one winner;
- pseudonymous content-free audits;
- duplicate upstream identity and invalid-operation rollback;
- committed state/audit/idempotency after restart.

Command: `npm run test:m03`.

## Privacy and cleanup

Only synthetic UUIDs/hashes and temporary SQLite stores were used. Audit records contain an HMAC
pseudonym, versions, states, and effect/reason codes; they exclude raw account identity, label,
authorization material, and content. All stores and locks were removed.

## Conclusion

M03-T01 fully implements M03-R02/R06 account collection and administrative controls. OAuth/token lifecycle,
credential deletion, and external authorization truth remain correctly owned by M03-T02/M09-T02.
