# M10-T04 settings transition matrix

| Case | Result |
|---|---|
| no stored bundle | typed defaults with `source=default`, revision 0 |
| live setting update | stored value/source, revision increments, no restart requirement |
| restart setting update | stored value/source plus exact restart-required name |
| write-only setting | injected secret writer receives value; read DTO returns only `configured` |
| invalid/unknown setting | typed rejection before persistence |
| stale revision | `compare-and-set-conflict`, no bundle/audit commit |
| repeated idempotency key | prior revision replayed, no second secret write or audit |
| mixed safe/secret update | safe bundle and audit contain names/metadata only, never secret value |
