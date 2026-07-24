# Snapshot and concurrency result

`Phase2Store.readSnapshot` wraps every multi-statement summary in one synchronous SQLite read transaction.
A dedicated writer connection starts an uncommitted request insert while the reader summarizes. The reader
returns the pre-insert total consistently across summary and buckets; after commit, a new call returns the
new total. No section mixes pre- and post-write state.

The bounded aggregate cache is validated inside that transaction with:

- a per-store monotonic mutation counter, covering updates as well as inserts through the authoritative writer;
- append watermarks for requests, attempts, usage, conversations, turns and bindings, covering external append
  visibility;
- timeframe/aligned-window/TTL cache identity;
- at most eight entries and a 30-second backstop TTL.

A cache hit still runs the watermark reads and active-session fact query in the current snapshot. Active
sessions are intentionally not replayed from the cached aggregate because membership can expire without a
storage mutation. Tests cover identical hit, store update invalidation, external append invalidation and
no-write TTL crossing. F06 does not use unchanged cache hits for its gate: every warmup and sample performs
an admitted-to-running state transition, advancing the mutation counter and recomputing the aggregate.

Production correctness assumes the repository's single authoritative writer contract for updates; an
out-of-contract direct SQLite UPDATE cannot advance the in-process mutation counter and is not claimed as a
supported production writer path.
