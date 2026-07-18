# M03-E01 evidence

- Date: 2026-07-18
- Result: accepted real destructive and controlled lifecycle contract
- Commands: `npm run test:m03`, `npm run m03:d08:revoke`, browser reauthorization, and
  `npm run m03:d08:recovery`

The controlled fixture rejects unknown/replayed state, records denied authorization without mutation,
deduplicates reauthorization, serializes concurrent rotation to one upstream operation, commits one new
generation atomically, models interruption as no generation change, and makes revocation ineligible.
The retained real account successfully refreshed and completed model requests. On 2026-07-18 a second
explicitly disposable account completed the destructive D08 matrix: pre-revocation refresh returned 200
and rotated the refresh credential; remote revocation returned 200; reuse of the revoked credential
returned 400 `invalid_grant`; browser reauthorization deduplicated to the same identity and retained two
accounts; the replacement credential refreshed with 200 and rotated again. The retained first account was
not revoked or mutated by the destructive flow.

No credential, authorization code, email, or raw account identifier is stored in evidence. The sanitized
transition record is [transition-matrix.json](transition-matrix.json).
