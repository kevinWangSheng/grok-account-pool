# M02-E03 evidence

- Date: 2026-07-17
- Result: conditional for Grok CLI 0.2.93; unknown versions fail or warn truthfully
- Commands: `npm test`, `npm run evidence:check`

The mutation fixture removes client authorization, cookie, proxy authorization, host, connection,
content-length, transfer-encoding, and client token-auth fields. The pool supplies its selected account
authorization and fixed token-auth marker. Safe extensions are forwarded. Response hop-by-hop encoding
fields are removed while status, content type, SSE bytes, and safe headers are preserved.

Version 0.2.93 is the only exercised client version and is `conditional`; a detected different version is
`unsupported` until its matrix runs. An undetectable version change produces an explicit warning rather
than support. Direct-versus-pool comparison is limited to observed status/event structure because storing
response bodies is prohibited.
