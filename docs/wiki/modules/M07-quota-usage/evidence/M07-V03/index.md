# M07-V03 evidence — clean source-decision verification

- Date: 2026-07-21
- Decision: **PASS — M07-E03 source contract accepted within explicit restrictions**
- Run ID: `df359635-3cd0-4596-83c2-f79a01ab2880`
- Verification network access: none
- Verification credential access: none
- Live command executed by verifier: no

## Independent result

The private E03 directory contains one lock, one run record and one completed marker, all sharing the
declared run ID. Exactly four raw route files exist. Each required GET and the conditional minimal response
has one attempt; credential preflight refresh count is zero and there is no retry. Claim, start,
provider-route start, four observation timestamps and completion are ordered.

An independent field walker reproduced every raw body hash, byte count and normalized field-path/type set.
Raw, private sanitized and completed metadata correlate 4/4 on run ID, status, timestamp, hash and bytes.
Private permissions are 0700/0600. E02 private evidence predates the E03 claim and the E03 script/test path
guard refuses any E02 evidence target.

The tracked E03 and V03 packets contain only sanitized shapes, route metadata, hashes, counts, timestamps
and decisions. Independent scanning found no response values, identity, token, credential, email or private
credential path.

## Accepted boundary

Billing-period metadata and the subscription label are accepted for the observed CLI OAuth account class.
History/on-demand numeric leaves, cost ticks and rate-limit limit/remaining headers are conditional because
units, conversion, streaming/cross-request stability or window duration are not established. Usage token
category shapes are accepted for the one non-streaming response and retain upstream category semantics.

Nothing is generalized to Web SSO, API-key providers, every account, or every plan. No reset header or
plan-specific exhaustion form was observed; both remain unverified. `cost_in_usd_ticks` must not be converted
to or displayed as USD from this evidence.

## Artifacts

- [`independent-lineage.json`](independent-lineage.json)
- [`budget-reconciliation.json`](budget-reconciliation.json)
- [`source-decision-matrix.json`](source-decision-matrix.json)
- [`redaction-report.json`](redaction-report.json)
- [`verification-report.json`](verification-report.json)
- [`commands.txt`](commands.txt)
- [`cleanup-decision.md`](cleanup-decision.md)

M07-E02/V02 remains `in-progress` incident history. E03 private evidence was retained and not deleted.
