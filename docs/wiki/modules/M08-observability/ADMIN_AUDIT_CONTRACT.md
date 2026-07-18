# M08 administrative audit contract

Contract ID: `grok-pool-admin-audit/v1`
Status: reviewed for M03-T01; query/retention/export remain M08-T02 owned

Every accepted account mutation appends exactly one immutable audit record in the same transaction as the
state change. It contains stable audit identity, actor type, action, target type, account pseudonym,
timestamp, prior/new administrative version, and content-free reason/effect codes.

It excludes credentials, OAuth material, upstream identity, email/user identifiers, prompt/response/tool
content, and raw account IDs. Retried operations with the same idempotency key return the original state
without appending another audit record; reuse for different semantics fails.
