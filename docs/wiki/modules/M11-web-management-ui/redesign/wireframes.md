# wireframes — 信息架构与低保真结构

状态：待产品责任人批准。不含审美；视觉见 visual-foundation.md 与 prototype/。

## 导航（7 标签，顶栏居中）

```
[G grok-pool]      Overview | Accounts(2) | Requests | Sessions | Usage | Audit | System      [● live · evt N · t] [◐] [+ Add account]
```

- Accounts 标签带 attention 计数徽章（>0 时；由已加载账户客户端推导，见 content-and-states 取数规则）。
- Sessions 标签内含 Sessions / Migrations 两个子视图（迁移是会话的恢复轨迹，同域）。
- System 标签内含 Settings / Backups & Restore / Diagnostics 三个子视图（都是低频维护面）。
- 路由：`/`、`/accounts[/:id]`、`/requests[/:id]`、`/sessions[/:id]`、`/sessions/migrations[/:id]`、`/usage`、`/audit`、`/system/settings|backups|diagnostics`、`/oauth/callback`。全部可深链、可后退。
- 旧 9 页 → 7 标签映射：Overview=Overview；Accounts=Accounts；Requests=Requests；Sessions+Recovery=Sessions；Usage=Usage；Settings/Backups/Diagnostics=System；Audit 从 Diagnostics 独立成标签（调查高频入口）。
- 窄屏（<960px）：标签横向滚动靠左；bar-right 换行为第二行**保持可见**（live 状态、主题、Add account 任何视口不得隐藏——E3 门禁）。

## Overview（单屏例行检查）

```
Pool overview [READY]                            snapshot · provenance
┌──────┬──────┬─────────┬─────────┬───────────┬──────────┐
│ACCTS │ELIG  │ATTENTION│ REQ/HR  │TOKENS/24H │ SESSIONS │   ← 6 格指标条
└──────┴──────┴─────────┴─────────┴───────────┴──────────┘
┌ Accounts 表：ACCOUNT|STATE|AUTH|HEALTH|CAPACITY|ACTIVE(x/limit)|PRIO|WT|EXCLUSION REASON ┐
└ （行点击 → /accounts/:id；REASON 列内嵌修复链接）                              ┘
┌ Event stream（时间|类型|人话摘要，行点击→资源）┐ ┌ Usage·24h 按模型表 ┐
│                                              │ ├ Health 依赖清单     ┤
└──────────────────────────────────────────────┘ └─────────────────────┘
```

阅读顺序即检查顺序：徽章 → 指标条 → 表 REASON 列 → 事件流。

## 通用工作区模板（Accounts/Requests/Sessions/Usage/Audit 共用）

```
标题  一句话状态摘要                                    snapshot · provenance
[搜索框] [分段筛选] …                                    limit · cursor 说明
┌ 主列表（表格，等宽数字，行可选中）1.6fr ┐ ┌ 详情面板 1fr（sticky）┐
│ …                                      │ │ 头部：名称+状态徽章    │
│                                        │ │ Why 警示块（如适用）   │
│                                        │ │ 分节 KV 字段           │
└ pager：Showing n · Load more           ┘ └ 动作条（唯一主动作）   ┘
```

- 100+ 记录：游标分页 Load more，DOM 有界；1 条记录：详情自动选中；0 条：empty 态占满主列。
- 窄屏：详情面板变为列表下方展开/独立路由页。

## 破坏性确认（模态）

```
┌ 红底头：Remove "x" from the pool?              PERMANENT ┐
│ 假名 id · 关键上下文（disabled since · 0 bound sessions）│
│ 影响面表（credential/scheduling/history 三行 KV）        │
│ Recovery 说明块                                          │
│ Type `remove x` to confirm  [输入框]                     │
│ audit 署名                    [Cancel] [Remove(锁定)]    │
└──────────────────────────────────────────────────────────┘
```

焦点困于模态，Esc=Cancel，关闭后焦点还原触发按钮。

## System 子视图

- Settings：4 键各一行（值/类型/来源/是否需重启），secret 键只显 configured + Replace 动作；底部 Save（revision 保护）。
- Backups & Restore：备份表（时间/大小/记录数/下载）+ Create backup；Restore 三步条（Preflight → Confirm(短语+令牌倒计时) → Progress）。
- Diagnostics：compatibility/health/readiness/observability 分节 KV + Download JSON。

## OAuth 进行中卡（跨页持久）

任何页面顶部（有进行中的授权时）：

```
┌ ⏳ Authorization in progress · expires in mm:ss  [Continue sign-in] [Cancel] ┐
```
