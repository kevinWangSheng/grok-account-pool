# codex-lb 对齐第二轮(R2)— Orchestrator Handoff

Date: 2026-07-24(session 2 已更新)。来源:owner 在真实池(`.local/grok-pool`,schema v6)上做了一次
L5 walkthrough,对照 codex-lb(开源项目,本地源码 `/Users/shenghuikevin/dev/AI/codex-lb`)判定当前产品
对标不完整。本文件是给新 orchestrator 会话的完整交接;按本仓库正常流程走:**规划(task 文档)→
readiness 验证 → 执行 → 测试/证据**,不要跳过评审门。批间给 owner 看效果。

## 1. 当前基线(已验证事实,session 2 更新)

- 本地 `main` 领先 `origin/main` 多个 commit(以 `git rev-list --count origin/main..main` 为准,
  均未 push;push 决策仍在 R2 之外)。`cd07ca2` = R2 批 1 全部代码+文档。工作区干净。
- 门禁(2026-07-24 批 1 后全绿):Node 400/400;fixture 98 passed;product 20/20;
  journeys e2e 22/22(Chromium+WebKit);tsc/vite build/CSP/evidence-check 干净;契约 49 操作。
- **既有失败(非 R2 引入,基线复现验证过,owner 决定记录在案、后续执行时修,不混进 R2)**:
  `test/browser/m12-operations.spec.ts` 6 个失败(升级/回滚确认门元素找不到);
  webkit product settings-toast 偶发 flake(单跑必过)。
- 任务台账:`docs/wiki/PROGRESS.md`("R2 batch 1 … executed" 段 + 任务表)。
- 生产服务可能在运行(`npm run start`,management/UI http://127.0.0.1:4790,model 4789)。
  真实池已迁 v6;回滚备份在 `.local/grok-pool-backups/pre-migration-v5-…`。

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

1. **批 1 缺陷批 — executed,owner 已批准,已 commit `cd07ca2`**。挂 M10-T06/M11-T06 的
   "R2 batch 1 result update" 章节(含 Plan 列与 tier 回落两个 addendum)。要点:请求列表/详情 DTO
   补 account{pseudonym,label,plan,planQuality}/model/五类 tokens/durationMs/attemptCount/
   failureClass(`request_operational_facts` LEFT JOIN + 索引覆盖子查询,无 N+1);共享组件
   `web/src/components/request-logs.tsx`(RequestStateChip 迁入,DashboardV3 re-export);
   export JSONL 剥离 label。owner 决策:固定最新在前不做列排序;邮箱经 label 通道 + privacy-blur。
2. **批 2 Dashboard 改版 — ready,owner 已批准开工,尚未开工**。M10-T05 + M11-T05,两任务文档的
   "R2 parity addendum (2026-07-24)" 已写死全部决策:单 snapshot 端点(projections 为带
   prerequisites 的 section)、默认 timeframe 7d、无 cost trend、$ 卡换 Credits 卡、环形图按观测
   periodKind、错误率 Δ 徽标坏方向显红(有意偏离 codex-lb 的纯符号着色)、warm-up/reset-credits
   排除。附带小 M08-T03 result-update:token 数据并进 `aggregateWindow` 的 bucket(源行已有列)。
   codex-lb Dashboard 页字段级审计报告在 session 2 对话内未落盘;关键结论已固化进两份任务文档,
   需要更多细节时对本地 codex-lb 仓重跑 Explore 审计(便宜)。
   执行顺序:M08 result-update → M10-T05(契约走 `scripts/generate-management-contract.mjs` 源头
   + `npm run management:generate`)→ M11-T05。
3. **批 3 Account 详情用量面 — 未规划**。缺 codex-lb Account 详情页字段级审计(session 2 的审计
   agent 被中断,需重跑;要点:Usage 卡/7-DAY TREND/TOKEN STATUS/Routing 下拉/操作条,排除
   proxy-pool binding 与 Trusted Access)。形态:与 M11-T06 控制面合并;trend 用 M07 quotaHistory。
4. **批 4 Usage Report — 未规划**。M10-T07/M11-T07 draft;后端 M08-T04 已 executed。缺 codex-lb
   Cost Report 页字段级审计(同样需重跑);TTFT/UA 两个前提的取舍见 §3。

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

## 7. R2 之外仍开放的项(不要混进本轮)

M13-V06/V07 验收、M11-V01/M13-V05 人工视觉+读屏门、M07-E02/V02 证据事故、M08-T05/M13-T05/T06、
M10-T08/T09、M11-T08/T09、M12 全阶段、m12-operations.spec 6 个既有失败 + webkit settings-toast
flake 的修复、全部本地未 push commit 的 push 决策。

另注(owner 2026-07-24 确认):R2 的字段级审计只覆盖了 owner 截图的页面(Dashboard、Account 详情、
Cost Report、Request Logs)。codex-lb 其余导航面(账户管理页、自动化、API、设置、全局状态条等)
在 `CODEXLB_FULL_PRODUCT_PARITY.md` 有粗粒度映射但**未做 R2 级字段审计**,不得声称已对齐;
留待 R2 四批完成后的后续轮次,先审计再规划。
