# M06-T01 failure and recovery decision evidence

- Result: `executed` against accepted typed protocol/capacity boundaries.
- Implementation: `src/recovery/decision-engine.mjs`.
- Tests: `test/m06-decision-engine.test.mjs`.

Authorization, ownership, quota exhaustion, ambiguous rate-limit/exhaustion, timeout, network, upstream
server, malformed stream, cancellation, client disconnect, and unknown remain distinct. The Cartesian
failure/output/replay/context/ownership/side-effect matrix asserts that an automatic action is possible only
with no output, no side effect, proven replay safety, and complete cumulative uncompacted text. Partial
output is terminal; possible/observed side effects are manual; unknowns fail closed; attempts are bounded.

Migration proposals additionally require `portable` ownership and an M04-eligible target. This is a
production rule, not a claim that current real xAI conversations are portable.
