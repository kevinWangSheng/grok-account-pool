# grok-account-pool

本地 OAuth 账号池 + `cli-chat-proxy` 反向代理，让 grok CLI 在多个自有账号间做负载均衡。**仅供个人自用。**

> 当前状态：Phase 2 已于 2026-07-18 通过 M13-V04 验收。M01–M09 生产后端、本地完整回归、
> 真实双账号累计文本 ownership/migration（D04/D06），以及 disposable 账号 revoke、
> `invalid_grant`、重新授权与 rotation 恢复（D08）均已验证。
> `pool.mjs` 是保留用于真实 OAuth/协议发现的旧原型，不是 Phase 2 生产后端。
> 完整产品范围见 [`docs/wiki/SYSTEM_PLAN.md`](docs/wiki/SYSTEM_PLAN.md)。

## 原理

grok CLI 调模型走 `cli-chat-proxy`，默认上游 `https://cli-chat-proxy.grok.com/v1`，可用环境变量 `GROK_CLI_CHAT_PROXY_BASE_URL` 整体劫持。凭证是两个 header：`Authorization: Bearer <access_token>` + `X-XAI-Token-Auth: xai-grok-cli`。

本池子：
- 网页 OAuth 授权（auth.x.ai，PKCE，client `b1a00492-…`）逐个添加账号，只存每账号的 `refresh_token`。
- access_token 由池子自己刷（`grant_type=refresh_token`），刷新返回的**新 refresh_token 会立刻写回磁盘**（token 会轮换，不写回账号就废）。
- 每个请求挑一个健康账号，换掉上述两个 header，转发到上游，原样透传 SSE。
- 对话按 `sessionKey` 粘住一个账号（对话按账号隔离，不能逐请求乱切）。
- 收到 HTTP 429 且 body 含 `subscription:free-usage-exhausted` → 该账号进冷却，session 解绑，下次分配换号。

## 真实运行（生产入口）

日常自用直接跑真实托管后端（真实 OAuth + 持久化状态 + 网页管理 UI + 代理网关）：

```sh
npm run web:build   # 首次或 UI 变更后：构建 dist/web
npm start           # = node scripts/production-server.mjs
```

启动后：

- **管理 + 网页 UI**：`http://127.0.0.1:4790/`（同源、严格 CSP）。在页面里点添加账号 →
  浏览器跳 `auth.x.ai` 真实 PKCE 授权（授权 URL 带 `referrer=grok-build`，与真实 CLI 一致）。
  两条完成通道镜像真实 CLI 的「loopback + stdin」双通道，UI 都支持：
  - **自动回调（正常路径）**：批准后 `auth.x.ai` 重定向到回环 `…/callback`，生产入口默认在
    `http://127.0.0.1:8788/callback`（`GROK_POOL_OAUTH_REDIRECT_URI` 可改）起一个回环端点，
    直接在服务端消费 code 完成入池（等价于 CLI 的 loopback 监听），卡片随即变完成态。
  - **手动复制代码（回退，等价于 CLI 的 stdin 通道）**：若 `auth.x.ai` 不重定向而是显示一段代码
    （形如 `PyB_…`）并提示「复制到 Grok Build 完成登录」，把它粘进「进行中的授权」卡片里的
    **Paste the code shown by x.ai** 输入框，点 **Complete sign-in** 即入池。代码只用于当次请求，
    不落 UI 状态 / URL / 日志。
  - 两条路径共用同一套 single-use / 过期 / PKCE 校验（手动路径从加密事务信封里恢复 `state`，不放宽任何校验）。
  - OAuth 诊断日志打到控制台（带时间戳，只记结构不记值）：回环命中（路径 + code/state 是否存在，绝不记值）、
    授权生命周期 `started/completed/failed/expired/denied`（workflowId 假名 + 错误码）、token 交换失败（仅 OAuth 错误码）。
- **池化多个账号（不同浏览器/配置各登一个）**：进行中的授权卡片上点 **Copy sign-in link**，把链接
  粘到另一个浏览器/配置里打开即可授权另一个账号。该链接是同源的 launch 端点，只带假名 workflowId
  （**不含 OAuth state**），在授权未过期前可重复消费，打开后 303 跳到 `auth.x.ai`。
- **账号识别（邮箱）**：授权完成后，账号 label 自动填为该账号邮箱（取自 id_token/userinfo 的 `email`，
  没有则用 `name`）。label 是用户可编辑的展示字段，仅在**首次授权**时自动填，重新授权不会覆盖你改过的名字。
  （运营者已批准：邮箱入 label 由运营者可控；已确认现有 DOM 隐私断言只查 `Bearer`/`refresh_token`/
  `oauth_state`/`/Users/`，邮箱入 label 不触发违规，故未改断言。）
- **档位与额度**：授权时经 OIDC `userinfo_endpoint`（发现得出）尽力拉取档位/额度，**只展示真实拿到的**，
  按来源质量标注（`oidc-userinfo` → `authoritative`；仅能解 id_token 时 → `derived`）。x.ai 的标准 OIDC
  claim 集不含订阅档位，故 `subscription_tier` 等只有 provider 真的返回时才显示，否则诚实地留 `unknown`，不编造。
  账号详情的 Quota 行在有观测数据时附带 capacityClass 与 resetAt。
- **让 Grok CLI 用这个池子**（模型代理网关，转发到真实 `cli-chat-proxy.grok.com`）：
  ```sh
  GROK_POOL_BASE_URL="http://127.0.0.1:4789/v1" node scripts/grok-pool-wrapper.mjs
  # 或直接劫持上游：
  GROK_CLI_CHAT_PROXY_BASE_URL="http://127.0.0.1:4789/v1"
  ```

**状态落盘**在 `GROK_POOL_DATA_DIR`（默认 `.local/grok-pool`），全部 `0600`：加密凭证库
`phase2.sqlite`、主密钥 `keys/`、伪名/管理保护密钥 `runtime-secrets.json`、schema marker。
重启复用，无内存态密钥。旧原型 `npm run start:legacy`（`node pool.mjs`）仅作参考，不要扩展。

运行配置沿用 `src/runtime/config.mjs`（`GROK_POOL_*` 环境变量或 `--config <file>`）。OAuth/上游相关
额外覆盖：

| 变量 | 默认 | 说明 |
|------|------|------|
| `GROK_POOL_DATA_DIR` | `.local/grok-pool` | 持久化数据目录 |
| `GROK_POOL_MODEL_PORT` / `GROK_POOL_MANAGEMENT_PORT` | 4789 / 4790 | 代理网关 / 管理+UI 端口（回调用管理端口，须固定） |
| `GROK_POOL_OIDC_ISSUER` | `https://auth.x.ai` | OIDC 发现 issuer |
| `GROK_POOL_OAUTH_CLIENT_ID` | `b1a00492-…828` | 公开 PKCE client（无需 secret） |
| `GROK_POOL_UPSTREAM` | `https://cli-chat-proxy.grok.com/v1` | 真实上游 |
| `GROK_POOL_AUTHORIZATION_ENDPOINT` / `GROK_POOL_TOKEN_ENDPOINT` / `GROK_POOL_USERINFO_ENDPOINT` / `GROK_POOL_JWKS_URI` | 由发现得出 | 显式覆盖端点（离线/自测） |
| `GROK_POOL_WEB_ROOT` | `dist/web` | 网页 UI 构建产物目录 |

授权端点在启动时通过 OIDC 发现自动获取（发现失败回退到已核实的 `auth.x.ai` 端点）。管理设置里的
写入型 `oauth.clientSecret` 会持久化为 `oauth-client-secret`（0600），仅当配置后才附加到 token 请求；
公开 PKCE client 不需要它。账号身份从真实 token 的 `id_token` 声明派生（`sub`/`iss`），标注质量为
`derived`（未做 JWKS 签名校验，见下方未确认）。

## Phase 2 生产后端

```sh
npm run start:phase2
```

默认模型代理监听 `127.0.0.1:4789`，管理端口预留为 `127.0.0.1:4790`。Phase 2 使用
`.local/grok-pool` 下的 v4 持久化存储、独占 writer lease 和独立加密凭证库。可以通过
`GROK_POOL_DATA_DIR`、`GROK_POOL_MODEL_PORT`、`GROK_POOL_MANAGEMENT_PORT`、
`GROK_POOL_UPSTREAM` 等环境变量覆盖运行配置。

当前接受的 Grok CLI 0.2.93 流程必须通过版本化会话 wrapper 启动：

```sh
GROK_POOL_BASE_URL="http://127.0.0.1:4789/v1" node scripts/grok-pool-wrapper.mjs
```

Phase 2 当前没有管理 UI；M10/M11 属于 Phase 3。

## Legacy OAuth/发现原型

```sh
node pool.mjs                       # 默认 127.0.0.1:8787
GROK_POOL_PORT=8799 node pool.mjs   # 换端口（8787 若被占）
```

1. 打开 `http://127.0.0.1:<port>/`，点「添加账号」→ 浏览器登录一个账号 → 回调自动入池。换账号再点一次。
2. 通过带版本化会话身份的 wrapper 运行 grok（直接指向代理的旧方式会缺少选择账号前所需的会话身份）：
   ```sh
   GROK_POOL_BASE_URL="http://127.0.0.1:<port>/v1" node scripts/grok-pool-wrapper.mjs
   ```

`accounts.json`（含 refresh_token）是旧原型的**敏感明文文件**，别提交、别外传。它不等同于
Phase 2 的加密凭证库。

## Legacy 原型环境变量

| 变量 | 默认 | 说明 |
|------|------|------|
| `GROK_POOL_PORT` | 8787 | 监听端口（也是 OAuth 回调端口） |
| `GROK_POOL_UPSTREAM` | `https://cli-chat-proxy.grok.com/v1` | 真实上游 |
| `GROK_POOL_COOLDOWN_MS` | 600000 | 账号 429 后冷却时长 |
| `GROK_POOL_PROTOCOL_LOG` | 空（关闭） | 脱敏协议事件 JSONL 路径 |
| `GROK_POOL_PROTOCOL_LABEL` | 空 | 本次观测运行的可选标签 |

## 待实测 / 未确认

1. **动态 TUI 切换会话**：当前已验证的 Grok 0.2.93 wrapper 合同覆盖每进程一个 new/resume/continue/fork 会话；在同一 TUI 进程内用命令切换到另一个会话仍需新的动态 hook 合同或重启 wrapper。
2. **中途耗尽**：一场对话把它的账号跑到 429 时，不能中途换号（新账号没这场 conversation → 会 403）。当前行为是解绑 session、这场对话可能失败，需另起新对话。是否能热切换取决于 grok CLI 每轮是否重发完整上下文——待实测。
3. **付费档 429 码**：`subscription:free-usage-exhausted` 是免费档的码，SuperGrok 等付费档到量返回的 code 可能不同，实测后补进 `EXHAUSTED_CODE` 判断。
4. **真实 token 交换/刷新未连真账号实测**：生产入口的授权启动、发现、launch URL、持久化与 UI 已冒烟通过，但 `authorization_code` 换 token、`refresh_token` 轮换、`invalid_grant` 重授路径需一个真实 x.ai 账号端到端验证（代码按 `auth.x.ai` OIDC 与旧原型 `pool.mjs` 已核实的参数实现）。
5. **身份校验深度为 `derived`**：账号身份仅从 token 端返回的 `id_token` 声明（`sub`/`iss`）派生，未对 JWT 做 JWKS 签名校验，故质量标注为 `derived` 而非 `authoritative`。升级为签名校验可用 `createOidcIdentityVerifier()` + 发现出的 `jwks_uri`，需针对真实 id_token 的 `aud`/`alg`/`nonce` 形态验证后启用。
