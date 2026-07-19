# M11 重设计实现 — 验收证据包（A–E 组自验）

> 实现 = 按 `docs/wiki/modules/M11-web-management-ui/redesign/` 已批准方案包（方向 C — Instrument，亮/暗双主题）。
> 日期：2026-07-18。F 组人工门禁留给产品责任人执行（本文档提供其全部输入）。

## 自动化结果总览

| 套件 | 命令 | 结果 |
|---|---|---|
| Node 单元/集成 | `npm test` | **269/269 通过** |
| Web typecheck | `npx tsc --noEmit` | **0 错误** |
| Fixture 浏览器套件（状态矩阵/A11y） | `npx playwright test`（chromium-desktop + webkit-independent） | **48/48 通过** |
| 产品装配套件（真实 M10 后端） | `npx playwright test --config=playwright.product.config.ts`（chromium + webkit） | **18/18 通过** |
| 规模套件（1k 账户 / 10k 请求） | `npx playwright test --config=playwright.scale.config.ts` | **1/1 通过** |

## A 组 功能与契约

- **A1** 数据仅经 45 个 M10 操作：`web/src/api.ts` 全部读取经 `web/src/generated/management-client.ts`（未改动生成物）；展示字段全部取自 `available-data.md` 普查集（账户 profile/scheduling、attempt outputBoundary/sideEffectState、timelineCompleteness、analytics known/unknown 计数、quota/history、settings 4 键、backup/restore 结构、health deps `{code,status}`）。
- **A2** M11-R01–R14：产品装配套件 18/18（见 T1–T9 断言）。
- **A3** 断言迁移：[`../redesign/test-migration-mapping.md`](../redesign/test-migration-mapping.md) —— 逐条映射 3 套旧套件全部断言；唯一废弃组（`.inspection-panel` JSON 查看器）与唯一合并项（priority 编辑）均附设计依据。
- **A4** 三处契约/实现不一致按实测实现：SSE 帧 `resource.{kind,eventId,correlation,accountPseudonym,data}`（无契约声明的 resource 内容）；health deps 仅 `{code,status:'degraded'}`（UI 只渲染 code + degraded 徽章）；账户 quota 为单个 SourceQuality（明细跳 /usage?account= 的 quota history）。

## B 组 隐私（全 S1）

- **B1** 套件内隐私扫描（body 正则 `Bearer|refresh[_-]?token|oauth[_-]?state|/Users/|prompt|response body`）全部零命中；storage 断言 `localStorage.length===0 && sessionStorage.length===0`（未交互主题/restore 时）。
- **B2** OAuth code/state 即用即弃：callback 进入即 `history.replaceState` 清参（产品套件 T4 显式断言 `page.url()` 不含 code=/state=）。
- **B3** 全程假名：账户 `acct-<16hex>`、OAuth 工作流 `oauth-<24hex>`（产品套件 T4 正则断言）；DOM 无真实 ID。

## C 组 状态诚实性

- **C1** 13 态 × 12 fixture 矩阵全实现：`data-surface-state` 锚点逐格断言（见映射表 12 态矩阵）。
- **C2** unknown 永不渲染为 0/健康：`?fixture=unknown` 下 `[data-quality="unknown"]` 文本恰为 "unknown"；真实后端 null 值（REQ/HR、Sessions）同样呈现 unknown（见 `assembled-overview.png`）。
- **C3** empty ≠ disconnected：见 `state-empty-*.png`（👋 + "No accounts yet" + Add 动作）与 `state-disconnected-*.png`（📡 + "Can't reach the pool service" + "accounts are unaffected"），组件与文案均不同。
- **C4** conflict 保留输入：fixture 412 注入测试断言 conflict 块 + "Discard my edits" 并存，输入不丢。

## D 组 性能与规模

实测（`perf-and-assets.json`）：

| 指标 | 阈值 | 实测 | 结果 |
|---|---|---|---|
| 首个 live 事件可见 | ≤ 500 ms | **46 ms**（热）/ 产品套件 T9 同步断言 | ✅ |
| 缓存路由导航 p95 | ≤ 150 ms | **5.8 ms**（10 样本，响应完成→渲染，API 时间排除） | ✅ |
| 0/1/2/10/100 账户布局 | 成立 | fixture 0–6、产品 1–2、large 100（2×50 游标页） | ✅ |
| 1k 账户/10k 请求 DOM 有界 | 游标分页 + DOM < 5000 | 100 行 = 2 页 × limit 50；DOM 实测 < 5000（规模套件断言） | ✅ |
| API search p95（规模） | ≤ 250 ms | 规模套件断言通过 | ✅ |
| 压缩资产 | ~65KB 量级 | **96.6 KB**（react 59.0 + 应用 33.5 + css 4.2） | ⚠️ 超出说明 |

**D4 说明**：超出 ~50% 全部来自功能面扩大（8 路由 13 页面组件、13 态组件库、逐资源容忍解析器）。react-dom 占 59 KB 不变；应用码 33.5 KB gz。无图表库/图标库/外部字体，仍是同量级单页应用。如需回到 65KB，可砍：状态文案模板压缩、解析器合并（预计省 6–9 KB），但会牺牲可读性——留待 F 组决定。

## E 组 无障碍与响应式

- **E1** axe `wcag2a/2aa/21aa/22aa`：Overview（含 wcag21a 5 标签）、Accounts、Requests、Usage、Diagnostics × 1440×900 与 390×844 × **亮/暗两主题** —— 全部零违规（含修复：滚动容器键盘可达 `.table-scroll/.log[tabindex]`、WebKit 焦点还原）。
- **E2** 键盘：skip-link→#main；模态 focus trap + Esc + 焦点还原（双浏览器断言）；R 键快照刷新（输入框内失效）。
- **E3** 390×844 与 200% 缩放：顶栏折两行，live/◐/+Add account 始终可见（fixture + 产品套件断言）；无页面级横向滚动（表格在自身容器滚动，body `overflow-x: clip`）。
- **E4** reduced-motion：套件断言媒体查询生效 + shimmer 停止（CSS `@media (prefers-reduced-motion: reduce)`）。
- **E5** 状态不只靠颜色：全部徽章带文字；CSS 条旁必有数值。

## 证据截图

| 文件 | 内容 |
|---|---|
| `overview-light.png` / `overview-dark.png` | Overview 双主题（对齐 visual-baselines/direction-c-instrument） |
| `accounts-light.png` / `accounts-dark.png` | Accounts 工作区双主题 |
| `account-attention-light.png` / `-dark.png` | "Why it isn't serving" + Reauthorize 主动作 |
| `confirm-remove-light.png` / `-dark.png` | 破坏性确认模态（影响面表 + 短语确认 + 焦点困禁） |
| `requests-*.png` `migrations-*.png` `usage-*.png` `audit-*.png` `settings-*.png` | 其余页面双主题 |
| `state-empty-*.png` `state-disconnected-*.png` | empty vs disconnected 区分 |
| `accounts-narrow-light.png` | 390 视口顶栏两行、控件全可见 |
| `assembled-overview.png` `assembled-accounts-narrow.png` | 真实 M10 后端装配截图 |
| `fixture-accounts.png` `fixture-requests.png` `fixture-settings.png` | 套件内自动截图 |

## F 组人工门禁输入（留给用户）

- F1：Overview 单屏 = READY 徽章 → 6 格指标条 → 账户表 EXCLUSION REASON 列 → 事件流（见 overview-*.png）。
- F2：全部主文案为 operator 用语；API 术语仅 provenance 等宽小字（snapshot id、operationId、枚举 title）。
- F3：双主题截图对（上表）——成对 tokens，无"翻译"主题。
- F4：与 `redesign/visual-baselines/` 逐屏对比：布局/tokens/密度一致；数据值差异来自真实 fixture/后端数据（基线为插画值）。
- F5：读屏走查：真 table 语义 + caption、徽章文字、live region（role=status 通知/横幅）、skip-link。

## 实现期后端小改动记录（方案包批准范围）

1. `src/management/web-assets.mjs`：CSP `script-src` 增加构建期主题引导脚本的 sha256 白名单（从 `dist/web/index.html` 实算，失配则 fail-closed 不加白名单）。选择机制 = visual-foundation.md 选项（a）"构建期内联 + CSP sha256"，主题跨刷新持久。
2. `scripts/phase3-fixture-server.mjs`：测试夹具扩展为全 45 操作 + 全 fixture 状态（测试基础设施，非产品代码）；共享 `webContentSecurityPolicy()`。
3. `web/`：协议层保留复用（generated client、protection token/If-Match/幂等键/Actor 四头、LiveCoordinator SSE 状态机、LRU+TTL 快照缓存、stateForError、reconcileMutation）；UI 层全部重写。
