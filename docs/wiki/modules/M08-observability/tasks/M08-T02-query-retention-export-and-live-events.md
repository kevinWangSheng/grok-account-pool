# M08-T02 — Query, retention, export, and live events

Status: accepted
Module: M08
Requirements: M08-R05, M08-R06, M08-R07, M08-R08
Depends on: M08-T01; M09-T01; accepted M07 query semantics; reviewed retention and event-backlog thresholds
Verified by: M08-V01, M13-V04

## What to build

Implement bounded search/filter/timeline queries, stable cursor pagination, retention/deletion, sanitized
export, diagnostic metrics, and resumable live-event delivery with backpressure and gap reporting.

## Scope

Included: bounded operational queries, cursors, retention, export, diagnostics, and live delivery. Excluded:
management HTTP/UI presentation and changes to source event semantics.

## Expected behavior

Verify concurrent inserts/deletes, identical timestamps, cursor resume, expired cursors, retention races,
referential/audit preservation, slow/disconnected consumers, bounded backlog, resume gaps, export redaction,
and metric truthfulness under load and restart.

## How to verify

Run concurrent writers/readers/retention workers and live consumers against isolated stores with fake time,
restarts, seeded canaries, and declared backlog/load thresholds.

## Verification cases

Cover filters, stable ordering, cursor resume/expiry, concurrent retention, required-reference preservation,
slow/disconnected consumers, backlog overflow/gaps, restart, export scans, and metric comparisons.

## Required evidence

Query/cursor model tests, concurrent retention histories, export secret scan, live-delivery order/backpressure
report, metric comparisons, and `evidence/M08-T02/index.md`.

## Cleanup and rollback

Remove temporary stores, cursors, exports, subscribers, and synthetic data.

## Result update

Update M08/M09 retention contracts and M10 interface inputs. Complete when M08-V01 accepts all bounded
query, retention, export, metrics, and live-delivery cases.

## Completion condition

M08-V01 accepts all bounded query, retention, export, metrics, and live-delivery cases.

## Accepted result

Accepted on 2026-07-17 by M08-V01. Signed snapshot cursors, filters, bounded retention, protected references,
sanitized export, diagnostics, live resume/backpressure/gaps/restart, and the predeclared 10,000-row query
threshold pass. See [M08-T02 evidence](../evidence/M08-T02/index.md).
