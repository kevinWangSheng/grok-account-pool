# Browser compatibility matrix

Status: M11 architecture fixture executed; complete M11 workflows remain pending M11-V01/M13-V05.

| Browser engine/fixture | Version | OS | Desktop | Narrow/zoom | Keyboard | Reduced motion | Result | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| Chromium | 149.0.7827.55 | macOS 26.1 | architecture fixture pass | pass | pass | pass | conditional; complete workflows pending | M11-E01/M11-V02 |
| WebKit | 26.5 | macOS 26.1 | architecture fixture pass | pass | pass with engine-specific focus key | pass | conditional; complete workflows pending | M11-E01/M11-V02 |

Allowed results: `pass`, `conditional`, `unsupported`, `untested`. A browser row cannot pass while a required
workflow, accessibility/input mode, or responsive case is untested. Versions and observation dates are
evidence, not permanent implied support.
