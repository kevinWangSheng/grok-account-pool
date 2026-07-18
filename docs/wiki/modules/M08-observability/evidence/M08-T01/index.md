# M08-T01 event model, correlation, and redaction evidence

- Task: [M08-T01](../../tasks/M08-T01-event-model-and-redaction.md)
- Date: 2026-07-17
- Result: executed and accepted by M08-V01

## Implementation

- `src/observability/events.mjs`: [versioned event catalog](event-catalog.md), strict producer schemas,
  stable source-derived IDs, correlation/causality, protocol normalization, account HMAC pseudonyms,
  administrative audit normalization, validation, and persistent ingestion.
- M07 acceptance advanced the event envelope to v2: accounting events now require freshness and model,
  while quota events additionally require scope, capacity class, freshness/reset deadlines. This was not
  represented as a backward-compatible v1 field addition.
- `src/storage/store.mjs`: exact semantic idempotency, causal foreign keys, request sequence uniqueness,
  restart persistence, and recursive content/credential/direct-account rejection.
- `test/m08-events.test.mjs`: ten implementation cases.

## Verified implementation cases

- all 14 operational and 11 protocol event types are uniquely catalogued;
- every operational type persists with request/attempt/turn/conversation/migration correlation;
- M02 v1 usage event retains compatibility and authoritative source quality;
- exact duplicate returns one event; changed semantics and sequence collisions fail;
- late sequence persists and sorts, while a missing causal parent fails until retried;
- keyed account pseudonyms are stable per key and opaque across keys;
- authorization, credential, refresh/access token, prompt, response body, tool arguments/results, direct
  account identity, and bearer-value canaries all fail without echo;
- unknown accounting value, version, field, identity, and quality cases fail closed;
- immutable M03 audit becomes one pseudonymous M08 event;
- event identity/idempotency/correlation survive restart.

Command: `npm run test:m08`.

## Conclusion

M08-T01 implements M08-R01–R04/R09 event modeling, privacy, correlation, causality, pseudonymization,
idempotency, and audit ingestion. Actual M04–M07 producer wiring remains an assembled-system responsibility,
not an inferred event source.
