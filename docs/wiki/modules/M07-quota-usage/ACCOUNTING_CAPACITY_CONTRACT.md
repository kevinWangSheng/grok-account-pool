# M07 accounting and capacity contract

Contract ID: `grok-pool-accounting-capacity/v1`
Status: accepted by M07-V01

## Source ledger

Every quota row retains source-observation ID, account, optional conversation/model, scope, metric, numeric
value or `NULL`, unit, source, quality, freshness, freshness deadline, reset observation, capacity class,
correction link, and observation time. Every usage row is joined from its attempt to request, account, and
logical conversation and retains model, token category, numeric value or `NULL`, source, quality,
freshness, correction link, and time.

`authoritative`, `derived`, `estimated`, and `unknown` are distinct. An `unknown` quality row cannot carry a
number. Absent token categories create no row; an explicitly observed unknown category creates one `NULL`
row. Input, output, reasoning, cached, and total remain separate and are never added together as if they
were mutually exclusive usage.

Source-observation plus category is the usage idempotency key; source-observation is the quota key. Exact
replays return the original row and different semantics fail. Corrections append a new row and point to
one prior row. A row has at most one direct successor, so correction history is a non-branching immutable
chain and reconciliation selects only chain leaves.

## Capacity classification

| Observation | Normalized class |
|---|---|
| accepted exhaustion discriminator or authoritative remaining `0` | `quota-exhausted` |
| HTTP 429 without a discriminator | `rate-limit-or-exhaustion` |
| accepted concurrency discriminator | `concurrency-limited` |
| HTTP 401 or accepted credential discriminator | `authorization-invalid` |
| accepted plan discriminator | `plan-restricted` |
| HTTP 503 or accepted overload discriminator | `upstream-overload` |
| authoritative positive remaining or explicit recovery | `available` |
| insufficient evidence | `unknown` |

This table does not claim that every real upstream class has been observed. It encodes the accepted D07
boundary: a bare 429 is never silently treated as quota exhaustion.

## Aggregates and capacity

Usage aggregates may group by account, model, conversation, request, and attempt and may apply a half-open
observation-time range. Each category reports known total, known-row count, and unknown-row count. The
aggregate is recomputed from active ledger leaves, so duplicates and corrected rows cannot count twice.

For each quota metric, the scheduler snapshot selects the highest-quality observation and then the newest
observation at that quality. A derived or estimated value therefore cannot replace an authoritative
metric. `fresh_until <= now` degrades freshness to stale. Passing an exhausted row's observed reset time
changes its class to unknown/stale until an explicit recovery observation arrives; history is retained.

## Projection threshold

Linear projected exhaustion requires a known remaining value and at least two known observations in the
same token category over a positive time interval with positive consumption. All-authoritative inputs
produce a `derived` projection; any lower-quality input produces `estimated`; insufficient inputs remain
`unknown`. The projection is a separate output with `doesNotOverrideCapacity: true` and never mutates the
scheduler snapshot.

Repository queries are bounded to 1,000 rows per page. Reconciliation exhausts stable ID pages, allowing
arbitrary ledger size without an unbounded database read.
