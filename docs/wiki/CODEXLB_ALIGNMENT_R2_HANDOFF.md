# codex-lb 对齐第二轮(R2)— Orchestrator Handoff

Date: 2026-07-24. 来源:owner 在真实池(`.local/grok-pool`,schema v6)上做了一次 L5 walkthrough,
对照 codex-lb(开源项目)的 Dashboard / Account 详情 / Cost Report 截图,判定当前产品对标不完整。
本文件是给新 orchestrator 会话的完整交接;按本仓库正常流程走:**规划(task 文档)→ readiness
验证 → 执行 → 测试/证据**,不要跳过评审门。

## 1. 当前基线(已验证事实)

- 本地 `main` 领先 `origin/main` 13 个 commit(未 push)。最近 7 个是 2026-07-24 的分批提交:
  `6be8ef0` storage schema v6 → `f83fc76` M04-T03 → `2098bb8` M07-T03 → `2be091d` M08-T03/T04 →
  `d56b773` M10-T06 → `9ec3d2e` M11-T06 → `4d239da` docs。工作区干净。
- 门禁(2026-07-24 全绿):Node 400/400;fixture 98;accounts spec 31/31;product 20/20;
  journeys e2e 22/22(Chromium+WebKit);tsc/vite build/CSP/evidence-check 干净;契约 49 操作。
- 任务台账:`docs/wiki/PROGRESS.md`(Last updated 2026-07-24)。M07-T03/M08-T04/M11-T06 均
  task-level `executed`,待 M13-V06/V07;M10-T05/M11-T05/M10-T07/M11-T07 为 **draft**——R2 的主体。
- 真实池已迁 v6;迁移回滚备份在 `.local/grok-pool-backups/pre-migration-v5-2026-07-24T07-34-46.999Z-*`。
- 生产服务此刻可能仍在运行(`npm run start`,management/UI http://127.0.0.1:4790,model 4789)。

## 2. Owner 判定的问题(R2 需求来源)

Owner 给了 4 张 codex-lb 截图(本文件用文字固化,细节以 codex-lb 开源仓库为准——它是开源项目,
规划阶段应直接读它的源码/页面做字段级对标;已有调研:`CODEXLB_GROK_DASHBOARD_RESEARCH_REPORT.md`):

1. **Request 日志字段不合格**:请求列表行缺 account(邮箱)、model、tokens(含 cached)、耗时等列,
   UI 只能显示 "—"。根因:管理列表 DTO 未带这些字段(`src/observability/management-query.mjs`
   `page()`,storage `listRequestsForManagement`,UI `web/src/pages/ActivityV3.tsx` 与
   `DashboardV3.tsx` Recent requests)。
2. **Request 排序有问题**:后端仅 `receivedAt`/`-receivedAt` 单键;需要对齐 codex-lb(默认最新在前,
   列可排序)。
3. **Dashboard 的 Event stream 无意义**:那是 M08 内部事件目录原始流,操作者看不懂;codex-lb 对应
   位置是 Request Logs 表 → 应替换。
4. **Dashboard 整体不像 codex-lb**(图 1 要点):顶部 5 张 KPI 卡各带 sparkline(Requests/Tokens
   incl. cached%/成本/Account burn projection/Error rate incl. top error);中排 5-Hour Credits 与
   Weekly Credits 环形图(按账户着色的 legend)+ Weekly credits pace 卡(used vs scheduled、pace gap、
   建议);下排 ACCOUNTS 卡片网格(每账户:邮箱、plan 徽标、Active 状态、weekly 用量条+重置倒计时、
   warm-up 状态、credits、Details/Reset 操作,支持卡片/列表切换);底部 REQUEST LOGS;
   底部状态条(最近同步时间、路由策略摘要、版本)。
5. **Account 详情要有用量面**(图 2 要点):邮箱标题+UUID+plan;Usage 卡(Weekly remaining 百分比条
   +重置倒计时、Usage resets 次数、REQUEST LOGS TOTAL 汇总行 tok/cached/req);7-DAY TREND 图
   (5h 与 weekly 两条实际曲线 + weekly plan 虚线);TOKEN STATUS(access 有效期/refresh stored/
   id token);Routing policy 下拉;底部操作条(Pause/Force probe/Export/Reset/Delete)。
   注:codex-lb 的 proxy-pool 绑定、Trusted Access 等属排除项(见 CODEXLB_FULL_PRODUCT_PARITY.md)。
6. **Cost Report 报表页**(图 3/4 要点):7d/30d/90d 预设 + 自定义日期区间 + Accounts/Model/UserAgent
   过滤;三张 KPI 卡(总额、Tokens incl. input/cache/output、Requests,均带环比 Δ%);四张分日图
   (Cost by Day、Tokens by Day、Time to First Token、Tokens per Second);Distribution by
   Model / by UserAgent 环形图(COST/REQ 切换);Daily Breakdown 表(可排序列 + CSV 导出)。

## 3. 数据边界(规划时必须写进任务文档,不可伪造)

- **Grok 无 USD 成本源**(M07-E03/V03 验收:cost ticks 明确非美元)→ "Cost Report" 应做成
  **Usage Report**:$ 卡换 tokens/credits;cost 列显式 unavailable 或以"非 USD 刻度"标注。
- 5h/weekly credits、remaining 百分比是**受限条件字段**(仅 CLI OAuth 账户类,M07-T03 已落库
  `quota_observations`/`quota_collection_runs`);观测不到必须显式 unknown。
- Burn projection/pace:`src/accounting/reconciliation.mjs` `projectSubscriptionCredit` 已实现,
  需同期 ≥2 个有序观测才出数(真实池要积累几天观测)。
- TTFT/Tokens-per-second:确认本地是否留存首字节时间戳;若无,规划阶段先定字段来源(可能需要
  M02 适配层补埋点),没有就显式不出图,不得用总时长冒充。
- UserAgent 维度:Grok 侧对应 client 类别(wrapper/native CLI 版本),用现有观测字段,没有就砍掉。

## 4. 既定四批执行顺序(owner 已确认)

每批走完整流程(任务文档 → readiness → 实现 → 门禁+证据),批间给 owner 看效果:

1. **缺陷批**(小步快改,不必新开 task,可挂 M10-T06/M11-T06 的 result-update):
   请求列表 DTO 补 account/model/tokens/duration(注意 N+1——参考 M08-T03 的
   `request_operational_facts` 投影,列表读它而非逐行拉 attempts/usage);排序修正;
   Dashboard event stream → Request Logs 表。
2. **Dashboard 改版**:M10-T05(强类型 Dashboard API,draft)+ M11-T05(完整 UI,draft)。
   数据源已就绪:M08-T03 `operational-analytics.mjs`(KPI/分桶/错误率/时延)、M07-T03
   `query-service.mjs` quotaWindows/quotaAggregates/quotaProjection。
3. **Account 详情用量面**:图 2 要素;7-day trend 用 quota 历史观测;与 M11-T06 已有控制面合并
   为完整详情页。
4. **Usage Report 页**:M10-T07(报表 API,draft)+ M11-T07(UI,draft)。
   后端 M08-T04 `report-analytics.mjs` 已 executed(区间/对比/序列/分布/覆盖度语义齐全,
   有水位线缓存)。

相关计划文档:`DASHBOARD_EXECUTION_PACKET.md`、`DASHBOARD_TEST_PLAN.md`、
`FULL_PRODUCT_EXECUTION_PACKET.md`、`FULL_PRODUCT_TEST_PLAN.md`(测试 ID/门禁/视觉矩阵均已定)。

## 5. 门禁命令(每批必跑)

```text
npm run check && npm test                 # Node 全量(当前 400/400)
npm run web:typecheck && npm run web:build
npx playwright test                        # fixture(勿用 `| tail`,会吞失败清单)
npm run web:test:product
npm run web:test:e2e                       # 真实后端 journeys(当前 22/22)
npm run web:csp-check && npm run evidence:check
```

## 6. 已知坑(本轮踩过/历史遗留,新会话勿重踩)

- **Proxy + 类私有字段**:给含 `#private` 的服务实例包 `new Proxy` 会导致方法调用品牌检查失败
  (生产 OAuth 回调曾全 500)。包装须 `Reflect.get(target, prop, target)` + `.bind(target)`
  (样例:`src/runtime/application.mjs` quotaAwareOAuthService)。transport 会把未类型化异常脱敏成
  internal-error,排错时可临时在 `src/management/transport.mjs` catch 里按 env 打印堆栈(勿留存)。
- **schema 版本断言**:一律用 `currentSchemaVersion`,不许写死数字(已两次翻红)。
- **后台测试输出**:不要 `cmd | tail -N` ——管道掩盖退出码且截掉失败清单(journeys 曾被误读为通过)。
- **fixture 状态跨测试共享**:`test/browser/v3-accounts.spec.ts` 的删除测试必须排最后;新增测试放它前面。
- **cooldown 自愈依赖 UI 轮询**(AccountsV3/Dashboard 5s listAccounts 读时扫);改版时不得去掉轮询。
- **WebKit 键盘语义**:macOS 上 Tab 不落按钮,焦点圈 wrap 断言仅 Chromium。
- **契约变更**:改 API 一律走 `scripts/generate-management-contract.mjs` 源头,
  `npm run management:generate` 重新生成 registry + web client,勿手改生成文件。
- `.writer.lock` 无陈旧持有者回收:SIGKILL 后的服务器会留锁阻塞重启(删锁前先确认无进程持有)。

## 7. R2 之外仍开放的项(不要混进本轮)

M13-V06/V07 验收、M11-V01/M13-V05 人工视觉+读屏门、M07-E02/V02 证据事故、M08-T05/M13-T05/T06、
M10-T08/T09、M11-T08/T09、M12 全阶段、13 个本地 commit 的 push 决策。
