# M02-E03 — Compatibility and forwarding contract

Status: accepted
Module: M02
Requirements: M02-R01, M02-R02, M02-R06, M02-R07
Depends on: M02-E01; M02-E02
Verified by: M13-V01
Evidence harness: [accepted M13-T01 evidence](../../M13-testing-release/evidence/M13-T01/index.md)

## Question

Which request and response fields must be forwarded, removed, replaced, normalized, or rejected, and how
can the service detect an unsupported client/upstream protocol change?

## Execution procedure

1. Derive a field-by-field contract from accepted M02-E01/E02 evidence.
2. Mutate optional, unknown, credential, correlation, compression, and hop-by-hop fields in mock fixtures.
3. Test missing/changed version and feature signals.
4. Compare direct-to-upstream and through-pool observable results for supported flows.
5. Define startup/runtime compatibility diagnostics for detected and undetectable changes.

## Verification cases

- Credential headers cannot pass from client to upstream unchanged.
- Required client and SSE semantics remain equivalent through the pool.
- Unknown safe extension fields follow an explicit policy.
- Hop-by-hop and conflicting length/encoding fields are handled correctly.
- Unsupported detected versions fail or warn exactly as specified.
- Evidence contains no credential or prompt/response body by default.

## Required evidence

Versioned forwarding table, mutation-test results, direct-versus-proxy comparison, redaction audit, and
`evidence/M02-E03/index.md`.

## Cleanup and rollback

Delete mutated credential fixtures and stop mock services.

## Result update

Publish the accepted M02 protocol version contract and create forwarding/compatibility implementation
tasks plus their regression verification.

## Completion condition

Every observed field and version condition has an accepted behavior, with unsupported behavior surfaced
truthfully.

## Acceptance note

M13-V01 accepted the conditional CLI 0.2.93 forwarding and compatibility result on 2026-07-17. The
versioned rules are recorded in [PROTOCOL_CONTRACT.md](../PROTOCOL_CONTRACT.md) and production delivery is
owned by [M02-T01](M02-T01-production-protocol-adapter.md).
