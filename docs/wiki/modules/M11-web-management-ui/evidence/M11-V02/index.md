# M11-V02 verification — UI architecture

Date: 2026-07-17
Status: `accepted`; the owner accepted the verified M11-E01 architecture decision on 2026-07-17.

The production fixture was rebuilt from clean generated output and challenged in Chromium 149.0.7827.55
and WebKit 26.5. The independent suite passed 12/12 cases covering schema/version rejection, same-origin CSP,
loading and negative states, network/live failure, keyboard/focus differences, automated accessibility,
narrow layout, 200% control preservation, bounded dense-table scrolling, and deterministic screenshots.

The asset report reproduced 64,906 gzip bytes for current-route JavaScript/CSS against the 512,000-byte
threshold. Source inspection found no browser import of backend, protocol, discovery, or evidence modules.
Synthetic canary and contract harness negative cases passed separately under M13-T04.

Commands:

```text
npm run web:typecheck
npm run web:build
npm run web:test
rg -n "from ['\"](?:\.\./)*src/|from ['\"].*(?:protocol|evidence|discovery)" web/src
lsof -nP -iTCP:4173 -sTCP:LISTEN
```

Result: no direct backend boundary violation, unresolved automated accessibility defect, unbounded browser
state model, CSP violation, asset threshold failure, or cleanup leak was observed. Full page/workflow and
assembled-backend acceptance remains owned by M11-V01/M13-V05.
