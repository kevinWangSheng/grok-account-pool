# codex-lb 对标与 Grok Dashboard 能力缺口调研报告

Status: source research complete; clean real-account E03 source contract accepted by M07-V03 (2026-07-21),
with collector/history/projection implementation still pending M07-T03.

配套计划：[`CODEXLB_GROK_DASHBOARD_RESEARCH_PLAN.md`](./CODEXLB_GROK_DASHBOARD_RESEARCH_PLAN.md)

## 1. 结论先行

当前 Dashboard 与 codex-lb 截图差距大，并不等于“后端完全没有这些数据”。缺口分成三层：

1. **已经有数据但 Dashboard 没接上**：request/error/session 的 query 已实例化，却没有注入
   `getDashboard`；因此 `Req/hr`、`error rate`、`Sessions` 固定降级为 `unknown`。
2. **已有原始事实但缺少时间聚合契约**：请求、错误、延迟，以及 input/output/reasoning/cached/total
   token 都有存储路径；当前缺少统一的 timeframe、bucket、comparison 和 trend API。
3. **生产 collector 尚未采集上游账户额度事实**：M07-E03/V03 已接受受限 source contract，但现有
   生产代码还没有持久化 billing period/history/on-demand 或 response-scoped rate-limit observation。
   未观察 weekly usage percent，numeric unit 仍未知，因此 quota 圆环、pace、burn projection 仍不能
   可靠实现。

公开源码给出了一个值得真实验证的路径：两个独立项目都在同一个 Grok CLI OAuth 通道上使用
`GET /v1/billing?format=credits` 和 `GET /v1/billing`。它们解析 `creditUsagePercent`、
`currentPeriod.start/end`、plan，以及部分账户上的 monthly limit/used。这使相关字段从“没有线索”提升为
`discovery-required`。2026-07-21 的 E03 clean run 已完成脱敏真实账户只读探测；可升级的只有下面能力
矩阵明确列出的 provider/account-class scoped metadata 与 conditional shapes，不能把源码假设整体升级
为 `available-now`。

因此建议不是继续用 fixture 补齐 codex-lb 外观，而是先修复现有 wiring，再新增 billing discovery/ledger，
最后建立一次返回完整 Dashboard snapshot 的强类型聚合契约。codex-lb 的信息架构和算法可以对标，
ChatGPT/Codex credits 的数值语义不能直接复制到 Grok。

## 2. 证据口径

### 2.1 分类

- `available-now`：当前真实运行路径已产生并保存。
- `wiring-gap`：数据或查询已存在，但未接到当前页面/API。
- `derivable`：可由已保存事实稳定计算，必须标记 `derived`。
- `collection-gap`：上游可能提供，但当前运行路径没有采集。
- `discovery-required`：有可信线索，但尚无本项目真实账户证据。
- `unsupported`：当前 provider/channel 不能支持，界面必须隐藏或显示 unavailable。

### 2.2 证据等级

- `official`：xAI 官方文档或官方 SDK。
- `source-code`：锁定 commit 的可审计源码。
- `real-observation`：本项目脱敏保存的真实响应结构。
- `test-fixture`：只证明代码行为，不证明上游真实提供字段。
- `community-hypothesis`：只用于设计验证实验。

## 3. codex-lb 实际实现了什么

审计对象为本机 `/Users/shenghuikevin/dev/AI/codex-lb`，上游是
[`Soju06/codex-lb`](https://github.com/Soju06/codex-lb)，检查 commit
`feeebb67e1291044885424f9c330e7b101bd35c9`。

### 3.1 API 与字段目录

| 页面区域 | API/字段 | 后端来源与计算 | 无数据行为 |
|---|---|---|---|
| Requests | `overview.summary.metrics.requests` | activity log 在选定窗口内聚合 | `null` |
| Tokens | `tokens`, `cachedInputTokens` | activity log token 聚合 | 缺失保留 `null` |
| Est. API cost | `summary.cost.totalUsd` | 请求日志成本累计 | 没有活动时为 0；语义属于其 Codex 通道 |
| Error rate/top error | `errorRate`, `errorCount`, `topError` | 窗口内请求聚合与 top-error query | 无错误时空值/0 |
| KPI 趋势 | `trends.requests/tokens/cost/errorRate` | 1d/7d/30d 对应固定 bucket 聚合 | 空 bucket 补齐 |
| 上期比较 | `comparison.canCompare/previous` | 同长度 previous window 聚合 | 历史不足时不可比较 |
| Credits 圆环 | `windows.primary/secondary` + accounts | 最新 account usage/quota snapshot | 无合格窗口则不伪造 |
| Depletion | `depletionPrimary/Secondary` | usage history + EWMA burn + reset 距离 | 历史/窗口不足返回 `null` |
| Weekly pace | `weeklyCreditPace.*` | full/remaining credits、reset、window、近期 burn、工作日计划 | 任一核心前提缺失则不返回卡片 |

`GET /api/dashboard/overview?timeframe=1d|7d|30d` 返回 accounts、summary、windows、trends；
`GET /api/dashboard/projections` 返回 depletion 与 weekly pace。后端不是把一张静态设计图硬编码出来，
而是先建立 activity/quota history，再做 bucket/comparison/projection。

### 3.2 Weekly pace 的成立条件

codex-lb 只让 active、fresh 且能取得以下四项的账户进入计算：

- full credits；
- actual remaining credits；
- reset time；
- window duration。

然后计算：

- `actualUsed% = (full - actualRemaining) / full`；
- `scheduledUsed% = (full - expectedRemainingAtNow) / full`；
- `delta% = actualUsed% - scheduledUsed%`；
- 近期 history 推出 forecast burn rate，再跨各账户 reset event 投影 shortfall/depletion；
- throttle、pause、add-capacity recommendation 都是预测的下游结果，不是上游字段。

这说明当前 Grok Dashboard 在只有 token count、没有 full/remaining/reset/window 时，不能先做 pace 卡片再等待后端补数。

## 4. grok-account-pool 当前数据链路审计

### 4.1 已经存在的事实

- 非流式和 SSE response usage 均解析 input、output、reasoning、cached、total token。
- M07 ledger 为五类 token 建立 authoritative/derived/estimated/unknown 与 freshness 语义。
- request/attempt/event、错误分类、时间和 session/conversation 数据已经存储并具有 management query。
- quota ledger 能表达 metric、value、unit、scope、source、quality、freshness、resetAt、capacityClass。
- `/user?include=subscription` 已有适配路径，生产服务也能从 credential/subscription 解析 plan class。

### 4.2 为什么当前截图仍然是 unknown

`src/management/runtime-services.mjs` 创建了 `RequestManagementQuery` 和
`SessionManagementQuery`，但调用 `createT02Handlers` 时只传入 account/runtime/model origin。
`src/management/domains/t02.mjs` 的 Dashboard handler 只有在 `operationalQuery.summary()` 存在时才返回
request/session 指标，否则显式写入 `null + quality: unknown`。

这直接解释了当前页面：

- `Req / hr = unknown`：`wiring-gap`，不是上游字段缺失；
- `Sessions = unknown`：`wiring-gap`；
- error rate 同属 `wiring-gap/derivable`；
- `Serving` 正常，因为它来自 account management dashboard；
- `Tokens / 24h` 走另一条 M07 analytics query，且前端用 truthy 判断 `totals.total`，0 会被误显示为
  `unknown`，这是 display bug，不是数据能力结论。

另一个结构问题是 OpenAPI 中 `Dashboard.accounts/requests/sessions` 仍只是无字段约束的 object，
无法让 generated client、后端和 M11 共享字段级契约。

### 4.3 当前没有的采集

现有 CLI upstream allowlist 和 gateway 路径没有 billing probe；gateway 主要消费 response usage，
没有把 weekly/monthly billing payload 归一化为 quota observations。M07 的真实证据只确认响应中见过
request/token limit 与 remaining 的 header 名称；值未保留，也没有安全观察到 reset 或真实 exhaustion。
因此以下字段目前仍不能宣称已知：

- weekly/monthly total、remaining 或 used percent；
- billing period/reset；
- plan 对应的额度容量；
- 429 是瞬时 rate-limit 还是 quota exhausted；
- per-request USD cost（当前 CLI subscription channel）。

## 5. 外部来源调查

### 5.1 xAI 官方能力与 channel 边界

- [Rate Limits](https://docs.x.ai/developers/rate-limits)：官方 API-key/team 通道按模型公开 RPS/TPM，
  超限为 429，prompt/completion/reasoning/cached prompt token 都计入 TPM。
- [Cost Tracking](https://docs.x.ai/developers/cost-tracking)：官方 API inference response 可返回
  `cost_in_usd_ticks`，streaming 时在带 usage 的最终 chunk 返回。
- [API overview](https://docs.x.ai/docs/overview)：官方公开 API 使用 `api.x.ai/v1` 与 API key。

本项目当前主通道是 Grok CLI OAuth 的 `https://cli-chat-proxy.grok.com/v1`。官方 API-key 文档能证明
xAI 平台存在 rate/cost 信号，但不能证明 CLI subscription response 也返回同一字段。将
`cost_in_usd_ticks` 直接加到当前 Dashboard 会混淆 provider/channel。

### 5.2 独立开源实现

| 项目与检查 commit | 相关发现 | 证据结论 |
|---|---|---|
| [`chenyme/grok2api`](https://github.com/chenyme/grok2api) `3f6ea870...` | Build provider 使用相同 CLI base URL；GET `/v1/billing?format=credits` 与 `/v1/user?include=subscription`；解析 credit usage、current period、plan、monthly/on-demand/prepaid 字段 | 强 `source-code`，需本项目真实验证 |
| [`Wei-Shaw/sub2api`](https://github.com/Wei-Shaw/sub2api) `db4295d6...` | 独立实现 weekly `/billing?format=credits` 与 monthly `/billing`；携带 CLI identity headers；合并 usage percent、period、plan、limit/used；对 Free fallback 到 header probe | 强 `source-code`，与上项交叉印证 |
| [`router-for-me/CLIProxyAPI`](https://github.com/router-for-me/CLIProxyAPI) `fde40c5a...` | 同一 CLI base URL 与 response usage/cached token 解析 | usage 路径的 `source-code` 旁证；未作为 billing 证据 |

此外，`grok2api` 的 Grok Web provider 还使用 `grok.com/rest/rate-limits` 和 Grok Build Billing gRPC-web
接口取得 window/remaining/total 与 weekly credits。这属于 Web SSO provider，不应混入当前 CLI Build/OAuth
账户契约；只有未来明确增加 Web provider 时才适用。

### 5.3 自动深度研究运行记录

按研究技能启动的归档运行位于：
`/Users/shenghuikevin/dev/AI/deepsearch/runs/2026-07-19-comprehensive-source-level-comparison-of/`。
它抓取种子后在规划阶段因上游模型不支持 coding plan 失败，目录只产生 `00-plan.md` 与 `ERROR.md`，
没有生成可引用 report。之后改为直接审计官方原文、GitHub API 和锁定 commit 的本地源码；失败产物不计入结论证据。

## 6. 字段级能力矩阵

| Dashboard 能力 | 当前分类 | 当前/潜在来源 | 推荐产品行为 |
|---|---|---|---|
| serving/attention/account health | `available-now` | account/scheduler/runtime | 继续显示，标注 derived/observed |
| request count、req/hr | `wiring-gap` | request rows + management query | 接线并由后端按 window 聚合 |
| success/error rate、top error | `wiring-gap` + `derivable` | request/attempt error class | 返回 count、rate、top class 与 buckets |
| latency avg/p50/p95 | `derivable` | request/attempt duration | 新增聚合；不要从 event 文本解析 |
| active session/conversation | `wiring-gap` | session management query | 定义 active 状态和 TTL 后聚合 |
| input/output/reasoning/cached/total | `available-now`；E03 单次非流式复核 | response usage → M07 ledger | 分类型显示；missing 不等于 0；不外推 streaming 稳定性 |
| token/request/error trends | `derivable` | timestamped rows | 新增 timeframe/bucket API |
| previous-window comparison | `derivable` | 同长度前一窗口 | 历史不足时 `canCompare=false` |
| subscription plan | `accepted-supported` 于 E03 观察范围 | `/user?include=subscription` | 仅 provider/account-class label + source/fetchedAt；不当作容量或 plan 映射 |
| request/token limit + remaining headers | `accepted-conditional` | E03 单次非流式 `/responses` | allowlist 收集 response-scoped integer；window/reset/跨请求稳定性未知 |
| billing current-period boundaries | `accepted-supported` 于 E03 观察范围 | CLI billing routes | 保存 provider scope、原始 period type/start/end；不臆测通用周期或容量 |
| weekly usage percent | `unavailable-in-observed-run` | CLI `/billing?format=credits` | 不合成 percent；不把本次缺失外推到所有账户 |
| monthly limit/used/period | `accepted-conditional` | CLI `/billing` | period 可用；limit/used 只保留 provider-raw unknown unit，不标 USD/credits |
| resetAt | `accepted-conditional` from ordered billing period end | billing period metadata | 仅作为对应 billing window 的 derived periodEnd；header reset 未观察 |
| 429 exhaustion | `inconclusive-unverified` | no E03 429 observation | 无判别信号时维持 `rate-limit-or-exhaustion` |
| account quota 圆环 | `unavailable` pending accepted percent/unit | E03 未观察 percent，numeric unit 未知 | 不显示百分比；不能用 token、plan 或 unknown-unit billing 数值代替 |
| burn rate/depletion | `derivable`（有前提） | 多次 quota snapshot history | 至少两个有效观测且 window/reset 可知 |
| weekly pace/recommendation | `derivable`（有前提） | full/remaining/reset/window + history | 前提不齐则隐藏，不能用 token 代替 credits |
| per-request cost ticks（CLI OAuth） | `accepted-conditional` presence only | E03 单次非流式 `usage.cost_in_usd_ticks` | 不换算 USD、不展示 `$` KPI；conversion/streaming/stability 未验证 |
| per-request USD cost（API key） | `available-now` 于另一 provider | 官方 `cost_in_usd_ticks` | 未来 API-key provider 独立支持 |
| Grok Web rate-limit/credits | `unsupported` 于当前 provider | Web SSO endpoints | 不混入 CLI OAuth；另开 provider 设计 |

## 7. 真实账户验证实验

以下实验只读，但会向上游发请求并使用真实 OAuth credential；执行前应由用户确认这个外部调用边界。
任何日志和 evidence 都不得保存 token、email、完整 response body 或稳定账户标识。

### E1：CLI billing discovery（最高优先级）

1. 选一个已授权、健康的非生产敏感账户；刷新 access token，但不记录 token。
2. 使用与官方 CLI 相同的必要 identity headers，分别 GET：
   `/v1/billing?format=credits`、`/v1/billing`、`/v1/user?include=subscription`。
3. 只记录：HTTP status、顶层/嵌套字段名、字段类型、period type、数值是否存在、时间是否可解析；
   数值可仅记录 presence/range，首次实验不保存原值。
4. 成功判据：至少一个 billing response 提供可解释的 `usage percent` 或 total/used，并有 period end；
   401/403/404/429 与缺字段也要作为该 account class 的有效负结果保存。

### E2：response rate-limit headers

1. 对一次普通、低成本 request 记录 allowlist 内的 limit/remaining/reset header。
2. 分别记录 request/token scope 和单位，比较非流式与 streaming final response。
3. 成功判据：同一字段在两个以上正常响应中结构稳定；否则维持 discovery 状态。

### E3：usage/cost payload

1. 对非流式与 streaming 终止事件记录 usage 字段名。
2. 验证五类 token；仅记录 `cost_in_usd_ticks` 是否出现，不假设官方 API-key 语义可迁移。
3. 成功判据：真实响应与 ledger observation 能按 attemptId 一次性对账。

### E03 clean run：已由 M07-V03 接受的边界

2026-07-21 的唯一 clean run `df359635-3cd0-4596-83c2-f79a01ab2880` 在一个 CLI OAuth subscription
account class 上完成三次 billing/user GET 与一次条件 minimal non-streaming response；每条 route 一次，
preflight refresh 为 0，无 retry。M07-V03 独立复核 run/lock/completed、预算、时间戳、hash/bytes、字段
shape 与脱敏全部一致。

- billing current period、monthly period 与 history shape 被观察；history/on-demand/monthly numeric
  leaves 的单位仍未知，只能作为 conditional provider-raw unit；
- `subscriptionTier` 只接受为 provider-scoped label；
- 五类 token 与 `usage.cost_in_usd_ticks` 在一次 non-streaming response 出现；cost 仅接受 presence，
  不能推断 USD conversion、streaming availability 或 cross-request stability；
- request/token limit+remaining header 只接受本次 response-scoped integer shape；reset header 未观察；
- 未观察 429 或 plan-specific exhaustion，不能改变 bare-429 ambiguity；
- 结论不迁移到 Web SSO、API-key provider、全部账户或全部 plan。

### E4：history 与投影资格

在 E1 成功后跨至少三个时间点采样，覆盖足够间隔；验证 period end 稳定、usage 单调、reset 后回落。
只有通过该实验后，才允许实现 burn/depletion/pace recommendation。

## 8. 目标 Dashboard 契约草案

不要继续扩展当前无类型的 `Dashboard` object。建议单个 snapshot 至少包含：

```text
DashboardSnapshot
  snapshotId, observedAt, timeframe { key, from, to, bucketSeconds, bucketCount }
  accounts { total, serving, attention, states, quality }
  requests { total, lastHour, success, failed, errorRate, topError, latency, quality }
  tokens { input, output, reasoning, cached, total, quality }
  sessions { active, total, definition, quality }
  trends { requests[], tokens[], errorRate[], latency[] }
  comparison { canCompare, requests, tokens, errors, latency }
  quota
    accounts[] { accountId, plan, windows[], source, quality, freshness, observedAt }
    aggregate { windows[], eligibleAccounts, excludedAccounts }
  projections { depletion?, pace?, prerequisites, quality }
  unavailable[] { field, reason, requiredEvidence }
```

每个 quota window 应显式带：`kind`、`scope`、`unit`、`limit`、`remaining`、`usedPercent`、
`periodStart`、`resetAt`、`source`、`quality`、`freshness`。未知字段为 `null`，不能补 0。

## 9. 产品映射

### 可直接对标

- timeframe selector、刷新、KPI + 趋势、previous-window comparison；
- quota/account cards 的 source/quality/freshness 降级；
- 数据充足后才出现 depletion/pace；
- account health、request logs 和错误类型联动。

### 改成 Grok 语义

- `5-Hour Credits/Weekly Credits` 改成上游实际返回的 period type；不预设 5h/7d；
- `Pro account equivalents` 改成“所需额外容量”或按真实 plan capacity 计算；没有容量表时不显示账户数；
- rate limit、subscription credits、local token usage 分成三个域，不能合成一个百分比。

### 条件显示

- billing percentage、reset countdown、burn/depletion、pace recommendation；
- plan、monthly spend/limit；
- USD cost。

### 明确不做

- 用 fixture 数值填真实 Dashboard；
- 用本地 token count 推算 subscription credit percentage；
- 把 429 一律显示为 quota exceeded；
- 把 xAI API-key 的 cost/rate-limit 文档套到 CLI OAuth provider；
- 把其他项目写死的 SuperGrok 容量常量当作本项目事实。

## 10. 后续完整实施批次

### Batch A：修复已有数据链路

- 为 Dashboard 注入 request/session operational summary；
- 明确定义 active session 与请求成功/失败口径；
- 修复 0 token 被显示为 unknown；
- 为当前 Dashboard object 建立强类型 OpenAPI schema 和 contract tests。

### Batch B：统一 activity analytics

- 增加 timeframe、bucket、previous-window、top-error、latency 聚合；
- 一次 snapshot 返回 request/token/error/session trends，避免前端拼多个弱一致查询；
- 保留 raw list API 用于详情，不让 Dashboard 从前 20 条请求反推全局 KPI。

### Batch C：Grok billing/header discovery 与采集

- 人工确认后执行 E1–E3；
- 将允许的 billing/header 字段归一化入 M07 quota ledger，保存 source/quality/freshness/period；
- 增加 provider capability，不支持 billing 的账户明确返回 unavailable；
- 为 401/403/404/429、partial weekly/monthly response、schema drift 和脱敏建立测试。

### Batch D：quota snapshot 与账户视图

- 在 M10 暴露 per-account/aggregate quota windows；
- M11 根据真实 period 动态渲染圆环、reset、plan 和排除原因；
- Dashboard 与 Accounts 共用同一个 quota view-model，不复制业务公式。

### Batch E：history、depletion 与 pace

- 建立 quota history retention 与 reset detection；
- 通过 E4 后实现 burn/depletion/pace，并返回 prerequisites/confidence；
- recommendation 使用 Grok 实际单位和 plan capacity；容量未知时只给节流比例/等待时间，不给账户数。

### Batch F：整体验收

- fixtures 只覆盖 UI state；核心 contract 使用真实结构脱敏 fixture；
- 跑 M07/M08/M10/M11 单元、contract、browser tests；
- 对照 codex-lb 核心区域逐项验收 known/unknown/conditional；
- 最后才更新视觉基线，并由人工确认数据口径与页面完成度。

## 11. 决策点

研究结论足以立即开始 Batch A 和 Batch B；它们不依赖隐藏上游字段。Batch C 的代码框架也可先设计，
但对真实账户发 billing discovery request 是下一处人工边界。E1 结果将决定 quota/pace 是进入完整实现，
还是保持 conditional UI，并会改变 Batch D/E 的字段范围。

## 12. 执行文档

本报告已经转换为 [Dashboard 执行包](DASHBOARD_EXECUTION_PACKET.md)。该执行包和它登记的
M07-E02/T03、M08-T03、M10-T05、M11-T05、M13-T05/V06 是后续执行与验证的规范入口；
报告中的 Batch A–F 只保留为研究层分组，不应代替 Task 状态、依赖和完成条件。
