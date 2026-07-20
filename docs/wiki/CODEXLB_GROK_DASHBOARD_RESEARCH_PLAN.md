# codex-lb 对标与 Grok Dashboard 能力缺口调研计划

Status: completed (2026-07-19); implementation not started; real-account discovery remains a human-authorized experiment

## 1. 目标

在继续实现 REDESIGN_V3 之前，建立一份可追溯的字段级事实基础，回答：

1. codex-lb Dashboard 的每个指标、图表、预测和建议分别来自什么 API、存储数据和计算；
2. grok-account-pool 当前后端、M10 API 和前端已经拥有、已有但未接线、可由现有数据可靠派生、
   需要新增采集、以及当前无法证实的数据分别是什么；
3. Grok/xAI 的官方接口、Grok CLI 协议和公开开源实现能否提供 quota、usage、reset、plan、
   rate-limit、error、session、cached token、cost 等信号；
4. 哪些 codex-lb 产品表达可以直接复用，哪些必须替换成符合 Grok 语义的表达；
5. 后续应如何修改 M07、M08、M10 和 M11，而不伪造百分比、成本、reset 或预测。

本轮只做调研、验证规划和产品/契约建议，不实施 Dashboard 功能。

## 2. 调研边界

### 2.1 对标源码

- 本机 `/Users/shenghuikevin/dev/AI/codex-lb` 完整相关源码；
- codex-lb 对应公开 GitHub 仓库、README、issues、releases 和 API 文档；
- Dashboard overview、projections、request logs、accounts、usage/quota 数据链路；
- 前端 schema、view-model、图表、pace/depletion 算法和降级状态。

### 2.2 本项目现状

- M07 accounting/quota ledger、reconciliation、query service；
- M08 request/attempt/event 数据与 management query；
- M10 OpenAPI、generated client、dashboard handlers 和 runtime wiring；
- M11 Dashboard、Accounts、Usage、Activity 当前实现与 fixture；
- D07/M07 既有真实账户证据、未知边界和已记录但未暴露的数据。

### 2.3 Grok/xAI 可获得能力

来源优先级：

1. xAI/Grok 官方文档、官方 SDK/CLI、官方公开仓库；
2. 当前真实 CLI/服务协议抓取和本项目已保存证据；
3. 活跃、可审计的开源 Grok 代理、账号池、usage/quota 监控项目；
4. issues、讨论和逆向记录，只用于形成待验证假设，不单独作为产品事实。

重点信号：

- 请求数、成功/失败、错误分类、延迟和时间趋势；
- input/output/cached/reasoning/total token；
- account plan、capabilities、authorization、health；
- limit、remaining、used、window、resetAt、scope、unit；
- 429 的 rate-limit/quota-exhausted 区分；
- session/conversation active/bound/migration 状态；
- monetary cost 或其不可用性；
- burn rate、depletion、pace 等派生量成立所需的前置条件。

## 3. 核心问题与产物

最终报告必须包含：

1. **codex-lb 字段目录**：页面元素 → API 字段 → 后端来源 → 算法 → 降级规则；
2. **grok-account-pool 当前字段目录**：存储 → domain query → M10 → generated client → M11；
3. **能力矩阵**，每项只能落入以下一类：
   - `available-now`：真实运行路径已提供；
   - `wiring-gap`：已有数据/查询，但未连接到 Dashboard；
   - `derivable`：可用现有真实数据稳定计算，并标明公式和 quality；
   - `collection-gap`：上游可能提供，但当前没有采集/保存；
   - `discovery-required`：存在公开或本地线索，但语义尚未证实；
   - `unsupported`：当前来源无法提供，产品不得展示为已知；
4. **证据等级**：official、source-code、real-observation、test-fixture、community-hypothesis；
5. **验证实验清单**：需要真实账户触发什么流量、记录什么字段、如何脱敏、成功判据；
6. **目标 Dashboard 数据契约草案**：字段、类型、source/quality/freshness、时间窗口和分桶；
7. **产品映射**：直接对标、Grok 语义替代、条件展示、明确不做；
8. **实施批次**：后端采集、聚合/API、前端、测试与人工验收的依赖顺序。

## 4. 研究方法

### A. 本地源码追踪

- 从 codex-lb 前端 schema 和页面组件反查 API；
- 从 API 反查服务端 handler、存储 schema 和计算函数；
- 对 grok-account-pool 做同样的端到端字段追踪；
- 对所有 `unknown` 区分数据不存在、未注入、未映射和被隐私边界禁止。

### B. 外部深度检索

- 搜索 codex-lb 公开仓库及其相关说明；
- 搜索 xAI 官方 API/SDK 文档中的 usage、rate limit、response headers 和账户能力；
- 搜索 Grok CLI 及同类开源项目对相关协议字段的处理；
- 保存来源、摘录和原文归档，避免只依据搜索摘要。

### C. 交叉验证

- 官方文档与源码实现不一致时分别记录，不强行合并；
- 社区项目发现的私有/非公开字段必须标为待真实验证；
- fixture 数据不得升级为 Grok 真实能力；
- 无法确认 window/reset/total 时，不允许推导百分比和耗尽时间。

## 5. 完成标准

- codex-lb 截图中的每个核心区域都有来源解释；
- 当前 Dashboard 每个 `unknown` 都有根因分类；
- quota/usage/reset/cost 等高风险字段都有明确的证据等级；
- 能力矩阵能够直接驱动 M07/M08/M10/M11 任务拆分；
- 报告包含可执行的真实账户验证实验，但不在未获需要的安全边界前执行破坏性账户操作；
- 结论中清楚分隔已检查事实、推断、待验证假设和建议。

## 6. 执行顺序

1. 完成本地 codex-lb 字段和算法追踪；
2. 完成本项目端到端数据链路审计；
3. 运行外部深度研究并归档来源；
4. 对关键外部结论回到源码/原文做事实核验；
5. 形成能力矩阵、实验清单和契约草案；
6. 将结论写入 `CODEXLB_GROK_DASHBOARD_RESEARCH_REPORT.md`；
7. 更新顶层进度，并在人工确认研究结论后再进入实现。

## 7. 执行结果

- 完整报告：[`CODEXLB_GROK_DASHBOARD_RESEARCH_REPORT.md`](./CODEXLB_GROK_DASHBOARD_RESEARCH_REPORT.md)
- 执行层转换：[`DASHBOARD_EXECUTION_PACKET.md`](./DASHBOARD_EXECUTION_PACKET.md)
- 已完成 codex-lb、本项目、xAI 官方文档与三个开源实现的源码级审计。
- 自动深度研究归档因上游模型不支持 coding plan 未产出报告；结论已改用官方原文和锁定 commit 源码核验。
- 未执行真实账户 billing probe；该只读外部调用保留为报告 E1 的人工授权边界。
