# M09 Phase 2 domain schema contract

Contract ID: `grok-pool-domain-schema/v4`
Status: reviewed for M09-T01; external D04/D06/D08 behavior accepted by the owning M05/M06/M03 verifiers

## Design rule

The schema represents every M01–M09 authoritative relation without claiming unknown upstream behavior.
External facts always carry source/quality or an explicit `unknown` state. The database may store an
observed pool binding without asserting that upstream state is portable across accounts. OAuth credential
values never enter general domain tables.

## Authoritative relations

| Relation | Identity and invariant | Evidence-gated fields |
|---|---|---|
| accounts | arbitrary rows; stable pool ID; unique hashed upstream identity | authorization/health state may be `unknown` |
| credential references and envelopes | account + generation + opaque reference; AES-GCM ciphertext, nonce, tag, and key version in a vault-only relation | plaintext never enters general relations; remote revoke behavior is supplied by accepted M03 D08 evidence |
| OAuth transactions | one-use hashed state/redirect plus authenticated encrypted PKCE verifier and OIDC nonce; status/version/expiry are durable | real provider revoke/reject/reauthorize behavior is accepted by M03-V02 |
| authorization metadata | plan/capabilities with independent source, quality, observation/freshness, authorization/refresh times, and error class | unsupported profile facts remain `unknown` |
| refresh operations | one active operation per account, base credential generation, durable terminal status and recovery class | provider rotation and invalid_grant recovery semantics are accepted by M03-V02 |
| scheduler health/admissions/decisions | CAS health, bounded active/queued claims, durable affinity decision and per-account explanation | cross-account ownership and replay safety remain D04/D06-gated |
| scheduler service state | monotonic assignment counts used by deterministic weighted fairness | counter does not claim upstream capacity |
| conversation mappings/recovery/links | hashed upstream namespace mapping, one active turn, explicit interrupted recovery, validated usage/migration references | context and ownership remain accepted classifications or `unknown` |
| migration transitions | monotonic per-migration sequence from proposal through terminal outcome, linked to source/target/binding | controlled portable fixtures do not prove real cross-account portability |
| conversations | wrapper conversation/client/parent IDs; lifecycle/version | context and ownership quality are explicit enums including `unknown` |
| bindings | at most one active binding per conversation; CAS version | binding does not prove upstream ownership/portability |
| turns and requests | stable IDs, lifecycle, route and timestamps | content is excluded |
| attempts | request/account/ordinal, output boundary, side-effect and outcome | unknown failure/output remains explicit |
| quota and usage | attributed source observation, model/scope/category, freshness/reset/capacity, immutable correction chain, quality and time | absent numeric values remain NULL, never zero |
| decisions | versioned reason/input-quality/outcome record | unsupported cells are stored as manual/terminal, not auto-replay |
| migrations | source/target/state/attempts and linked request/turn | ownership/context gates remain recorded |
| events and audits | immutable IDs, correlation/causality/sequence and content-free JSON | direct identifiers, credentials and content forbidden |
| settings | versioned key/value with CAS | secrets forbidden; key material belongs to M09-T02 |
| entity leases/idempotency | transactional owner/version/expiry and unique operation key | no business policy |

## D02/D04/D07/D08 treatment

- D02 supplies accepted wrapper client/conversation/turn/parent IDs.
- D07 supplies metric source/quality/unknown semantics.
- D04 remains unknown: `ownership_quality` defaults to `unknown`; no schema transition infers portability.
- D08 official documentation confirms PKCE and refresh grants, but rotation/revocation remain unknown.
  General tables store authorization state and a vault generation reference. Local transaction semantics
  are implemented by M09-T02/M03-T02; real server rotation and revocation remain evidence-gated.

This is sufficient for M09-T01 because it fixes representation and invariants while keeping the unresolved
behaviors impossible to misread as accepted facts.
