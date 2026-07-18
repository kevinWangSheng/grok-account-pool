# M11-V01 assembled web management UI verification

Date: 2026-07-17  
Status: `executed`; automated verification passed, human visual and screen-reader acceptance pending.  
Environment: production Vite assets served by the real same-origin M10 server; Chromium and WebKit; desktop,
390 px narrow viewport, 200% zoom, keyboard, and reduced motion.

## Automated result

The assembled product uses the generated 45-operation client over M10 only. Browser workflows cover the
shell and every workspace; pool/account details and all account controls; OAuth start/status/launch/callback/
cancel/reauthorize/refresh; request detail/timeline/export; session and migration detail/recovery; usage and
quota history; settings; backup create/status and restore preflight/confirmation/status; readiness,
diagnostics, audit list/export; and durable live replay.

Final reproduction commands and expected results:

```sh
npm run web:typecheck
npm run web:build
npm run web:test
npm run web:test:product
npm run web:test:scale
```

- Deterministic fixture suite: 42/42 across Chromium and WebKit.
- Same-origin assembled product suite: 18/18 (9/9 per engine) across Chromium and WebKit, including owner
  details, diagnostic download, migration recovery, disposable OAuth identities, legal disable/remove,
  real restore/restart/status, and threshold coverage; zero axe WCAG A/AA findings.
- Production shell: approximately 81.2 KiB gzip for JavaScript and CSS, below the 500 KiB ceiling.
- Initial retained live event is replayed (`cursor=0`) and the UI reaches `LIVE / event #N`.
- The assembled large fixture uses exact 1,000-account/10,000-request/1,000-session/10,000-event durable
  rows. Real cursor pagination appends 50 records per request with duplicate suppression; 100 rendered
  request cards used 2,073 DOM nodes. A bounded replay overflow reconciles the snapshot, resumes at the
  latest durable cursor, and returns to `live` within two seconds.

## Visual and accessibility evidence

- `assembled-overview-chromium.png`: desktop real-stack baseline.
- `assembled-accounts-narrow-chromium.png`: narrow real-stack controls and bounded reflow.
- Automated: semantic names/roles, axe WCAG 2.0/2.1/2.2 A/AA tags, deep links, visible keyboard focus,
  modal focus trap/restoration, Escape cancellation, reduced motion, narrow viewport, and 200% zoom.
- Human gate: visual hierarchy/legibility and VoiceOver or equivalent critical-workflow reading/order must
  be explicitly accepted. Automated success does not self-approve this row.

## Privacy and cleanup

OAuth state is consumed only by the callback request and the callback URL is immediately scrubbed. Tokens,
credentials, prompt/response/tool content, secret settings, raw filesystem paths, and unapproved identities
are absent from DOM, screenshots, downloads, errors, and evidence. The product server uses a disposable
store/key/backup root and removes it on shutdown; Playwright closes both browser profiles and ports.

## Current conclusion

No automated phase-blocking defect remains. M11-V01 remains `executed`, not `accepted`, until
the explicit human visual and screen-reader gate below is decided.
