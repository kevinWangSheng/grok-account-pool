# M11 重设计 — 可用数据清单（契约字段普查）

状态：全部 45 个操作普查完成（t02 + t03 + t04 域）。

用途：本清单是重设计取材的唯一边界——设计想展示什么信息，先在这里确认真实能拿到。字段来自后端实现（契约中大量响应声明为 GenericObject，真实形状在 `src/management/domains/*.mjs`），均附出处。

约定：所有响应经 `/api/management/v1`；分页集合统一 `{contractVersion, snapshotId, items[], nextCursor, total}`；错误统一 `application/problem+json` Problem`{type,title,status,code,correlationId,retryable,fields?,details?}`；变更需 request-token / If-Match / Idempotency-Key / Actor 四头。

## 关键陷阱

- `accountBody()`（`src/management/domains/t02.mjs:14-19`）会把服务层的 quota 观测数组**覆盖**为单个 SourceQuality 对象——quota 观测明细目前不对外暴露，设计不能假设有逐条 quota 历史（除非走 `/quota/history`，待 t03 普查确认）。
- dashboard 的 `requests`/`sessions` 子对象字段类型仓库内未定义，仅保证空值回退形状 `{lastHour:null, errorRate:null, quality:"unknown"}` / `{active:null, quality:"unknown"}`——设计必须为 null 值留形态。

## GET /dashboard（t02.mjs:36-46）

| 字段 | 内容 |
|---|---|
| snapshotId | `dashboard-<epochMillis>` |
| observedAt | ISO 时间 |
| pool | `{total, eligible, excluded, active}`（int） |
| accounts | `{total, states:{enabled,disabled,draining,removed}, active, attention}`（attention = total−active） |
| usage | `{[category]: int\|null}` |
| requests | `{lastHour, errorRate, quality}`（可能全 null） |
| sessions | `{active, quality}`（可能 null） |
| capacity | SourceQuality `{source:"M04/M07", quality, freshness, observedAt}` |
| runtime / operational | 后端健康/运营摘要透传，可能为 null |

## GET /pool（t02.mjs:47）

`{contractVersion, total, eligible, excluded, active}`。

## 账户（GET /accounts 列表项 = GET /accounts/{id} 详情，t02.mjs:48-54；src/accounts/management-service.mjs:54-66）

列表参数：cursor、limit(1-1000, 默认100)、state、search、sort(label|state|priority|updatedAt)。

| 字段 | 类型/枚举 |
|---|---|
| id | 假名 `acct-<16hex>`（HMAC，真实 ID 永不出现） |
| label | string\|null |
| state | enabled \| disabled \| draining \| removed |
| authorization | unknown \| authorized \| refreshing \| reauthorization-required \| invalid \| revoked |
| health | unknown \| healthy \| degraded \| cooldown \| unavailable |
| priority | int −1000..1000 |
| weight | number 0.01..1000 |
| revision | `revision-<n>` |
| credentialPresent | bool |
| quota | SourceQuality（见陷阱） |
| usage | `{totals:{[category]:int\|null}, observationCount, qualities[], freshness[]}` |
| capacity | `{capacityClass, quality, freshness, observedAt, source}` |
| profile | 见下，可为 null |
| scheduling | 见下 |
| updatedAt | ISO |

**profile**（src/accounts/oauth-lifecycle.mjs:168-181）：`{planClass, profileSource, planSource, capabilities[], capabilitiesSource, quality, freshness, observedAt, freshUntil, authorizedAt, refreshedAt, lastErrorClass}` — 旧 UI 未展示，含订阅计划等级、能力列表、授权/刷新时间、最近错误类别。

**scheduling**（src/scheduling/query-service.mjs:25-39）：`{eligible:bool, reasons[], priority, configuredWeight, effectiveWeight, capacityClass, capacityQuality, capacityFreshness, capacityTreatment, active, limit, schedulerHealth:{state, cooldownUntil, probeInFlight}|null}`。
- reasons 枚举（src/scheduling/policy.mjs:13-29）：eligible、eligible-queue、manual-account-mismatch、administrative-\<state\>、authorization-\<state\>、health-\<state\>、capability-missing、recovery-ineligible、capacity-\<class\>、account-concurrency-full — **可直接回答"这个账户为什么没被调度"**，旧 UI 未用。
- capacityClass 枚举（src/storage/schema.mjs:280）：available、quota-exhausted、rate-limit-or-exhaustion、concurrency-limited、authorization-invalid、plan-restricted、upstream-overload、unknown。

## OAuth 授权（t02.mjs:67-91；management-service.mjs:139-163）

- 状态查询：`{workflowId:"oauth-<24hex>", status, revision, createdAt, expiresAt, completedAt|null}`；status：pending \| exchanging \| consumed \| denied \| expired \| failed \| cancelled（合成）。
- startAuthorization 201：`{workflowId, status:"pending", expiresAt, launchUrl, auditId, replayed, operationId}`。
- launch：303 重定向，无 body。

## 变更响应（t02.mjs:56-91）

- updateAccount 200 → 完整账户体；refreshAccountAuthorization / completeAuthorization 200 → `{account, auditId, ...}`；cancelAuthorization → `{workflowId, status:"cancelled", revision, auditId, domainStatus}`。
- removeAccount 202 → 含控制结果 `result`（src/accounts/service.mjs:148-161）：`{operation, reasonCode, previousAdministrativeState, newAdministrativeState, schedulerAdmission, bindingEffect, vaultCleanupEffect, metadataChanged, previousVersion, newVersion}` — **删除的影响面是结构化返回的**，可直接用于破坏性确认后的结果展示。
- 通用 Operation 包装：`{operationId, status: pending|running|succeeded|failed|recoverable, auditId, domainStatus?}`。

## 隐私红线（后端已强制）

账户 ID 假名化（HMAC）、OAuth 工作流 ID 假名化、分页游标 HMAC 签名不透明、upstreamIdentityHash/凭据/token 永不出现。UI 层不得试图还原。

## 请求（t03，src/observability/management-query.mjs）

- **列表项**（:37-44）：`{id, turnId, routeClass, state, receivedAt}`；routeClass：model | model-auxiliary | management；state：admitted | running | completed | cancelled | failed。排序 `receivedAt,id`（可倒序），HMAC 游标。
- **详情**（:57-60）：+ `attempts[]`、`timeline[]`、`timelineCompleteness`（complete | retention-gap——**保留期缺口是显式字段**，UI 必须呈现）。
- **attempt**（:10-17）：`{id, ordinal, state, account(假名), failureClass, outputBoundary, sideEffectState, startedAt, completedAt}`；outputBoundary：unknown | no-output | partial-output | side-effect | complete；sideEffectState：unknown | none | possible | observed——**可精确回答"这次失败有没有产生副作用"**。
- **时间线**（:51-54）：`{id, type, sequence, occurredAt, causalEventId, payload(内容无关)}`——causalEventId 支持因果链展示。
- **导出**：JSONL，上限 10k 行 / 25MiB，超限报 export-limit-exceeded（UI 需处理）。
- 注意：请求 DTO 上**没有** outcome 字段；outcome 只出现在 `runtime.request.completed` 事件 data 里。

## 会话（sessions/management-query.mjs）

- 列表项（:22-24）：`{id, parentId, state, contextQuality, ownershipQuality, version, updatedAt}`；state：active | completed | cancelled | failed | removed。
- 详情（:30-39）：+ `binding{account(假名), state, version}|null`（binding state：active | draining | migration-pending | released）、`turns[]{id, operation(new|resume|continue|fork), state, contextQuality, createdAt, updatedAt}`、`recoveries[]{turnId, previousState, recoveredState, reason, recoveredAt}`、`usage[]`、`migrations[]` 关联链。
- contextQuality：unknown | complete-cumulative-text-no-compaction | incomplete | compacted | upstream-only；ownershipQuality：unknown | observed-account-bound | portable | non-portable。

## 迁移（recovery/management-query.mjs）

- 项（:29-36）：`{id, conversationId, turnId, sourceAccount, targetAccount|null, state, reason, contextQuality, ownershipQuality, attemptCount, version, createdAt, updatedAt}`；state：proposed | eligible | reconstructing | ready | committed | failed | manual-action。
- 详情：+ `history[]{from, to, reason, attemptCount, sequence, occurredAt}` 完整状态机轨迹。
- recover（202）：`{replayed, operationId, status(succeeded | recoverable——manual-action 时), auditId, migration(完整详情)}`。

## 用量与配额（accounting/query-service.mjs）

- /usage 项（:167-175）：`{id, corrects|null, account, sessionId, requestId, attemptId, model, category(input|output|reasoning|cached|total|unknown), value|null, unit:'tokens', source, quality, freshness, observedAt}`（只返回未被更正的活跃观测）。
- /usage/analytics（:177-197）：groupBy ⊆ {account, model, session}；`series[]{dimensions, values:{[category]:{value|null, unit, knownCount, unknownCount, quality, freshness}}}`——**known/unknown 计数支持诚实的"部分未知"呈现**。
- /quota/history（:199-210）：项含 `{scope(account|model|conversation|request|unknown), metric, value, unit, capacityClass, observedAt, freshUntil, resetAt}` + 顶层 quality/freshness——**quota 历史明细在这里**（弥补账户详情里被覆盖的 quota 数组）。

## 审计（observability/management-service.mjs:30-35）

项：`{auditId, actorType, action, targetType, targetPseudonym, observedAt, detail(内容无关)}`；过滤 action/targetType；导出 JSONL 同请求限额。

## 设置（storage/settings-service.mjs）

只有 4 个键（:9-14）：`management.pageSize`(int 1-200, 默认50)、`management.rateLimit`(int 1-10000, 默认600)、`runtime.requestTimeoutMs`(int 1000-600000, 默认120000, **需重启**)、`oauth.clientSecret`(secret/writeOnly, **只返回 configured 布尔**)。每项：`{name, type, source(stored|default), restartRequired, writeOnly, value 或 configured}`。更新响应含 `restartRequired:[names]`——UI 保存后必须提示哪些项需重启生效。

## 备份 / 恢复（storage/maintenance-service.mjs）

- 备份项（:45）：`{kind:'backup', backupId, status, createdAt, schemaVersion, bytes, protectedRecordCount, download{available, mediaType, filename}}`。
- 恢复 preflight（:51-61）：`{restoreId, backupId, status:'preflight-passed', effect, schemaVersion, expiresAt, confirmation(HMAC 令牌), auditId}`——**确认令牌有过期时间**，UI 需处理 preflight-stale。
- confirm（202）三分支：blocked（reasonCode: runtime-restart-orchestrator-required）/ pending（含 phase、handoffId）/ succeeded（含 recovered）。状态轮询 GET /restores/{id}。

## 诊断 / 健康（t04-service.mjs）

- /diagnostics（:39-43）：compatibility + health + readiness + observability(事件计数/游标/保留清理/订阅者/gap 数) + settingsRevision。可下载 JSON。
- /health（:31-35）：`{status(unavailable|healthy|degraded|blocked), live, ready, degraded, activeRequests, dependencies[]}`；**dependencies 项只有 `{code, status:'degraded'}`**，没有更丰富的形状——健康页设计不能假设有 per-dependency 详情。
- /readiness：`{ready, status, blockers(=同 dependencies 数组)}`。

## SSE 事件流（observability/management-service.mjs:36-42 + events.mjs）

两种帧：
- event：`{kind:'event', cursor, eventId, eventType, observedAt, correlation{requestId, turnId, attemptId, conversationId}, accountPseudonym|null, data(按类型)}`——**没有契约里写的 resource 对象**，类型特定内容全在 data。
- gap：`{kind:'gap', reason(retention-gap | subscriber-backlog-overflow), afterCursor, latestCursor}`。

事件类型（events.mjs:10-32）：运营 14 种（runtime.request.admitted/completed、account.control.changed、account.authorization.changed、scheduler.candidates.built/selection.made/binding.changed/health.changed、conversation.lifecycle.changed、recovery.decision.made/migration.changed、accounting.quota.observed/usage.observed、audit.mutation）+ 协议 11 种（protocol.*）。各类型 data 字段见 events.mjs 定义；如 `runtime.request.completed` 的 data 为 `{outcome, status, durationMs}`。

## 隐私红线补充（t03/t04）

- 所有账户引用统一 HMAC 假名（attempts.account、binding.account、迁移 source/target、usage/quota account、审计 targetPseudonym、事件 accountPseudonym）。
- `assertContentFree()` 强制门禁：请求时间线 payload、事件 data、审计 detail、整个 /diagnostics 均不含会话内容。
- oauth.clientSecret 永不回读。
