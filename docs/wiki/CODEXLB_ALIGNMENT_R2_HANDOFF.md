# codex-lb 对齐第二轮(R2)— Orchestrator Handoff

Date: 2026-07-24(session 3 已更新:批 2/批 3 执行完毕)。来源:owner 在真实池(`.local/grok-pool`,
schema v6)上做的 L5 walkthrough,对照 codex-lb(开源项目,本地源码 `/Users/shenghuikevin/dev/AI/codex-lb`)。
本文件是给新 orchestrator 会话的完整交接;按本仓库正常流程走:**规划(task 文档)→ readiness 验证 →
执行 → 测试/证据**,不要跳过评审门。批间给 owner 看效果。**当前状态:批 1/2/3 全部 executed 且
owner 已在真实池实机验收;只剩批 4(Usage Report)未规划。**

## 1. 当前基线(已验证事实,session 3 更新)

- 本地 `main` 领先 `origin/main` 多个 commit,均未 push(push 决策仍在 R2 之外)。工作区干净。
  关键 commit:`cd07ca2` 批 1;`8e5aa48` 批 2;`b2d6ba0` 批 3(+密度放大+periodKind-null 修复);
  `62068db` 图表动效+质感柔化(owner 反馈)。
- 门禁(2026-07-24 批 3 后全绿):Node 405/405;fixture 106 passed;product 20/20;
  journeys e2e 24/24(含新 J11,Chromium+WebKit);tsc/vite build/CSP/evidence-check 干净;
  契约 49 操作 registry/client 同步。
- **既有失败(非 R2 引入,记录在案、不混 R2)**:`test/browser/m12-operations.spec.ts` 6 个失败;
  webkit product settings-toast 偶发 flake(单跑必过,本轮全量甚至直接通过)。
- 任务台账:`docs/wiki/PROGRESS.md`(R2 batch 1/2/3 三段 + 任务表)。
- 生产服务在运行(`npm run start`,management/UI http://127.0.0.1:4790,model 4789),
  已跑批 3+动效后的构建;owner 已实机验收 dashboard 与账户详情。真实池 schema v6;
  回滚备份在 `.local/grok-pool-backups/pre-migration-v5-…`。quota 采集 15 分钟一轮持续累积中
  (账户详情 7 天趋势图数据会随时间自然长满)。

## 2. Owner 判定的问题(R2 需求来源,原文保留)

Owner 给了 4 张 codex-lb 截图(细节以 codex-lb 本地源码为准;已有调研:
`CODEXLB_GROK_DASHBOARD_RESEARCH_REPORT.md`):

1. **Request 日志字段不合格**:行缺 account(邮箱)、model、tokens(含 cached)、耗时等列。→ 批 1 已修。
2. **Request 排序有问题**。→ 批 1 已修(真凶:Dashboard 调用漏传 `sort=-receivedAt`;审计确认
   codex-lb 本就是服务端固定最新在前、列不可点排序,owner 决策对齐原版)。
3. **Dashboard 的 Event stream 无意义**,codex-lb 对应位置是 Request Logs 表。→ 批 1 已替换。
4. **Dashboard 整体不像 codex-lb**:5 张 KPI 卡带 sparkline;credits 环形图 + pace 卡;
   ACCOUNTS 卡片网格;底部 REQUEST LOGS;底部状态条。→ 批 2。
5. **Account 详情要有用量面**:Usage 卡、7-DAY TREND、TOKEN STATUS、Routing 下拉、底部操作条。
   codex-lb 的 proxy-pool 绑定、Trusted Access 属排除项(CODEXLB_FULL_PRODUCT_PARITY.md)。→ 批 3。
6. **Cost Report 报表页**:预设+自定义区间、三 KPI 卡带环比、四张分日图、两个分布环形图、
   Daily Breakdown 表 + CSV。→ 批 4(做成 Usage Report)。

## 3. 数据边界(session 2 已验证/更新,规划时写进任务文档,不可伪造)

- **Grok 无 USD 成本源** → "Cost Report" 做成 **Usage Report**;$ 卡换 tokens/credits。
- **quota 采集已工作**(M07-T03,自 07-24 07:50 起每 15 分钟一轮,source =
  grok-cli-oauth.billing / billing-credits / user-subscription):真实池两账户
  **GrokPro(monthly limit 15000, used 8)、SuperGrokLite(5000, used 29)**,数值 authoritative、
  单位 provider-raw-unknown;`used-percent` 为 derived。周期观测为 **monthly**——环形图按观测
  periodKind 渲染,不硬套 5h/weekly。投影"同账户 ≥2 有序观测"前提已满足。
- **plan 回落链已实现**(批 1 addendum):id-token plan_class →
  `store.latestQuotaLabel(accountId,'provider.subscription.tier')`;x.ai id-token 不带 plan 声明,
  真实池靠 tier 观测显示 GrokPro/SuperGrokLite。
- **账户等价建议**:允许,但只能用观测推导的 tier→容量映射(标 derived);禁止硬编码容量表。
- **TTFT(首 token 时延):本地未采集**(全仓无 first_byte/first_token;事件目录只有
  headerNames/bytes/terminalEvents)。批 4 规划时二选一:M02 适配层补埋点(新观测,走流程),
  或显式不出 TTFT 图。Tokens-per-second 可用 tokens/duration_ms 近似(标 derived,与 codex-lb
  口径不同需写明),不得用总时长冒充 TTFT。
- **UserAgent 维度:请求级 UA 未持久化**。可选替代:protocol.* 事件 payload 里有
  `clientVersion {value,source:'wrapper-launch'}`(在 events 表,retention 有限,需接线);
  或首版砍掉该维度。

## 4. 四批执行顺序与状态(owner 已确认;session 2 更新)

1. **批 1 缺陷批 — executed,commit `cd07ca2`**。M10-T06/M11-T06 "R2 batch 1 result update"。
2. **批 2 Dashboard 改版 — executed,commit `8e5aa48`,owner 视觉已验收(基线已转正)**。
   M08-T03 result-update(bucket 级 tokens+averageLatencyMs,同源行)→ M10-T05(
   `GET /dashboard?timeframe=1d|7d|30d` 默认 7d,单 `grok-pool-dashboard-snapshot/v1` 契约;
   `store.readSnapshot` 改为可重入以在单快照内组合 M08+M07+账户读取;旧 usage/capacity 字段删除)
   → M11-T05(DashboardV3 codex-lb 布局:5 sparkline KPI 卡+Δ 徽标、Credits 卡、按观测 periodKind
   的环形图+pace 卡、账户网格 plan 徽标/用量条/排序、批 1 请求表、StatusBar 观测时间+版本;
   5s 轮询保留+30s snapshot refetch)。三份任务文档均有 "R2 batch 2 result update";证据在
   `M10-management-api/evidence/M10-T05` 与 `M11-web-management-ui/evidence/M11-T05`。
3. **批 3 Account 详情用量面 — executed,commit `b2d6ba0`(同日规划+执行,owner 四决策已记录)**。
   审计修正了预设:codex-lb 趋势图是**配额剩余%**(非请求量)、Token Status 是 **OAuth 凭证健康**
   (非 token 用量)→ 无需新后端查询;新增 `web/src/components/account-usage.tsx`(Usage 卡 /
   7 天剩余% 趋势(quotaHistory 分页拉取)/ Token status),并入 AccountsV3 详情面。owner 决策:
   credits 对替代 $、趋势诚实留空隙(不做 codex-lb 的 carry-forward 造数)、Routing 块不做、
   排除清单确认(auth export 因凭证出口永久排除)。同 commit:owner 反馈的全局密度放大、
   M10-T05 composer 修复(periodKind-null 窗口聚合,真实池 Credits 卡空缺陷)、getQuotaHistory
   契约补声明已实现的 Cursor/Limit 参数。详见 M11-T06 "R2 batch 3 addendum/result update"。
   后续 `62068db`:图表入场动画(700-800ms,`usePrefersReducedMotion` 门控)+ 渐变填充/圆角
   分段/轨道环等质感柔化(owner 两轮反馈)。
4. **批 4 Usage Report — 未规划,R2 仅剩此批**。M10-T07/M11-T07 draft;后端 M08-T04 已 executed。
   缺 codex-lb Cost Report 页字段级审计(对本地仓重跑 Explore 审计,参考批 3 的审计做法——
   批 3 审计一次就修正了两个关键预设,先审计再规划是硬前置);TTFT/UA 两个前提的取舍见 §3。

## 5. 门禁命令(每批必跑)

```text
npm run check && npm test                 # Node 全量(当前 400/400)
npm run web:typecheck && npm run web:build
npx playwright test                        # fixture(勿用 `| tail`,会吞失败清单)
npm run web:test:product
npm run web:test:e2e                       # 真实后端 journeys(当前 22/22)
npm run web:csp-check && npm run evidence:check
```

## 6. 已知坑(全部仍有效,新会话勿重踩)

- **Proxy + 类私有字段**:含 `#private` 的服务实例包 `new Proxy` 会破坏品牌检查(OAuth 回调曾全
  500)。包装须 `Reflect.get(target, prop, target)` + `.bind(target)`(样例:
  `src/runtime/application.mjs` quotaAwareOAuthService)。
- **schema 版本断言**:一律用 `currentSchemaVersion`,不写死数字。
- **后台测试输出**:不要 `cmd | tail -N`——管道掩盖退出码且截掉失败清单。
- **fixture 状态跨测试共享**:`v3-accounts.spec.ts` 删除测试必须排最后。
- **cooldown 自愈依赖 UI 轮询**(5s listAccounts 读时扫);改版不得去掉轮询。
- **WebKit 键盘语义**:macOS Tab 不落按钮,焦点圈 wrap 断言仅 Chromium。
- **契约变更**:走 `scripts/generate-management-contract.mjs` 源头 + `npm run management:generate`,
  勿手改生成文件。
- **`.writer.lock` 无陈旧持有者回收**:强杀后的服务器会留锁阻塞重启;删锁前先确认无进程持有
  (session 2 已两次实际踩到并按此处理)。
- **全量 playwright 会重写 evidence 截图**:跑完检查 `git status`,还原与本批无关的截图 churn,
  只保留本批涉及面的候选图。
- **fixture server 比真实 transport 宽松**:真实 transport 按 OpenAPI 契约拒绝未声明的 query 参数
  (批 3 的 getQuotaHistory limit/cursor 就是这样翻车的,fixture 全绿、真实后端 400)。给端点加
  参数必须同时声明进 `contracts/management-v1.openapi.json` 并 `npm run management:generate`。
- **真实池 billing 路由的 quota 窗口 periodKind 为 null**(供应商不带周期标签):任何按 periodKind
  分组/过滤的逻辑都必须把 null 当作"已观测但无标签"处理,不能当"未观测"排除(批 3 修过一次,
  有回归测试)。UI 标题回落为 "Observed window"。
- **图表动效规则**:所有动画必须过 `usePrefersReducedMotion()`(`web/src/lib/motion.ts`)+
  `motion-reduce:` CSS 守卫;动画纯表现层,不得插值造数。

## 7. R2 之外仍开放的项(不要混进本轮)

M13-V06/V07 验收、M11-V01/M13-V05 人工视觉+读屏门、M07-E02/V02 证据事故、M08-T05/M13-T05/T06、
M10-T08/T09、M11-T08/T09、M12 全阶段、m12-operations.spec 6 个既有失败 + webkit settings-toast
flake 的修复、全部本地未 push commit 的 push 决策。

另注(owner 2026-07-24 确认):R2 的字段级审计只覆盖了 owner 截图的页面(Dashboard、Account 详情、
Cost Report、Request Logs);其中 Dashboard/Account 详情/Request Logs 已执行并验收,Cost Report
的审计仍待批 4 前重跑。codex-lb 其余导航面(账户管理页、自动化、API、设置、全局状态条等)
在 `CODEXLB_FULL_PRODUCT_PARITY.md` 有粗粒度映射但**未做 R2 级字段审计**,不得声称已对齐;
留待 R2 四批完成后的后续轮次,先审计再规划。
