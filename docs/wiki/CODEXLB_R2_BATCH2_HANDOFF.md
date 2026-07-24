# codex-lb 对齐 R2 — 批 2 执行交接(session 2 → session 3)

Date: 2026-07-24。上一份交接:`CODEXLB_ALIGNMENT_R2_HANDOFF.md`(仍有效,本文件只记录其后的增量)。
按仓库正常流程走:任务文档 → readiness → 实现 → 门禁+证据;批间给 owner 看效果。

## 1. 批 1(缺陷批)— 已执行、owner 已批准

- 挂 M10-T06/M11-T06 的 "R2 batch 1 result update" 章节执行(含两次 addendum:Plan 列、plan
  tier 回落)。改动要点:请求列表/详情 DTO 补 account{pseudonym,label,plan,planQuality}/
  accountCount/model/modelCount/attemptCount/durationMs/failureClass/五类 tokens cell;
  `request_operational_facts` LEFT JOIN + 索引覆盖子查询,无 N+1;新共享组件
  `web/src/components/request-logs.tsx`(RequestStateChip 迁入,DashboardV3 re-export);
  Dashboard event stream 移除、Recent requests 并入 Request logs 表;排序真凶 = Dashboard 调用
  漏传 `sort=-receivedAt`(已修);export JSONL 剥离 label 保持假名;plan 回落链 = id-token
  plan_class → store.latestQuotaLabel(accountId,'provider.subscription.tier')。
- owner 两决策:排序对齐 codex-lb 原版(服务端固定最新在前,不做列排序);Account 列 =
  pseudonym + label(邮箱)+ privacy-blur。
- 门禁(2026-07-24 全绿):Node 400/400;fixture 98 passed;product 20/20;journeys 22/22;
  tsc/build/CSP/evidence/契约(49 操作)干净。
- **既有失败(非批 1 引入,基线复现验证过)**:`test/browser/m12-operations.spec.ts` 6 个失败
  (升级/回滚确认门元素找不到);webkit product settings-toast 偶发 flake。owner 决定:记录在案,
  后续执行时修,不混进 R2 批次。
- 视觉候选:dashboard/requests 基线图 + assembled-dashboard 图已重生成;无关截图 churn 已还原。
  人工视觉门(M11-V01/M13-V05)与 M13-V07 验收仍开放。

## 2. 批 2(Dashboard 改版)— ready、owner 已批准开工(尚未开工)

- M10-T05 / M11-T05 任务文档均已补 "R2 parity addendum (2026-07-24)" 并转 ready——执行前先完整读
  这两份文档,决策已写死:单 snapshot 端点(projections 为带 prerequisites 的 section)、默认
  timeframe 7d、无 cost trend/$ 卡(换 Credits 卡)、环形图按观测 periodKind(真实池 = monthly)、
  错误率 Δ 徽标坏方向显红(有意偏离 codex-lb)、warm-up/reset-credits 排除。
- 附带一个小 M08-T03 result-update:把 token 数据并进 `aggregateWindow` 的 bucket 对象
  (源行 `operationalRequestWindowStats` 已有 token 列,只是没进桶),供 token sparkline。
- codex-lb Dashboard 页字段级审计报告已获取(KPI 卡公式/环形图/pace 前提与公式/账户网格/chrome/
  两个后端 API 的 DTO 与聚合代码路径)——**审计原文在本 session 对话里,未落盘**;新 session 若需
  细节,可用同样的 prompt 对 `/Users/shenghuikevin/dev/AI/codex-lb` 重跑 Explore agent(便宜),
  或直接按 M10-T05/M11-T05 addendum 执行(关键结论已固化在文档里)。
- 真实池数据前提已验证:quota 采集器(M07-T03)自 07-24 07:50 起每 15 分钟一轮,
  tier 观测 GrokPro(monthly limit 15000, used 8)/ SuperGrokLite(5000, used 29),
  source = grok-cli-oauth.billing / billing-credits / user-subscription,数值 authoritative、
  单位 provider-raw-unknown。投影"≥2 有序观测"前提已满足。
- "账户等价"建议:允许,但只能用观测推导的 tier→容量映射(标 derived),禁止硬编码容量表。

## 3. 批 3(Account 详情用量面)— 未规划

- 缺 codex-lb Account 详情页字段级审计(Details 打开的视图:Usage 卡、7-DAY TREND、TOKEN STATUS、
  routing 下拉、底部操作条 Pause/Force probe/Export/Reset/Delete)。审计 agent 本 session 被中断,
  需重跑(prompt 要点:排除 proxy-pool binding 与 Trusted Access)。
- 规划形态:与 M11-T06 已有控制面合并成完整详情页;7-day trend 用 M07 quotaHistory。

## 4. 批 4(Usage Report 页)— 未规划,两个数据前提已初步验证

- M10-T07/M11-T07 仍 draft;后端 M08-T04 report-analytics 已 executed(区间/对比/序列/分布齐)。
- 缺 codex-lb Cost Report 页字段级审计(agent 被中断,需重跑)。
- **TTFT(首 token 时延):本地未采集**——src 全仓 grep 无 first_byte/first_token/ttft;事件目录
  (protocol.response.headers / protocol.stream.completed)也只有 headerNames/bytes/terminalEvents,
  无首字节时间戳。规划批 4 时二选一:M02 适配层补埋点(新观测,走流程),或显式不出 TTFT 图。
  Tokens-per-second 可用 tokens/duration_ms 近似(标 derived),但与 codex-lb 的按 latency 口径不同,
  需在任务文档写明。
- **UserAgent 维度:请求级 UA 未持久化**。可用的替代:观测事件里有
  `clientVersion {value:'0.2.103', source:'wrapper-launch'}`(protocol.* 事件 payload),但它在
  events 表不在 requests 行,且 retention 有限。规划批 4 时决定:client 维度用 clientVersion
  聚合(需要接线),或首版砍掉该维度(handoff §3 允许)。

## 5. 工作区状态

- 批 1 + 批 2 规划的全部改动已作为本地 commit 落盘(见 git log,未 push;push 决策仍在 R2 之外)。
- 生产服务可能仍在运行(`npm run start`,UI http://127.0.0.1:4790,批 1 效果可直接看)。
  注意 `.writer.lock` 陈旧锁坑:强杀后重启前确认无持有进程再删锁。
- 台账:`PROGRESS.md`(R2 batch 1 executed 段 + 任务表 M10-T05/M11-T05 ready)。

## 6. 新 session 起步顺序(批 2 执行)

1. 读 `AGENTS.md`、`EXECUTION.md`、`DASHBOARD_EXECUTION_PACKET.md`、M10-T05/M11-T05 全文
   (含 R2 addendum)、`DASHBOARD_TEST_PLAN.md` 对应测试 ID。
2. `git status` 核对基线;M10-T05 置 in-progress 并更新 PROGRESS。
3. 执行顺序:M08-T03 token-per-bucket result-update → M10-T05(契约走
   `scripts/generate-management-contract.mjs` 源头 + `npm run management:generate`)→ M11-T05。
4. 每步跑门禁(命令清单在 R2 handoff §5;勿用 `| tail` 吞失败清单);批间给 owner 看效果。
5. 老坑清单在 R2 handoff §6 全部仍然有效(Proxy 私有字段、schema 版本断言、fixture 状态共享、
   cooldown 依赖 5s 轮询不得移除、WebKit 键盘语义、契约生成、writer.lock)。
