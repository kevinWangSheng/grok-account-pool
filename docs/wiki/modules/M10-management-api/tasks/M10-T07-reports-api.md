# M10-T07 — Reports API

Status: draft
Module: M10
Requirements: M10-R01, M10-R02, M10-R04, M10-R07, M10-R09, M10-R12
Depends on: M08-T04 executed with task checks passing; M07-V01 and M10-V01 accepted
Verified by: M13-V07
Test plan: [Full-product test plan](../../../FULL_PRODUCT_TEST_PLAN.md)

## What to build

Add one canonical typed report endpoint and generated client supporting preset/custom ranges, timezone,
account/model/session/client filters, bucket granularity, summary/comparison, series, distributions and daily
detail from M08/M07 domain results.

## Scope

- Include versioned schema, validation, generated client and assembled HTTP behavior for historical reports.
- Consume M08/M07 results without rebuilding aggregates from paginated resources.
- Exclude UI rendering and unsupported provider cost.

## Contract rules

Use bounded range and cardinality, explicit retained coverage, stable dimension identifiers and null/source/
quality/freshness. Reject invalid/inverted/oversized ranges and unknown groupings with typed errors. Do not
return cost for unsupported providers or build report values from paginated request pages.

## Expected behavior

- One request returns a snapshot-consistent report whose summary, comparison, series, distributions and table
  share range/filter/source metadata.
- Empty, zero, missing, stale, partial and retained-away values remain distinguishable.
- Invalid ranges/groupings and unavailable dependencies return stable typed errors.

## How to verify

```text
npm run check
npm run management:contract
npm run web:typecheck
npm run test:m08
npm run test:m10
npm run phase3:harness
npm run evidence:check
```

Compare assembled HTTP results with independent M08/M07 manifests for the same frozen observation boundary;
compile and exercise the generated client, including schema-negative responses.

## Verification cases

All range/filter/grouping combinations, empty/zero/unknown/partial/retention states, schema negatives,
generated-client determinism, source reconciliation, concurrent snapshot, response size/latency and privacy.

## Required evidence

OpenAPI/client diff, endpoint/filter matrix, golden HTTP results, source reconciliation, negative/threshold/
privacy reports, commands and `evidence/M10-T07/index.md`.

## Cleanup and rollback

Remove isolated services/stores and transient generated reports.

## Result update

Update M10 baseline/registry and mark M11-T07 ready.

## Completion condition

The generated client reproduces every accepted historical report without unsupported fields or snapshot
inconsistency and M13-V07 accepts it.
