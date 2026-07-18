# M02-E04 negative-input report

| Input | Required behavior | Result |
|---|---|---|
| missing recent identity with `--continue` | fail; no default | pass |
| both resume and continue | fail conflict | pass |
| duplicate session IDs | fail duplicate | pass |
| fork without source | fail missing source | pass |
| resume ID differs from session ID | fail mismatch | pass |
| forged inbound identity header | replace with wrapper identity | pass |
| two concurrent new sessions | preserve distinct identities | pass |
| wrapper client cancellation | close upstream within test deadline | pass |
| registry for another cwd | return no identity | pass |
| registry file/directory permissions | 0600/0700 | pass |
