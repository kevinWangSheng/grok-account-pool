# M03-V01 independent account-control verification

- Task: [M03-V01](../../tasks/M03-V01-account-model-and-controls.md)
- Date: 2026-07-17
- Result: accepted M03-T01

## Independent procedure

A separately authored expected state model created a fresh account/store for every one of the sixteen
`enabled|disabled|draining|removed × enable|disable|drain|remove` cells. It also rebuilt cardinality,
metadata, binding, CAS, idempotency, audit, and restart fixtures without treating implementation output as
the expected oracle.

Command: `npm run test:m03`.

## Reproduced results

- Transition model: all 16 cells returned the independently expected next state or typed rejection and
  invalid cells retained their prior version.
- Cardinality: 0/1/2/10/100 rows and 100 distinct hashed identities passed.
- Metadata: priority and weight upper boundaries committed with CAS.
- Binding: remove failed with `account-has-bindings`; no binding was silently migrated or deleted.
- Concurrency/idempotency: a stale intent lost, an exact retried intent returned its original audit result,
  and only one mutation/audit existed.
- Audit: three independently inspected events used pseudonyms and contained no raw account ID or
  token/credential/prompt/response-body class.
- Restart: state, audit identity, and exact idempotent result survived close/reopen.

Four independent verifier cases and nine implementation cases passed, 13 total, 0 failed.

## Decision

Accept M03-T01 and M03-V01 for M03-R02/R06. This accepts arbitrary-count administrative lifecycle behavior,
not OAuth/token behavior. The later M03-V02 evidence separately accepts OAuth/token behavior including D08.
