# M13-T03 fixture and fault catalog

| Area | Implemented controls | Observable proof |
|---|---|---|
| isolated state | 0700 root/store/key/evidence/backup/restore directories; 0600 synthetic key | permission assertions and cleanup report |
| account pool | recorded-seed arrays at 0/1/2/10/100/arbitrary stress count; all ten account states | stable deep equality and no fixed slots |
| time | manually advanced clock, ordered/nested timers, cancellation | exact event order and zero pending timers |
| HTTP/OAuth | real loopback HTTP, programmable routes, issue/deny/replay/refresh/revoke | status/body assertions and simulated labels |
| streaming | chunked SSE consumer, ordered events, cancellation signal, 64 MiB default bound | event sequence and intentional small-bound rejection |
| concurrency/load | all-settled concurrency and bounded workers with p50/p95/p99/max | request/failure counts and latency report contract |
| failure boundaries | before request/headers/content, partial/tool/terminal, cancel/disconnect, malformed/idle/status | named selectable catalog entries |
| transaction crash | token, assignment, turn, accounting, migration, backup, restore commit checkpoints | marker persistence and forced `SIGKILL` exit |
| storage failure | byte corruption and file-permission changes | exact changed byte/mode inspection |
| live events | ordered SSE frame consumption and bounded backlog | ordered drain and intentional backpressure failure |
| assembled coverage | M01-M09, six Phase 2 suites, simulated/real labels, threshold declaration | positive report plus omission/canary negative cases |
| forced cleanup | registered async resource close plus recursive isolated-state removal | zero harness leak count and absent root |
