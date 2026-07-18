# M07-V01 independent accounting and capacity verification

- Task: [M07-V01](../../tasks/M07-V01-accounting-and-capacity.md)
- Date: 2026-07-17
- Result: accepted M07-T01 and M07-T02

## Independent procedure

The verifier generated 40 usage observations across all five token categories, added separately generated
late corrections, selected active leaves directly from raw ledger rows, and recomputed category totals
without using production aggregation code. It also challenged the D07 ambiguity boundary with a bare 429
and challenged projection authority with missing inputs.

Additional implementation tests exercised all accepted classes/qualities/freshness values, partial and
missing categories, duplicates, contradictions, retry/migration/cancellation attribution, reset/freshness
boundaries, authoritative precedence, 1,001-row pagination, interleaved reads/writes, and restart.

## Reproduced result

- raw-row leaf totals matched every production aggregate category;
- corrected source rows remained present but did not count;
- bare HTTP 429 stayed `rate-limit-or-exhaustion`, not `quota-exhausted`;
- missing projection inputs stayed `unknown`;
- derived projection output did not change authoritative capacity;
- M07 suite: 14 passed, 0 failed after the interleaving case was added;
- M08 interface suite: 23 passed, 0 failed;
- M09 schema/repository suite: 15 passed, 0 failed after schema v2 expectation alignment.

Commands: `npm run check`, `npm run test:m07`, `npm run test:m08`, `npm run test:m09`, `npm test`,
`npm run evidence:check`, and `npm run phase1:audit`.

## Decision

Accept M07-R01–R08 for the D07-supported and explicitly unknown source boundary. This accepts production
ledger, reconciliation, aggregates, reset/freshness behavior, scheduler snapshot, and projections. It does
not claim a real observed quota reset, a plan-specific exhaustion body, or that 429 alone proves
exhaustion. Assembled M02/M04/M05/M08 producer-consumer behavior remains M13-V04 work.
