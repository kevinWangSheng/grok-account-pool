# grok-account-pool

![One gateway, a pool of rotating accounts](docs/banner.png)

[![CI](https://github.com/kevinWangSheng/grok-account-pool/actions/workflows/ci.yml/badge.svg)](https://github.com/kevinWangSheng/grok-account-pool/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Node >= 22.16](https://img.shields.io/badge/node-%3E%3D22.16-brightgreen)

A local account pool and reverse proxy that load-balances the [Grok CLI](https://github.com/xai-org/grok-cli) across several of your own Grok accounts. Runs entirely on `127.0.0.1`, stores only encrypted refresh tokens, and rotates accounts automatically when one hits its usage limit.

**For personal use with your own accounts.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dashboard-dark.png">
  <img alt="Dashboard: pool health, capacity, live request feed" src="docs/screenshots/dashboard-light.png" width="100%">
</picture>

## How it works

The Grok CLI talks to a chat proxy via two headers (`Authorization: Bearer <token>` and `X-XAI-Token-Auth`). This tool stands in front of that proxy:

```mermaid
flowchart LR
    CLI["Grok CLI"] -->|"GROK_CLI_CHAT_PROXY_BASE_URL"| GW
    subgraph pool["grok-account-pool · 127.0.0.1 only"]
        GW["Proxy gateway<br/>:4789"] --- STORE[("SQLite state +<br/>encrypted refresh tokens")]
        MGMT["Management UI + API<br/>:4790"] --- STORE
    end
    GW -->|"healthy account's<br/>credentials swapped in"| UP["cli-chat-proxy.grok.com"]
    BROWSER["Your browser"] <-->|"snapshots + SSE live events"| MGMT
```

- You authorize each account once through the real x.ai OAuth flow (PKCE); only the refresh token is stored, encrypted at rest.
- Every request is assigned a healthy account, its headers are swapped in, and the request is forwarded upstream with the SSE stream passed through untouched.
- A conversation sticks to one account. When an account returns `429 free-usage-exhausted` it enters cooldown, its sessions migrate to another account, and it returns to service automatically once the window elapses.

## Requirements

- Node.js 22.16+ (the storage layer uses the built-in `node:sqlite`)
- One or more Grok accounts

## Quick start

```sh
npm install
npm run web:build     # build the web UI (first run, or after UI changes)
npm start             # management UI + proxy gateway
```

Then:

1. Open **http://127.0.0.1:4790/** and click **Add account**. Approve the sign-in on x.ai; the account joins the pool with its email as the label. Add more accounts the same way.
2. Sign the Grok CLI in once so it passes its own local auth gate (`grok login`). The pool overrides the credential per request, so this account only unlocks the CLI — it does not decide which pooled account serves.
3. Point the CLI at the pool once, in your shell profile:

   ```sh
   # ~/.zshrc
   export GROK_CLI_CHAT_PROXY_BASE_URL="http://127.0.0.1:4789/v1"
   ```

   That's it — every `grok` run now goes through the pool. The gateway derives conversation identity from the CLI's own headers (`x-grok-conv-id` / `x-grok-session-id`), so a conversation stays pinned to one account with no wrapper involved. Bypass for a single run with `env -u GROK_CLI_CHAT_PROXY_BASE_URL grok ...`.

   To keep the pool running across reboots, install the launchd agent:

   ```sh
   # The tracked plist is a template; fill in your node binary and repo path:
   sed -e "s|__NODE_BIN__|$(command -v node)|" -e "s|__POOL_HOME__|$PWD|" \
     scripts/com.grok-account-pool.server.plist > ~/Library/LaunchAgents/com.grok-account-pool.server.plist
   launchctl bootstrap gui/$UID ~/Library/LaunchAgents/com.grok-account-pool.server.plist
   ```

   (`scripts/grok-pool-wrapper.mjs` still works and takes precedence when its `x-grok-pool-*` headers are present; it remains useful for scripted flows that need explicit resume/fork lineage.)

## The management UI

Five pages: **Dashboard** (pool health at a glance), **Accounts** (per-account status, capacity,
and what to do when one needs attention), **Activity** (requests, sessions, migrations),
**Usage**, and **System** (settings, backups, diagnostics).

| Accounts | Activity |
|---|---|
| ![Accounts: per-account status and capacity](docs/screenshots/accounts-dark.png) | ![Activity: requests, sessions, migrations](docs/screenshots/activity-dark.png) |
| **Usage report** | **System** |
| ![Usage report: historical ranges with comparisons and CSV export](docs/screenshots/usage-report-dark.png) | ![System: settings, backups, diagnostics](docs/screenshots/system-dark.png) |

*All screenshots show the deterministic demo fixture (`npm run web:fixture`), not real accounts.*

Usage has two views. **Analytics** is the live token breakdown by model, account, and session.
**Report** (`/usage/report`) is the historical view: a preset (1 d / 7 d / 30 d) or a custom UTC
range, requests/tokens/error-rate/latency against the preceding equal-length range, per-bucket
charts, model and account distributions, and a sortable breakdown with CSV export. Ranges are UTC
and buckets are half-open; a boundary bucket that a custom range cuts into is labelled `partial`,
and a range reaching before retained history says so rather than reading the gap as zero.

There is no cost column anywhere. Grok exposes no accepted per-request cost source, so the report
reports tokens and states that cost is unavailable rather than inferring a price from token counts.

## Configuration

State is written to `GROK_POOL_DATA_DIR` (default `.local/grok-pool`), all files mode `0600`: encrypted credential store, master key, and runtime secrets. Restarting reuses it.

| Variable | Default | Description |
|----------|---------|-------------|
| `GROK_POOL_DATA_DIR` | `.local/grok-pool` | Persistent data directory |
| `GROK_POOL_MODEL_PORT` | `4789` | Proxy gateway port (point the CLI here) |
| `GROK_POOL_MANAGEMENT_PORT` | `4790` | Management UI port |
| `GROK_POOL_UPSTREAM` | `https://cli-chat-proxy.grok.com/v1` | Upstream chat proxy |
| `GROK_POOL_OAUTH_REDIRECT_URI` | `http://127.0.0.1:8788/callback` | OAuth loopback callback |
| `GROK_POOL_OIDC_ISSUER` | `https://auth.x.ai` | OIDC issuer (endpoints via discovery) |

## Development

```sh
npm test                 # unit + integration + soak (Node test runner)
npm run web:typecheck     # TypeScript check for the web UI
npm run web:test          # Playwright UI suite (fixture backend)
npm run web:test:e2e      # end-to-end journeys against the real server
```

`test/soak.test.mjs` is the gate that matters most. It drives the assembled gateway with the
traffic mix a real CLI produces — multi-part streams, interleaved session polls, config reads,
an abandoned turn — and asserts on aggregates: no request is recorded as failed unless it
actually failed, auxiliary traffic persists nothing, write amplification per turn stays bounded,
and no request leaks an in-flight slot. Every assertion in it corresponds to a defect that
reached a running pool while every other suite was green.

## Security

- Credentials never leave the machine. Refresh tokens are encrypted at rest; access tokens live only in memory.
- The management UI and proxy bind to `127.0.0.1` only.
- `accounts.json` and `.local/` are gitignored — never commit them.

## Compatibility

Verified end-to-end against Grok CLI **0.2.93**, **0.2.103**, **0.2.106**, **0.2.112** and **0.2.118**.

A CLI build outside that set is still served, and reported as `unverified` on the compatibility
endpoint and in request events — the pool speaks the stable part of the protocol, so a self-updating
CLI should never take the pool down. Add a build to the verified set with `GROK_POOL_SUPPORTED_CLIENTS`,
or set `GROK_POOL_REJECT_UNVERIFIED_CLIENTS=1` to refuse unverified builds instead.

## Limitations

- Request headers the pool has not catalogued are forwarded to upstream and reported as
  `unlistedHeaders` on the request event. Credential-like header names are still refused.
- Identity is derived from the OAuth `id_token` claims without JWKS signature verification (labeled `derived`, not `authoritative`).
- The `free-usage-exhausted` cooldown code is the free-tier signal; paid tiers may report exhaustion differently.
- In wrapper-less (native) mode, resume/fork lineage is not tracked — every continued turn is recorded as `continue`. The CLI's identity-less warmup request (one per launch) is forwarded but not persisted.
- A conversation that exhausts its account mid-stream cannot hot-swap accounts; the session is unbound and continues on the next request.
- Upstream owns each `/sessions/{id}` resource per account, so the CLI's session polls stay pinned to the account that served the conversation's first turn — they never migrate. They do still reach that account while it is cooling down, since a cooldown decides where the next *turn* goes and the credential remains valid; the conversation's `/responses` turns migrate normally in the meantime.
- Only `/responses` is recorded as a conversation. Everything else the CLI issues — config and user reads, telemetry, session polls — is forwarded on a selected credential and not persisted, so it does not appear in Activity, Usage or the error rate.

## License

MIT
