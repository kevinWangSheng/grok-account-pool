# Compatibility matrix

Each executed row records evidence rather than implied support.

| OS | Node | Grok CLI | Observation date | New | Continue | Resume | Fork | Tools | Cancel | Identity | Actual-proxy stream | Result | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| macOS 26.1 | Node v24.18.0 | 0.2.93 (`f00f96316d4b`) | 2026-07-17 | pass via wrapper | pass via wrapper | pass via wrapper | pass via wrapper | conditional real-upstream | pass | pass via wrapper | pass | supported for accepted wrapper flows; tools conditional | M02-E01–E05, M02-V02, and M02-V01 |

Allowed cell values: `pass`, `conditional`, `unsupported`, `inconclusive`, `untested`. A row cannot be
`supported` while a required flow remains conditional, inconclusive, or untested. Mock cancellation does
not populate the actual-proxy column. Upstream behavior is observation-dated and is not assumed permanent.
