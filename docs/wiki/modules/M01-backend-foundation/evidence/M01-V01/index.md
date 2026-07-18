# M01-V01 evidence — independent runtime and gateway verification

Result: accepted on 2026-07-17.

## Independent checks

- `node --test test/m01-gateway-verifier.test.mjs` passed.
- A clean application served 100 concurrent real HTTP requests across 10 synthetic authorized accounts.
- An independent SQL oracle reconciled exactly 100 conversations, bindings, turns, requests, attempts,
  and admissions; every turn/request/attempt completed and every admission released.
- Every request had a correlated M01/M02/M04/M05/M08 timeline; no request/attempt orphan existed.
- Observed upstream concurrency was greater than one and never exceeded the declared global limit of 32.
- Content and credential canaries were absent from every durable event payload.
- `test/m01-runtime.test.mjs` independently covers configuration, writer conflict/loss, startup rollback,
  health degradation, shutdown drain/cancel, route separation, and redacted diagnostics.

## Conclusion

M01-R01–R09 pass for the accepted wrapper and programmable-upstream contract. External real-account facts
remain owned by their M03/M05/M06 gates and are not inferred here.
