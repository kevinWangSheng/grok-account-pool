# M10-T04 maintenance and restore matrix

| Case | Result |
|---|---|
| consistent backup | real M09 snapshot validated and catalogued by safe backup ID |
| backup DTO/download metadata | bounded filename/media/bytes/schema/status; no path, key, or manifest authentication |
| restore preflight | backup revalidated; scoped signed confirmation and durable status issued |
| confirmation tamper | rejected before executor |
| confirmation expiry | rejected before executor |
| repeated idempotency identity | prior durable result replayed |
| no restart orchestrator | durable `blocked`, exact `runtime-restart-orchestrator-required` reason |
| explicit executor success | status moves running to succeeded and records recovery flag/audit |
| executor failure | durable failed status; caller receives typed restore failure |
| response not flushed | durable `pending-response`; application and writer lease remain live; restore is rejected |
| response flushed | coordinator closes the application before low-level restore and then starts a replacement |
| restore validation failure | M09 preserves active bytes; coordinator restarts that prior state and records recovered failure |
| restore succeeds, restart fails | durable `restart-failed`; resume starts restored state without replaying restore |

The lifecycle coordinator calls low-level `restoreBackup` only after `application.shutdown()` reports
`stopped` and the active application reference is cleared. Production HTTP composition remains a shared
mainline responsibility.
