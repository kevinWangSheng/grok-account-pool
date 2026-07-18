# D08 implementation boundary

Status: accepted after real destructive upstream comparison
Observed: 2026-07-18

## Checked facts

- Official Grok Build documentation describes browser/device sessions as refreshable, configurable OIDC as
  PKCE plus refresh grant, and logout as clearing cached credentials. It does not define refresh-token
  rotation, remote revocation, rejected-refresh classes, or destructive reauthorization recovery.
- The installed Grok CLI is `0.2.93 (f00f96316d4b)`, SHA-256
  `2a97ba675bd992aa9b981e2e83776460d94f469b510c0b8efe28b50d236d767c`.
- Static strings in that exact binary identify `auth.json.lock`, sibling-token adoption, sibling-rotation
  detection, lock-timeout handling that avoids refresh-token reuse, refresh persistence success/failure,
  and cached-token fallback. This proves the shipped client contains those branches; it does not prove a
  particular xAI server response or that every branch works at runtime.
- The retained real account has completed a refresh and request. Controlled M03 fixtures already prove
  callback rejection, reauthorization deduplication, serialized refresh, atomic generation, interruption,
  and scheduler-ineligible revocation state without treating the mock server as xAI.

## Accepted local transaction rules

M09 may implement and verify the following without a disposable upstream account:

1. Credential generations use compare-and-set and one local writer.
2. A refresh response that omits a new refresh token preserves the last durable refresh token.
3. A non-empty replacement refresh token becomes active only in the same durable commit as its access
   token and expiry metadata.
4. Failure before commit leaves the prior generation active. Ambiguous failure after commit is resolved by
   reading the durable generation rather than replaying blindly.
5. Concurrent refresh work is serialized per account; a loser rereads the winning generation.
6. Rejected/unknown credentials can be made locally ineligible and require reauthorization without
   claiming the exact upstream reason.
7. Local logout/removal invalidates caches and deletes the encrypted local credential. It is not described
   as remote revocation or physical SSD erasure.

These rules are sufficient for encryption, key management, cache invalidation, crash-safe local rotation,
and logical deletion. They do not unlock M03-T02/V02's claims about real deny, remote revoke, server-side
rotation, identity reauthorization, or plan/profile behavior.

## Accepted external result

The disposable second account was refreshed, remotely revoked, rejected with 400 `invalid_grant`, and
reauthorized through the browser. Reauthorization retained the same account identity, replaced the revoked
credential, preserved the two-account collection, and refreshed successfully with another observed server
rotation. The legacy page's `可用` label was not used as authorization evidence because it reflects only
the in-memory cooldown state.
