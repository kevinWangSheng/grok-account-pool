# M04-T01 eligibility and selection evidence

- Result: `executed` against the controlled account/capacity contracts.
- Implementation: `src/scheduling/policy.mjs`.
- Tests: `test/m04-scheduler-policy.test.mjs` and independent `test/m04-scheduler-verifier.test.mjs`.
- Measurement: `npm run m04:t01:measure`.

## Results

- Account counts 0/1/2/10/100 and 10,000 have no slot assumptions.
- Independent verifier enumerated 960 administrative × authorization × health × capacity products.
- Identical seed/state produces identical history across reversed input order and restored counters.
- 100,000 selections at weights 1:2:7 produced exactly 10,000:20,000:70,000, below the 0.5% error gate.
- 10,000-account selection, 100 post-warmup samples: p50 3.102125 ms, p95 3.852459 ms,
  p99 4.537709 ms, max 5.348916 ms against p99 ≤ 50 ms.
- Every decision labels capacity class, quality, freshness, treatment, weight/load inputs, candidates,
  exclusions, selected account, reason, and policy version.

Real xAI multi-account fairness is not claimed; it remains D04-gated.
