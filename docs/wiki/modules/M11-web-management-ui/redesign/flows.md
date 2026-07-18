# flows — 关键流程

状态：待产品责任人批准。每条流程列：入口 / 步骤 / 分支 / 退出与恢复。API 序列以 available-data.md 为准。

## F1 例行检查（目标 < 60s，单屏）

入口：打开 UI（默认 Overview）。
读取顺序（自上而下即视线顺序）：READY 徽章 → 指标条（Accounts/Eligible/Attention/Req·err/Tokens/Sessions）→ Attention>0 时扫账户表 EXCLUSION REASON 列 → 事件流有无异常 → 完。
分支：Attention 账户点击 → F2；事件可点击 → 对应资源详情。
数据：getDashboard + listAccounts + getHealth + getUsageAnalytics + subscribeEvents。

## F2 处理告警账户

入口：Overview 账户行 / Accounts 页 Attention 筛选 / 事件流。
步骤：Accounts 页选中账户 → 详情面板 "Why it isn't serving" → 按 reason 给唯一主动作：
- reauthorization-required → Reauthorize（进 F4 OAuth）
- cooldown → 无动作（显示恢复时间）
- quota-exhausted → 无动作（显示 resetAt）；可选 Adjust weight
- disabled → Enable
退出：动作发出后行内 pending → 事件流推送 account.authorization.changed 确认 → 徽章更新。
失败：conflict(412) 按 conflict 状态处理；权限失败重取 protection token。

## F3 异常调查链（全程无会话内容）

入口：Requests 页搜索/筛选（state、routeClass、时间窗）。
步骤：请求列表 → 详情（attempts：谁执行、failureClass、**outputBoundary/sideEffectState 回答"有没有副作用"**）→ Timeline（causalEventId 因果链；timelineCompleteness=retention-gap 时顶置"部分历史已过保留期"警示）→ 点 attempt.account → 账户详情；点 turnId → 会话详情（binding、recoveries、migrations 链）→ 迁移详情（history 状态机轨迹）→ 用量核对（usage?session=）。
退出：任意层可导出（requests export JSONL，>10k 行/25MiB 报 export-limit-exceeded → 提示缩小筛选）。

## F4 添加/重授权账户（OAuth，可恢复任务）

入口：+ Add account（全局）或账户详情 Reauthorize。
步骤：
1. startAuthorization（protection token + 幂等键）→ 201 {workflowId, launchUrl, expiresAt} → UI 出现"进行中的授权"卡（含过期倒计时）。
2. 点 Continue sign-in → /launch 303 → 外部浏览器授权。
3. 回调页 /oauth/callback（state+code）→ completeAuthorization → {account, deduplicated} → 卡片变完成态，账户列表 +1（或刷新既有账户）。
分支：
- 中途关页面：45 个操作中**没有"列出进行中授权"的接口**，恢复依赖客户端持久化——workflowId（假名）+ expiresAt 存 sessionStorage（同标签会话内恢复，getAuthorizationStatus 轮询）；跨标签/重启浏览器不承诺恢复，卡片消失但后端授权仍可经 Accounts 页重新发起（幂等去重）。
- denied/expired/failed：卡片对应状态 + "Start over" 动作。
- cancelAuthorization：卡片显示 cancelled，可重新发起。
红线：workflowId 只用假名，code/state 值不落 UI 状态、URL 参数即用即弃、不写日志。

## F5 受保护变更（settings / weight / label 等）

统一序列：getProtection（单次令牌）→ 变更请求（token + If-Match: revision-n + Idempotency-Key + Actor）→ 响应更新 revision。
反馈：pending → Saved（含 replayed=true 时 "already applied"）；412 → conflict 状态（保留输入，展示 revision 变迁）；settings 响应 restartRequired 非空 → 黄条列出需重启的键。

## F6 备份 / 恢复

备份：Create backup → 202 dto 入列表（bytes、protectedRecordCount）→ 轮询 getBackupStatus。
恢复：选备份 → Preflight → 展示 effect/schemaVersion + confirmation 令牌（**expiresAt 倒计时**）→ 输入短语确认 → confirmRestore 202：
- succeeded → 完成态（recovered 摘要）
- pending → 轮询 getRestoreStatus（phase）
- blocked(runtime-restart-orchestrator-required) → recovery 状态："需要以服务方式运行才能自动重启，或手动重启后继续"
- preflight-stale / confirmation-expired → 回到 Preflight 重来。

## F7 live 数据与断线恢复

SSE subscribeEvents(cursor) 持续推事件帧 → 增量更新 + 事件流。
gap 帧（retention-gap / subscriber-backlog-overflow）→ 丢弃增量态，整页快照重载，期间显示 stale 警示。
断线 → disconnected 状态（强调代理不受影响）→ 指数退避重连（带 cursor 续传）→ 恢复后去重合并。
所有页面 R 键 / Refresh 按钮强制快照重载。
