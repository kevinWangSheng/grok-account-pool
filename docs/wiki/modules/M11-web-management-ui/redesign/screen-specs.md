# screen-specs — 逐页规格

状态：产品 + 设计 gate 待批。组件层级与状态渲染的实现契约；配合 wireframes.md（结构）、content-and-states.md（字段与文案）、visual-foundation.md（tokens）阅读。样例：prototype/。

## 全局

### Shell
- 顶栏三段 grid（1fr auto 1fr）：品牌 | 居中标签 | 状态区。sticky，44px 高。
- 标签 active：`--accent` 文字 + 2px 底边；Accounts 徽章显示 attention 数（0 时隐藏）。
- 键盘：Tab 顺序 品牌→标签→状态区→主内容；`R` 触发当前页快照刷新；模态开启或焦点在 input/textarea/select 内时单键快捷键失效。
- 测试锚点：`data-nav="{route}"`、`data-live-state="connected|reconnecting|disconnected"`、`data-live-cursor`。
- 主题切换按钮 `aria-label="Toggle color theme"`；OAuth 进行中卡挂在 shell 层（任意路由可见），`data-oauth-workflow` 持假名 id。

### 数据面通用
- 每个数据区块根元素带 `data-surface="{name}"` + `data-surface-state="{13 态之一}"` ——Playwright 断言状态的唯一锚点，替代旧类名断言。
- provenance 区统一右上：`snapshot {id} · {operationId}`，等宽 --text-3。
- 分页：Load more 追加；`data-page-cursor` 暴露 nextCursor 有无；DOM 行数上界 = 已加载页 × limit（规模测试锚点）。

## 1 Overview `/`
- 区块与数据源：见 wireframes；指标条 6 格各带 `data-metric="{key}"`，值元素 `data-quality`（unknown 时值文字为 "unknown"，**禁 0、也禁在标注 unknown 的同时显示数字**）。
- 账户表列：ACCOUNT(label+假名id 两行) / STATE / AUTH / HEALTH / CAPACITY / ACTIVE(scheduling.active "x / limit"，limit null 显 "x / —") / PRIO / WT / EXCLUSION REASON（人话+内嵌动作链接）。**无 per-account 负载百分比数据，禁止画利用率米条。**行 `data-account-id`，点击→`/accounts/:id`。
- 事件流：最多 50 行滚动，新事件顶插；行 `data-event-type`、`data-event-cursor`；人话摘要按 content-and-states 术语表渲染。
- 状态：整页 loading=骨架布局；dashboard 失败但 accounts 成功 → partial（指标条 error 块 + 表正常）。

## 2 Accounts `/accounts[/:id]`
- 筛选分段 All/Serving/Attention/Off（`data-filter`）：All/Off 可映射服务端 `state=`；Serving/Attention 为客户端推导过滤（规则见 content-and-states），计数同源。搜索防抖 300ms 走 `search=`。
- 主列表列同 Overview 减 LOAD/PRIO；选中行 `--accent-soft` 底 + `aria-selected`。
- 详情面板（sticky，窄屏为路由页）：头（label+徽章+假名id+revision+updatedAt）→ Why 警示块（仅 !eligible 时）→ Authorization / Plan & capabilities / Scheduling 三节 KV → 动作条。
- 列表徽章可用缩写（reauth-required），但完整枚举值必须以 title/provenance 呈现（如 `title="reauthorization-required"`）。动作条按状态出唯一主动作（F2 映射）；Remove… 永远最后且 danger 样式。每动作 `data-action="{operationId或语义名}"`。
- 变更走 F5 序列；行内 pending 徽章；412 → conflict 组件。
- 规模：100 账户 = 2 页 limit50；测试断言 DOM ≤ 已加载数。

## 3 Requests `/requests[/:id]`
- 筛选：state、routeClass、observedFrom/To（datetime-local）、search；Export 按钮（`data-action="exportRequests"`，下载文件名取响应 Content-Disposition（后端为 grok-pool-requests.jsonl / grok-pool-audit.jsonl），客户端不改名；export-limit-exceeded → error 态提示缩小范围）。
- 列表列：ID(mono 截断) / ROUTE CLASS / STATE / RECEIVED；详情：attempts 表（ORDINAL/STATE/ACCOUNT(链)/FAILURE/OUTPUT BOUNDARY/SIDE EFFECTS/时间）+ Timeline 纵列（sequence、type、occurredAt、causal 链接线）。
- timelineCompleteness=retention-gap → timeline 顶部 warn 条 "Part of this history has aged out of retention."（`data-completeness`）。

## 4 Sessions `/sessions[/:id]` + Migrations `/sessions/migrations[/:id]`
- 子视图切换二级分段（`data-subview`）。
- Session 详情：状态 KV（state/contextQuality/ownershipQuality/version）→ binding（账户链+state）→ turns 表 → recoveries 表 → 关联 usage/migrations 链接列表。
- Migration 详情：当前 state 徽章 + history 垂直轨迹（from→to·reason·occurredAt）；state=manual-action → recovery 态块 + Recover 按钮（F5 序列，202 后轮询详情）。

## 5 Usage `/usage`
- 上：groupBy 分段（model/account/session）+ 时间窗 → analytics 表：维度 / Observations（该 series 各 category knownCount+unknownCount 客户端合计；顶层 observationCount 进面板 provenance）/ 各 category tokens；unknownCount>0 → 单元格 "{value} +{n} unk"。
- 图形：纯 CSS 水平条（占比），旁必有数值——无图表库；`prefers-reduced-motion` 无动画。
- 下：Quota history 表（account/scope/metric/value/capacityClass/observedAt/resetAt）；顶层 freshness=stale → stale 警示条。

## 6 Audit `/audit`
- 过滤 action/targetType；表：TIME / ACTOR / ACTION / TARGET(type+假名) / detail 摘要；Export JSONL。
- 行不可深入（终端记录）；与事件流的区别在页头一句说明。**快照语义**：列表为游标快照，不做 live 追加；顶部提示 "N new events" 由 SSE audit.mutation 计数驱动，点击后重载快照。

## 7 System `/system/*`
- Settings：4 行控件（number×3 + secret）；secret 显 `configured` 徽章 + Replace…（写后不回显）；改动集中 Save（F5）；响应 restartRequired → 黄条（`data-restart-required`）。
- Backups：表 + Create backup（202 后行内 pending → 轮询）；下载走 download.filename。
- Restore：三步条 stepper（`data-restore-step`）；confirmation 令牌 expiresAt 倒计时；blocked → recovery 态文案（orchestrator required）。
- Diagnostics：四节 KV + Download JSON；健康依赖行 `{code}` mono + degraded 徽章（普查确认无更多字段，勿设计展开）。

## 8 OAuth callback `/oauth/callback`
- 无导航 shell（极简页）：处理中 → 成功（"You can close this tab / Back to accounts"）→ 失败（原因 + Start over 链接）。
- URL 中 code/state 读后立即 `history.replaceState` 清参；不入任何持久状态。

## 响应式与缩放
- 断点 960px：详情面板转路由页/下方展开；指标条 6→3×2；表格横向滚动于自身容器。顶栏折为两行，live/主题/Add account **保持可见**（禁 display:none 隐藏主控件）。
- 200% 缩放（=720px 视口逻辑宽）走窄屏布局，不丢任何控件/数据含义/确认/错误。

## 焦点与读屏
- 模态 focus trap + Esc + 焦点还原；页面导航后焦点移至 h1；live region（polite）播报 live 断/连与变更结果。
- 表格用真 table 语义；徽章文字随色呈现；所有动作按钮有可见文字（不做纯图标按钮）。
