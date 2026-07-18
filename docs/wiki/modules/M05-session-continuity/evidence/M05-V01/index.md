# M05-V01 evidence — Durable session and crash recovery

Result: accepted on 2026-07-18 after M05-V02 acceptance.

`npm run test:m05` passed 9/9. The focused suite independently reproduced lifecycle history and fork
separation, rejected global fallback/mapping reuse/overlap/invented completion mutations, injected late
transaction failures, restarted committed and interrupted state, and used real SIGKILL boundaries before
and after commit. Usage and migration links remained idempotent and cleanup preserved structural history
without retaining content bodies.

The accepted result covers M05-R07/R08 and the M13 crash/recovery boundary. Temporary databases and child
processes were cleaned by the test harness.
