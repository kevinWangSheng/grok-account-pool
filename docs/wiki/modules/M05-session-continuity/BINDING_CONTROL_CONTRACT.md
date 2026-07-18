# M05 account-control binding contract

Contract ID: `grok-pool-binding-control/v1`
Status: reviewed for M03-T01; migration/ownership behavior remains M05/M06 gated

| Account control | New bindings | Existing active bindings | Safe T01 outcome |
|---|---|---|---|
| enable | may become administratively eligible | unchanged | account state changes only |
| drain | blocked | preserved | future turns keep binding only if other eligibility contracts allow; no migration inferred |
| disable | blocked | preserved but administratively unavailable | later request must receive typed unavailable/manual handling; no auto-migration inferred |
| remove | blocked | removal rejected while any non-released binding exists | caller must drain/release/migrate through accepted later contracts |

This fail-closed contract lets M03 implement controls without guessing D04 ownership or M06 reconstruction.
Bindings are changed only by M05/M06 transactions, never silently by an account metadata update.
