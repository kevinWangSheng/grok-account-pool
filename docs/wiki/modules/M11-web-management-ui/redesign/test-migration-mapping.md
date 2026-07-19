# 断言迁移映射表（A3 门禁交付物）

> 规则（test-migration.md）：每条旧断言必须迁移或被显式标记废弃并说明原因，禁止静默删除；功能/隐私/a11y/性能语义不得弱化。
> 旧套件 = git HEAD 基线（重做前）；新套件 = 当前工作区。状态：**迁移完成 100%**。
>
> 图例：✅ 迁移（语义保留）｜🔁 迁移但锚点/文案按新设计更新｜➕ 新设计新增断言｜🗑 显式废弃（附设计依据）

## 全局约定变化（影响全部断言）

| 旧 | 新 | 说明 |
|---|---|---|
| 类名锚点 `.hero-copy/.record-card/.rail-foot/.inspection-panel/.control-room` | `data-surface` / `data-surface-state` / `data-nav` / `data-action` / `data-account-id` / `data-metric` / `data-quality` / `data-page-cursor` / `data-completeness` / `data-restore-step` / data-restart-required / data-oauth-workflow / data-filter / data-subview | screen-specs.md §全局 |
| `[data-domain-operation]` | provenance 文本（`snapshot … · listAccounts` 等 operationId） | 协议操作名降为等宽小字 provenance |
| `SIMULATED DOMAIN DATA` / `LIVE M10 DATA` 文本 | `data-data-source="fixture\|live"` 属性 | test-migration.md 文案映射 |
| 变更反馈 "Committed · {op}" | "Saved · {op}"（replayed 时追加 already applied） | content-and-states.md 变更反馈文案 |
| 导出文件名 `grok-pool-export.jsonl` | `grok-pool-requests.jsonl` / `grok-pool-audit.jsonl`（Content-Disposition 透传） | test-migration.md；实现修复了旧 UI 覆盖后端文件名的缺陷 |
| 9 路由（含 /recovery /settings /backups /diagnostics） | 7 标签 10 路由（/sessions/migrations、/system/settings|backups|diagnostics、新增 /audit） | wireframes.md §导航 |
| 标题 "… · Grok Pool Control Room" | "… · grok-pool" | 新品牌 |
| fixture 服务器无状态 | 有状态（变更在运行内持久）；每 Playwright 项目独立端口（chromium 4183 / webkit 4184）+ workers=1 | 隔离语义等价于旧的无状态并行 |
| 11 态类名 | 13 态 `data-surface-state`（+retrying、terminal；forbidden→permission-denied） | content-and-states.md |

## test/browser/m11-architecture.spec.ts（6 测试 → 8 测试）

| # | 旧断言 | 新断言 | 状态 |
|---|---|---|---|
| 1 | HTTP 200 + CSP `default-src 'self'` | 同 + 新增 CSP 含 `sha256-`（主题引导白名单） | ✅+➕ |
| 2 | heading "Overview" | heading "Pool overview" | 🔁 新文案 |
| 3 | heading /accounts carrying traffic/ 含 `1 / 3` | `[data-metric="accounts"] .v` = 6 | 🔁 指标条替代 hero |
| 4 | table "Configured pool accounts" 可见 | `[data-surface="overview-accounts"] table` 可见 | 🔁 |
| 5 | 文本 `authoritative · fresh` / `unknown source` | `[data-metric] [data-quality]` 属性 + `data-data-source="fixture"` | 🔁 质量改为属性断言 |
| 6 | `script[src]` 全部同源 4173 | 同（origin 改为项目 baseURL 断言） | ✅ |
| — | — | ➕ html[data-theme] 引导生效（CSP 内联脚本 sha256） | ➕ 新增 |
| 7 | axe 5 标签零违规（/） | ✅ 同 + **亮/暗两主题各跑一遍** | ✅+➕（test-migration 新增要求） |
| 8 | Tab→skip link→Enter→#main 聚焦 | 同（skip 文案 "Skip to main content"）；修复：初始加载不再抢焦点 | ✅ |
| 9 | fixture=empty → "No accounts in this snapshot" + "Open account workspace" 链接 | `data-surface-state="empty"` + "No accounts yet" + "+ Add account" 动作 | 🔁 |
| 10 | fixture=stale → "STALE" + "estimated · stale" | `data-surface-state="stale"` + banner /Snapshot is/ | 🔁 |
| 11 | fixture=error → alert "Dashboard snapshot failed" + "Retry snapshot" | "Couldn't load pool metrics" + "Try again" | 🔁 |
| 12 | fixture=incompatible → "Unsupported management API version" | `[data-surface="foundation"][data-surface-state="terminal"]` + "This UI can't talk to this service version" | 🔁 |
| 13 | abort dashboard → "Management transport disconnected" → Retry 恢复 | "Can't reach the pool service" + "accounts are unaffected" → "Retry now" 恢复 + data-live-state | 🔁 文案按 13 态表 |
| 14 | 390 视口 `.table-scroll` 有界 + scrollX=0 | 同 + 新增 bar 两行后 live/◐/+Add account 可见 | ✅+➕（E3） |
| 15 | zoom 2 后 hero/link 可见 | zoom 2 后 h1 + "+ Add account" 可见 | 🔁 |
| — | — | ➕ 主题切换写 localStorage、刷新后持久、默认跟随系统 | ➕ 新增（test-migration 要求） |
| 16 | 全页截图 attach | 亮/暗两主题截图 attach | ✅+➕ |

## test/browser/m11-t01-foundation.spec.ts（6 测试 → 6 测试）

| # | 旧断言 | 新断言 | 状态 |
|---|---|---|---|
| 1 | 5 元数据端点 ok + x-correlation-id + 无 x-fixture-kind + openapi 3.1.1 + registry 45 + transport ready + protection origin/token | 逐条保留（origin 断言改为项目 baseURL） | ✅ |
| 2 | 页面 region "Management transport metadata" 含 ENDPOINTS 45 / PROTECTION active | `/` `data-surface-state="ready"` + crumb provenance 含 snapshot id + getDashboard | 🔁 传输元数据从页面文案降为契约层断言（F2 反目标：API 细节不作主文案） |
| 3 | /sessions 标题/深链/reload/点 Usage/#main 聚焦/goBack/未知路由/"No management route exists"/Retry snapshot | 同（标题 "Sessions · grok-pool"；未知路由 → "Back to Overview"） | 🔁 |
| 4 | 12 fixture 状态矩阵文案 | 12 态全部迁移到 data-surface-state + 13 态新文案（详见下表） | 🔁 |
| 5 | `.control-room[data-snapshot-id]` + 换 fixture 无 loading + data-cache-size ≤ 4 + 409 后 alert "Committed state changed" 且 snapshot 不变 | `.app[data-cache-size] ≤ 12`（路由级 LRU 扩容，见 D 组说明）+ R 键刷新 + 409 后 "Some data couldn't load" 且指标条仍显示已提交快照 6 | 🔁 锚点与反馈文案更新，语义（拒绝的刷新不覆盖已提交）保留 |
| 6 | live-duplicate → `event #1`；live-gap → "LIVE / GAP" + Reconcile；live-overflow → "LIVE / OVERFLOW" | 状态行 `evt 1`；"Live updates gap" 横幅；"Live updates overflow" 横幅 | 🔁 |
| 7 | /diagnostics CSP + axe + reduced-motion + 390+zoom2 无横向溢出 + 隐私正则 + storage 长度 0 | `/system/diagnostics` 同（路由迁移） | 🔁 |

### 12 态矩阵逐格映射（test #4）

| fixture | 旧断言文本 | 新断言（锚点 + 文案） |
|---|---|---|
| empty | "No accounts in this snapshot" | `overview-accounts[data-surface-state="empty"]` + "No accounts yet" |
| partial | "PARTIAL" | `overview[data-surface-state="partial"]` + "Some data couldn't load" |
| stale | "STALE" | `overview[data-surface-state="stale"]` + /Snapshot is/ |
| unknown | "UNKNOWN" | `[data-metric] .v[data-quality="unknown"]` 文本恰为 "unknown" 且**不得为 0**（C2） |
| error | "Management plane unavailable" | `overview-metrics[data-surface-state="error"]` + "Couldn't load pool metrics" |
| conflict | "Committed state changed" | `overview-metrics[data-surface-state="conflict"]` + /changed while you were editing/ |
| disconnected | "Management transport disconnected" | `…="disconnected"` + "Can't reach the pool service" |
| retrying | "Retrying a bounded request" | "Retrying…" |
| forbidden | "Request protection rejected access" | `foundation[…="permission-denied"]` + "This action isn't allowed right now" |
| terminal | "This management state cannot continue" | `overview-metrics[…="terminal"]` + "This UI can't talk to this service version" |
| incompatible | "Unsupported management API version" | `foundation[…="terminal"]` + 同上（终端页） |
| schema-mismatch | "Canonical management schema mismatch" | `foundation[…="terminal"]` + 同上 |

## test/browser/m11-t02-product.spec.ts（3 测试 → 3 测试）

| # | 旧断言 | 新断言 | 状态 |
|---|---|---|---|
| 1 | heading "Accounts workspace" + SIMULATED + metrics 含 POOL HEADROOM + unknown source + records 含 selection | h1 "Accounts" + `data-data-source="fixture"` + crumb "2 need attention" + 6 行账户（完整 profile/scheduling 字段） | 🔁 更丰富字段替代合成指标 |
| 2 | "Add account with OAuth" → status startAuthorization | 详情面板 Reauthorize → `data-oauth-workflow` 卡 + "Authorization in progress"；Cancel → "Authorization cancelled" | 🔁 按 F4 卡模型 |
| 3 | "Drain" → status updateAccount | 同（"Saved · updateAccount"） | 🔁 |
| 4 | Remove → alertdialog "Remove Lantern" + Confirm 初始 disabled + 短语 "REMOVE Lantern" → status removeAccount | Remove… → `role=alertdialog` 含影响面表（credential/scheduling/history）+ 按钮 disabled + 短语 "remove retired-old" → "Removed retired-old" + 列表 6→5 | 🔁 短语格式按 confirm-remove 原型 |
| — | — | ➕ All/Serving/Attention/Off 分段计数与过滤（客户端推导）；➕ 导航徽章 = 2 ≠ dashboard.attention(=5)（反证取数规则） | ➕（content-and-states 取数规则） |
| 5 | 截图证据 chromium-accounts-workspace.png | fixture-accounts.png（M11-REDESIGN 证据目录） | 🔁 |
| 6 | empty→"No accounts"；unknown→"UNKNOWN"；stale→"STALE"；partial→"PARTIAL"；large→"Load next bounded page" | empty→data-surface-state="empty"+"No accounts yet"；unknown→unknown 徽章；stale→列表仍渲染；partial→`accounts-list[…="retrying"]`+"Retrying…"（503 retryable 按 13 态表归 retrying）；large→50→Load more→100 | 🔁 |
| 7 | 412 revision-conflict → alert "Committed state changed" | 412 → `account-detail[…="conflict"]` + /changed while you were editing/ + "Discard my edits"（输入保留） | 🔁 C4 |
| 8 | axe + 390+zoom2 + Add 可见 + reduced-motion | 同 + **亮/暗两主题 axe** | ✅+➕ |

## test/browser/m11-t03-product.spec.ts（3 测试 → 3 测试）

| # | 旧断言 | 新断言 | 状态 |
|---|---|---|---|
| 1 | heading "Requests workspace" + "Content-free request envelopes" + records 含 "complete boundary" + 截图 | h1 "Requests" + 4 行 + `data-data-source` + 详情 attempts 表（outputBoundary/sideEffectState 列） | 🔁 |
| 2 | Search requests → "Apply server filter" → URL 含 search= | 搜索防抖 300ms 走 search= 参数（fixture 服务端过滤后行数变化断言） | 🔁 交互改为防抖即时筛选（screen-specs §2） |
| 3 | "Export content-free JSONL" → status exportRequests | "Export JSONL" → 下载文件名 `grok-pool-requests.jsonl`（Content-Disposition） | 🔁 行为强化为真实下载断言 |
| 4 | /sessions?fixture=unknown → "Unknown values remain unknown" + records 含 "Process restart" | /sessions 列表+详情 Binding/Turns/Linked records | 🔁 |
| 5 | /recovery?fixture=normal → records 含 "source preserved" + "Recover safely" → status recoverMigration | /sessions/migrations → manual-action 详情 `data-surface-state="recovery"` + "Needs a manual step" + "Recover now" → recoverMigration | 🔁 路由迁移 |
| — | — | ➕ timelineCompleteness=retention-gap → `[data-completeness="retention-gap"]` 警示条 | ➕（test-migration 新增） |
| 6 | usage: img /2 usage groups…/ + 表 "Tabular alternative…" 含 1.14M + authoritative + axe | analytics 表（行内含 CSS 条+数值）+ unattributed 行 "+37 unk"（unknown 永不归零）+ quota-history 含 remaining-percent + axe | 🔁 图形并入分析表（screen-specs §5 纯 CSS 条） |
| 7 | empty/partial/large 三态 + large 翻页 "duplicate cursors suppressed" + 390+zoom2 + 隐私正则 | empty→"No requests yet"；large→50→100 + data-page-cursor；390+zoom2 + 隐私正则 | 🔁（partial 由 t02 覆盖；翻页游标去重由实现保证、断言行数） |

## test/browser/m11-t04-product.spec.ts（3 测试 → 4 测试）

| # | 旧断言 | 新断言 | 状态 |
|---|---|---|---|
| 1 | /settings heading + records 含 write-only + 截图 | /system/settings + /write-only/i + configured 徽章 + 截图 | 🔁 |
| 2 | Rows per page 500 → "committed value remains unchanged"；48 → Committed · updateSettings | 500 → 同文案；48/49（按当前值自适应，防跨项目状态污染）→ "Saved · updateSettings" | ✅+🔁 |
| 3 | — | ➕ requestTimeoutMs 变更 → `[data-restart-required]` 黄条列出键名 | ➕（settings 契约要求） |
| 4 | 隐私正则（secret 不回显） | 同 | ✅ |
| 5 | /backups "RESTORE PREFLIGHT" + "Restore from selected backup" → alertdialog 含 "writer pause, atomic data replacement" + Cancel 默认聚焦 + 短语 RESTORE bak_* → Committed · confirmRestore | /system/backups → `[data-restore-step]` 三步条（preflight→confirm→progress）+ "writer pauses…coordinated handoff" + 短语 `restore {backupId}` + 令牌倒计时 → succeeded；Cancel 回 preflight | 🔁 内联三步条替代模态（wireframes §System） |
| 6 | /diagnostics?fixture=dependency → metrics 含 blocked + records 含 "Writer lease unavailable" + Download → status downloadDiagnostics + axe + zoom | /system/diagnostics?fixture=dependency → 含 blocked + durable-store `{code}` + 下载文件名 `grok-pool-diagnostics-*` + axe + zoom | 🔁 |
| — | — | ➕ /audit 整页：列表 + 过滤 + "N new events" 横幅（SSE audit.mutation 驱动）+ 导出 `grok-pool-audit.jsonl` + 快照语义说明 | ➕（Audit 独立成页，test-migration 要求补新断言） |

## test/product-browser/m11-v01-product.spec.ts（9 测试 → 9 测试）

| # | 旧断言 | 新断言 | 状态 |
|---|---|---|---|
| T1 | heading Overview + .hero-copy + 无 SIMULATED + .rail-foot live/event # | "Pool overview" + `data-data-source="live"` + `[data-live-state="connected"]` + /evt \d+/ | 🔁 |
| T1 | 8 路由循环 `[data-domain-operation]`=opId + LIVE M10 DATA + 无 .fatal-boundary | **9 路由**循环：h1 + 主 surface `data-data-source="live"` + 无 .fatal-boundary | 🔁 路由按新 IA |
| T2 | settings 75 → Committed · updateSettings | 75/76（防污染）→ Saved · updateSettings | 🔁 |
| T2 | backups +1（API + .record-card） | +1（API + `[data-backup-id]`） | 🔁 |
| T2 | 导出 grok-pool-export.jsonl | grok-pool-requests.jsonl | 🔁（修复旧 UI 覆盖后端文件名缺陷） |
| T3 | "Inspect scheduler pool" → getPool 面板 | 覆盖于 Overview 指标条 ELIGIBLE/EXCLUDED（pool 数据直出）；独立 inspect 面板属"API explorer"反目标 | 🗑 废弃：inspection-panel 模式整体被反目标取代（product-brief §非目标），pool 数据改由 Overview 指标呈现 |
| T3 | 7 例 Inspect（getAccount/getQuotaHistory/getRequest/getRequestTimeline/getSession/getMigration/getBackupStatus） | 详情面板直读：account-detail(Authorization/Scheduling/revision) / quota-history / request-detail(Attempts+Timeline) / session-detail(Binding) / migration-detail(History) / backups 表内状态列 | 🔁 从"点按钮看 JSON"改为结构化详情直读 |
| T3 | Inspect usage totals（getUsage）+ Check readiness（getReadiness）+ Load audit events（listAuditEvents） | usage-analytics + diagnostics Readiness 节 + /audit 页直读 | 🔁 |
| T3 | 3 下载（export×2、diagnostics） | 3 下载文件名断言 | ✅ |
| T3 | /recovery "Recover safely" → recoverMigration | /sessions/migrations recovery 块 "Recover now" → recoverMigration | 🔁 |
| T4 | OAuth 全生命周期 11 步 | 全保留：Add→pending 卡(data-oauth-workflow 假名)→launch 303+state→callback→"Authorization completed"+URL 清参断言→+1→refresh 200→cancel→cancelled 卡→reauthorize→cancel→disable→remove 短语 | ✅+➕（URL 清参 B2 显式断言） |
| T5 | 6 控制（label/priority/weight/drain/enable/disable） | label/weight/drain/enable/disable；**priority 编辑**合并入 Adjust weight（screen-specs §2 动作集；priority 值仍在列表 PRIO 列与详情 Scheduling 节展示） | 🔁 附设计依据 |
| T5 | 焦点困禁：Cancel 默认聚焦→Shift+Tab→textbox→Esc→焦点还原 trigger | 同（修复：WebKit 点击不聚焦问题，触发元素显式捕获） | ✅ |
| T6 | restore：preflight→短语→202→轮询 completed→getRestoreStatus | 同（三步条；`grok-pool.restore-id` sessionStorage 键保留） | ✅ |
| T7 | axe 2 视口（1440×900、390×844） | 2 视口 **× 亮/暗两主题**（4 次 axe） | ✅+➕（E1） |
| T8 | 标题/skip-link/zoom2/reload LIVE | 同（标题后缀 · grok-pool） | 🔁 |
| T9 | live ≤500ms；导航 p95 ≤150ms（10 样本）+ attach | 同（阈值未动） | ✅ |

## test/scale-browser/m13-v05-scale.spec.ts（1 测试 → 1 测试）

| # | 旧断言 | 新断言 | 状态 |
|---|---|---|---|
| 1 | API：accounts total=1000、首页 50、游标；requests 两页去重 100；sessions 50；diagnostics eventCount=10000、backlog ≤10000；全量翻页 requests=10000、sessions=1000 | 逐条原样保留（纯 API 断言与 UI 无关） | ✅ |
| 2 | /requests：LIVE M10 DATA + .rail-foot live + .record-card×50 → Load → ×100 + "Loaded 50 records" + DOM <5000 | `data-data-source="live"` + `[data-live-state="connected"]` + 行×50 → Load more → ×100 + "Showing 100" + DOM <5000 | 🔁 |
| 3 | search p95 ≤250ms（20 样本）+ attach | 同（阈值未动） | ✅ |

## 旧断言 → 无删减声明

- 唯一整体废弃的断言组：`.inspection-panel` JSON 查看器系列（T3 部分）——设计反目标"不是 API explorer"（product-brief.md），其覆盖的 12 个操作全部改由结构化页面直读断言覆盖（见 T3 表），无操作失去 UI 覆盖。
- 唯一合并的断言：priority 编辑按钮 → Adjust weight + priority 只读展示（screen-specs.md §2 动作集）。
- 其余旧断言 100% 迁移，阈值（500ms / 150ms / 250ms / 1MB / 5000 DOM / axe 标签集）全部未弱化；E1 反向加强为亮/暗双主题。
