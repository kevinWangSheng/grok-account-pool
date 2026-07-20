# REDESIGN_V3 — 对标 codex-lb 的 Web UI 重设计方案

- 状态:**proposal,待 owner 批准**(2026-07-19)
- 范围状态:**信息架构与产品范围部分已由
  [CODEXLB_FULL_PRODUCT_PARITY.md](CODEXLB_FULL_PRODUCT_PARITY.md) 取代**。本文仅保留为 2026-07-19
  的视觉/技术实现历史记录；其中 5-pill、Usage 一级导航和“不采用 i18n”等决定不再是当前执行依据。
- 立场:以 `/Users/shenghuikevin/dev/AI/codex-lb/frontend` 的界面为对标样板重建 UI。
  **旧设计规范一律不构成约束**:Direction C「Instrument」方案包已从仓库删除(git 历史可查),
  REDESIGN_V2 及 PRODUCT_DESIGN 仅作历史记录,其规则、流程、验收仪式对本方案无效力。
- 本方案唯一的硬边界是**真实存在的东西**:
  - 后端 API 契约 `contracts/management-v1.openapi.json`(45 个操作)——数据只能来自这里。
  - 服务端静态资产的严格 CSP(`src/management/web-assets.mjs`,禁内联/外链)——除非我们主动改它。
  - 数据事实:无金额/成本数据(订阅制,只有 token 计数)、请求 content-free、账户 pseudonym 化。

## 1. 对标要素清单(取自 codex-lb 实测)

| 要素 | codex-lb 做法(文件依据) | 本项目采用 |
|---|---|---|
| 样式体系 | Tailwind CSS v4 `@theme inline` + OKLCH tokens(`frontend/src/index.css`) | 采用 |
| 组件库 | shadcn/ui(new-york,neutral,CSS 变量)+ Radix | 采用(仅复制用到的组件) |
| 图标 | lucide-react | 采用 |
| 图表 | recharts 3 懒加载(sparkline / donut / area) | 采用,CSP 见 §6 |
| 字体 | 自托管 Geist Sans + JetBrains Mono | 采用(自托管) |
| 布局 | sticky 毛玻璃顶栏 + 胶囊 pill 导航 + 固定底部状态栏,主内容 `max-w-[1500px]` | 采用 |
| 状态 badge | outline badge:`bg-{c}/15 + border-{c}/20 + 彩字 + 前置圆点`,6 色 | 采用,映射见 §4 |
| 配额条 | 剩余 % 阈值着色:≥70 emerald / ≥30 amber / else red,轨道同色 `/15` | 采用,数据映射见 §5 |
| 账户视图 | Dashboard 卡片/列表双视图切换;Accounts 页左列表右详情双栏,URL `?selected=` | 采用 |
| 请求日志 | 宽表 `table-fixed` + 彩色 badge + Dialog 详情 + 多维筛选 + Rows 页大小分页 | 采用 |
| 报表 | 面积图 + 分布环形图 + 每日明细表 + 环比卡片 | 采用(token 口径,见 §5) |
| 主题 | light / dark(纯黑)/ auto,localStorage | 采用,沿用 `grok-pool.theme` key |
| 数据刷新 | React Query 30/60s 轮询 | 不引入;沿用现有 SSE + 快照缓存(§6) |
| 隐私模式 | eye 切换,`privacy-blur` | 采用(模糊 label) |
| i18n | i18next 中英双语 | 历史决定；当前范围见完整产品 parity 的 localization 条目 |

## 2. 信息架构

顶栏 pill 导航 5 项(替代现在的 3-tab):

1. **Dashboard** `/` — KPI 卡片行(Serving、Req/hr+错误率、Tokens/24h、Sessions,可行时带
   sparkline)+ 账户健康卡片区(卡片/列表切换)+ Recent requests(最近 20)+ 事件流。
2. **Accounts** `/accounts` — 双栏:左 AccountList(排序、搜索、状态过滤、`?selected=`),
   右 AccountDetail(Authorization / Plan & capabilities / Scheduling / why-not-serving
   解释块 / 操作按钮组:Reauthorize、Refresh、Rename、Weight、Drain、Disable、Remove)。
3. **Activity** `/activity/{requests|sessions}` — Requests 宽表 + Dialog 详情(Attempts +
   Timeline);Sessions/migrations 套新表格与 badge。
4. **Usage** — 升为一级页:Tokens by Day 面积图、Model 分布环形图、每日明细表、
   时间区间(24h/7d/自定义);Quota history 并入。
5. **System** `/system/{settings|backups|diagnostics}` — 结构不变,换新组件。

底部 StatusBar:Last sync(SSE live 绿点)、契约版本、池子一句话概况、Audit log 入口
(Audit 从主导航降级)。旧路由做客户端重定向,不留白页。

## 3. 视觉基础

移植 codex-lb 的 token 结构:OKLCH 色、`--radius: 0.375rem`、shadow-xs/sm/md、chart-1..5;
dark 主题纯黑底 + `oklch(0.145)` 卡片;数字 `tabular-nums` + mono;label
`uppercase tracking-wider text-muted-foreground`;卡片 `rounded-xl border bg-card` +
hover 上浮;动效带 `prefers-reduced-motion` 降级。主色默认沿用 codex-lb 蓝紫,原型阶段可调。

## 4. 状态映射(账户状态 → 6 色 badge)

| 本项目状态 | badge |
|---|---|
| serving / eligible | active → emerald |
| drain(ing) | paused → amber |
| cooldown / rate-limited | limited → orange |
| capacity exhausted | exceeded → red |
| authorization expired / 需重授权 | reauth → sky |
| disabled / removed | deactivated → zinc |

具体枚举值实现时对照 `contracts/management-v1.openapi.json` 与 `web/src/types.ts` 核对。

## 5. 数据差异(相对 codex-lb)

- **无成本数据**:Cost 列 / Cost by Day / Cost Report 全部改 token 口径(in/out/cached),
  不定价不估算。
- **请求 content-free**:`RequestItem` 只有 id/turnId/routeClass/state/receivedAt。
  请求表列:Time / Route class / State / Attempts 概要 / Account / Details。
  codex-lb 的 Model、API Key、Client IP、UA 列无数据来源,不做;per-model token 分布
  (`getUsageAnalytics`)放 Usage 页。
- **无百分比配额**:只有 `capacity.capacityClass` + quality/freshness + `resetAt`。
  配额条改为容量等级色条 + reset 倒计时;unknown 显式展示,不伪造百分比。
- **sparkline / 时间分桶(已确认,2026-07-19)**:`getUsageAnalytics` 仅支持
  groupBy account/model/session(`src/accounting/query-service.mjs:180`),无服务端时间分桶。
  Usage 页的 Tokens by Day/Bucket 面积图通过**按桶多次窗口查询**实现
  (24h→8×3h、7d→7×1d,服务端聚合,不做客户端估算;无界窗口显式不出图)。
  KPI 卡 sparkline 不做(每卡再乘 N 次查询不值)。

## 6. 技术栈变更与风险

新增:`tailwindcss@4 + @tailwindcss/vite`、所需 Radix 包、`lucide-react`、`recharts`、
`clsx + tailwind-merge + class-variance-authority`、`date-fns`。
不引入:react-router(手写路由够用)、react-query、zustand、i18next、react-hook-form。

数据层建议(非规则):`web/src/api.ts` + generated client + SSE LiveCoordinator 已能跑通
45 个操作,直接复用最省事;若新 UI 需要不同的数据形状,允许改写或包一层 hooks。

**CSP(spike 已验证,2026-07-19)**:recharts 3.9 在现有严格 CSP
(`style-src 'self'`,无 unsafe-inline)下**完全可用**——React 通过 CSSOM 写样式,
不触发 style-src;面积图、环形图、hover Tooltip 双主题实测 0 违例
(`securitypolicyviolation` 监听 + Playwright 冒烟)。**图表方案定为 recharts,
CSP 不放宽,(a)/(b) 均不需要**。产物基线:主 bundle gzip ≈96KB(react 60.8 + index 35.5),
recharts 独立懒加载 chunk gzip 104.5KB,均低于 300KB 阈值。

## 7. 测试

验证与测试规划见 `REDESIGN_V3_TEST_PLAN.md`(L1 构建/CSP 合规 → L2 功能 e2e →
L3 截图基线 → L4 axe 无障碍 → L5 人工 walkthrough,与 §8 实施切分逐步对齐)。
现有旧断言按新 UI 重写,旧截图基线作废。

## 8. 实施切分(建议)

1. Spike:Tailwind v4 + shadcn 接入 Vite;recharts CSP 验证。
2. 布局壳:pill 导航 + StatusBar + 主题迁移。
3. Accounts 双栏 + badge/容量条组件。
4. Dashboard。5. Activity。6. Usage。7. System。8. 测试与截图基线重建。
