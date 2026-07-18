# M08-T01 event catalog

Contract: `grok-pool-observability/v2`

| Producer | Versioned event families |
|---|---|
| M01 | `runtime.request.admitted`, `runtime.request.completed` |
| M02 | 11 accepted `protocol.*` envelope types |
| M03 | `account.control.changed`, `account.authorization.changed`, `audit.mutation` |
| M04 | `scheduler.candidates.built`, `scheduler.selection.made`, `scheduler.binding.changed`, `scheduler.health.changed` |
| M05 | `conversation.lifecycle.changed` |
| M06 | `recovery.decision.made`, `recovery.migration.changed` |
| M07 | `accounting.quota.observed`, `accounting.usage.observed` |

Every event has stable event/source identity, producer, observed time, sequence, request/attempt/turn/
conversation/migration correlation where present, causal parent, keyed account pseudonym where present, and
a strict content-free data schema. Protocol v1 events retain client/upstream version, compatibility, source
quality, and correlation while adopting the M08 durable envelope.
