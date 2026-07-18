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
