# M07-T02 reconciliation, aggregate, and capacity evidence

- Task: [M07-T02](../../tasks/M07-T02-reconciliation-aggregates-and-capacity.md)
- Date: 2026-07-17
- Result: executed and accepted by M07-V01

## Implementation and results

`src/accounting/reconciliation.mjs` pages the ledger, selects immutable correction leaves, recomputes
category aggregates, builds source/quality/freshness-preserving scheduler snapshots, retains reset history,
and produces separately labelled projections.

The deterministic tests reproduced:

- original partial output `NULL`, late authoritative correction, and later input usage without double count;
- exact account/model/conversation/request/attempt aggregate totals independently traceable to leaf rows;
- an authoritative exhausted snapshot remaining selected over a newer estimate;
- freshness degradation at the declared deadline and unknown/stale capacity after the reset boundary;
- explicit authoritative recovery without deletion of exhaustion or estimated observations;
- derived linear projection from authoritative inputs while authoritative capacity stays `available`;
- 1,001 quota observations across two bounded repository pages;
- interleaved committed ingestion/query boundaries, eight repeated read schedules, close/reopen, and exact
  aggregate recomputation after restart.

The accepted threshold and precedence rules are in
[ACCOUNTING_CAPACITY_CONTRACT.md](../../ACCOUNTING_CAPACITY_CONTRACT.md). Command: `npm run test:m07`.

All clocks, histories, failures, and accounts are synthetic. No cleanup or external-account restoration is
required beyond automatic temporary-directory removal.
