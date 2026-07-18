# M05-T02 conversation lifecycle and affinity-state evidence

- Result: `executed` for accepted wrapper identity and controlled ownership classifications.
- Implementation: `src/sessions/service.mjs`, schema/store conversation mapping and active-turn relations.
- Tests: `test/m05-session-lifecycle.test.mjs` and independent `test/m05-session-verifier.test.mjs`.

New, continue, resume, fork, complete, fail, cancel, duplicate, overlap, client conflict, mapping conflict,
upstream identity collision, 100 unrelated conversations, binding preservation, context/ownership classes,
cleanup, restart, and raw-identity absence pass. One partial unique index enforces one running/admitted turn per
conversation. Upstream identities are SHA-256 structural mappings; raw values are not retained.

D04 cross-account ownership remains unknown. `portable`/`non-portable` is only stored when supplied by an
accepted evidence source; no local test infers portability.
