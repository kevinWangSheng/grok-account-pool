# content-and-states — 字段、文案与状态

状态：待业务责任人（用户）批准。字段真值以 available-data.md（45 操作普查）为准，本文档定义"页面上展示哪些、怎么说"。

## 术语表（operator 用语 ↔ 系统枚举）

| UI 用语 | 系统枚举/字段 | 说明 |
|---|---|---|
| Serving | state=enabled ∧ scheduling.eligible=true | 正在参与调度 |
| Action needed | authorization ∈ {reauthorization-required, invalid, revoked} | 需要 operator 动作 |
| Cooling down | health=cooldown | 自动恢复，显示恢复时间，无需动作 |
| Draining | state=draining | 完成存量会话后退出轮换 |
| Off | state=disabled | operator 主动关闭 |
| Why it isn't serving | scheduling.reasons[] | 枚举→人话映射见下 |

规则：**主文案永远用左列；右列枚举以等宽小字 provenance 呈现**。API operationId（listAccounts 等）只出现在页面右上角 provenance 区。

### scheduling.reasons 枚举 → 人话

| 枚举 | 文案 |
|---|---|
| eligible / eligible-queue | —（正常，不显示） |
| authorization-\<state\> | "Sign-in expired — reauthorize to restore"（按 state 细分） |
| health-cooldown | "Cooling down until {t} — back automatically" |
| capacity-quota-exhausted | "Free usage exhausted — resets {resetAt}" |
| capacity-\<class\> 其它 | 按 capacityClass 逐个给文案（8 个枚举全覆盖，unknown → "Capacity unknown — treated conservatively"） |
| administrative-\<state\> | "Disabled/draining by operator" |
| capability-missing | "Account lacks a required capability" |
| account-concurrency-full | "At its concurrent-session limit" |
| recovery-ineligible / manual-account-mismatch | "Excluded by recovery policy" / "Pinned to a different account" |

## 各页字段选取（展示集 ⊆ 普查集）

- **Overview**：dashboard.{pool, accounts, requests, sessions, usage} + capacity SourceQuality + 事件流（subscribeEvents）+ health.dependencies + usage/analytics groupBy=model（observations、tokens in/out）。
- **Accounts 列表**：label、假名 id、state、authorization、health、capacityClass、weight；筛选 All/Serving/Attention/Off（客户端分组映射 state 过滤）。
- **Account 详情**：profile（planClass、capabilities、authorizedAt、refreshedAt、lastErrorClass、quality/freshness）、scheduling（eligible、reasons、priority、configuredWeight/effectiveWeight、schedulerHealth.cooldownUntil）、credentialPresent、revision、updatedAt。quota 明细跳转 /quota/history（账户详情的 quota 字段只有 SourceQuality，见普查"关键陷阱"）。
- **Requests**：列表 {id, turnId, routeClass, state, receivedAt}；详情 + attempts[]（ordinal、state、account、failureClass、**outputBoundary、sideEffectState**）+ timeline（causalEventId 因果链）+ **timelineCompleteness**（retention-gap 必须显式呈现为警示条）。
- **Sessions**：列表 {id, state, contextQuality, ownershipQuality, updatedAt}；详情 + binding、turns[]、recoveries[]、关联 usage/migrations 链接。
- **Migrations**（挂在 Sessions 标签下）：state 机 + history[] 轨迹；manual-action 状态给 Recover 动作。
- **Usage**：analytics series（groupBy model/account/session）+ knownCount/unknownCount 诚实呈现"部分未知"；**observationCount 只在顶层，per-series 无请求数——按模型列标签用 "Observations"，不得称 "Requests"**；quota/history 表（scope、metric、value、capacityClass、resetAt、freshUntil）。
- **Audit**：auditId、actorType、action、targetType、targetPseudonym、observedAt；过滤 action/targetType；导出。
- **System**：settings 4 键（pageSize、rateLimit、requestTimeoutMs、clientSecret→只显 configured）、backups 列表/创建、restore 三步（preflight→confirm→poll）、diagnostics、health/readiness。

## 「Attention / Serving」计数的取数规则（重要）

dashboard.accounts.attention = total − enabled（即 disabled/draining/removed 数），**语义与"需要 operator 动作"相反，禁止用作 Attention 指标**。Attention/Serving/Off 计数与导航徽章一律由**已加载的账户列表在客户端推导**（authorization ∈ {reauthorization-required, invalid, revoked} 或 health=cooldown 等规则见术语表）；listAccounts 服务端只按原始 state 过滤，分段筛选的 Attention 组是客户端过滤。账户数超过单页 limit 时计数标注 "on loaded accounts"。

## 13 种共享状态 × 文案模式

对齐 evidence/M11-T01/route-state-event-matrix.md 与 M11-R03：在原 11 态基础上补 retrying 与 terminal 两态。每个数据面必须实现全部适用状态；文案骨架统一为「结论 → 对你意味着什么 → 下一步」+ provenance 小字：

| 状态 | 触发 | 标题模式 | 正文要点 | 动作 |
|---|---|---|---|---|
| loading | 请求中 | （骨架屏，无文字） | 布局占位不闪跳 | — |
| empty | 200 且 items=[] | "No {x} yet" | 引导第一步 | 主动作（如 + Add account） |
| partial | allSettled 部分失败 | "Some data couldn't load" | 指明哪块缺、其余可信 | Retry 缺失块 |
| stale | freshness=stale / 快照超龄 | "Snapshot is {n} old" | 数据仍可读，顶置警示条不遮内容 | Refresh now |
| unknown | quality=unknown | 值位显示 "unknown" | **绝不显示为 0**，标注 source | — |
| retrying | 自动重试进行中（retryable error / SSE 退避重连） | "Retrying…" | 显示第 n 次与下次时间，可手动立即重试 | Retry now |
| error | problem+json | "Couldn't load {x}" | 人话原因 + 是否可重试 | Try again / Diagnostics |
| disconnected | SSE 断 / fetch 网络失败 | "Can't reach the pool service" | **强调代理仍在服务，账户无恙** | Retry / Diagnostics |
| permission-denied | 403/token 失效 | "This action isn't allowed right now" | 引导刷新页面重取 protection token | Refresh |
| conflict | 412 | "{x} changed while you were editing" | **保留用户输入**，展示新旧 revision | Review latest / Discard |
| recovery | migration manual-action / restore blocked | "Needs a manual step" | 说明系统已做的和差的一步 | Recover / 指引 |
| destructive-confirmation | 删账户/恢复 | "Remove … ?" | 影响面清单 + 恢复路径 + 输入短语 | 短语解锁按钮 |
| terminal | compatibility.status=incompatible / 版本校验失败 | "This UI can't talk to this service version" | 不可恢复的终态页，给出版本信息与升级指引 | —（无重试） |

关键区分：**empty（没有数据）≠ disconnected/error（拿不到数据）**，两者永不共用组件与文案。

## 变更反馈文案

- pending：按钮态 + 行内 "Saving…"；committed："Saved"（绿色，仅此场景用绿）；rejected：conflict/error 模式；**restartRequired**：保存成功后黄色条 "Takes effect after restart: {keys}"。
- 破坏性动作完成后用 removeAccount 响应的结构化结果播报（"Credential deleted · history kept"）。

## 空态/断态插图约束

只用 emoji 字形（👋📡⛔⚡）+ 色底圆角块，不引入图片资产（CSP + 资产预算）。
