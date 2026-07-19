# REDESIGN_V2 执行规格（W0 产物,2026-07-19)

基准:`REDESIGN_V2.md`(已批准)。本文件把差距清单落成可派工的工作流,
含边界、验收与禁区。执行模型:W1/W2/W3 由 Opus agent 执行,规格与验收归主会话(Fable)。

## 已锁定的产品决策(不再讨论)

1. REDESIGN_V2 全案批准,视觉方向 C 保留,仅做其 §4 三项调整
2. Usage/Audit 降为 Activity 范围
3. **Remove 一键化(服务端编排)**:removeAccount 对任何非 removed 状态成功——
   服务端内部编排 disable(如需)→ 解绑/迁移会话(如有)→ remove,
   对外仍是一个 202 操作;每个子步骤留审计。失败时报错需指明卡在哪一步。
   会话处理:优先走既有迁移机制;不可同步完成时强制解绑(对话在下次请求重绑),
   与 429 冷却的解绑语义一致。UI 弹窗文案按真实行为更新。
4. 手动贴码错误 = 事务作废,Start over 恢复(维持现状,J2 断言不变)

## W1 — UI 重构(Opus,worktree 隔离,最大块)

范围:`web/src/**` 全部按 REDESIGN_V2 §3 重构 + `scripts/phase3-fixture-server.mjs`
行为对齐 + L1/product 浏览器规格迁移。

- IA:7 tab → 3(Pool `/`、Activity `/activity/*`、System `/system/*`),
  路由映射按 §2;旧路径 301 语义(客户端 redirect)到新路径,深链不能断。
- Pool 页:verdict 行(`data-verdict`)、4 格 metric 条、单 STATUS 列合成
  (resolution 规则复用 `copy.ts accountGroup`,禁止另写一套)、WHAT TO DO 列永不裁切、
  窄屏 <960px 卡片化重排(G1)、事件流折叠(G10)、空态含 CLI 接入引导(G3 UI)。
- Detail:保持现结构;`unknown` plan/quota 附一行缺失原因(G4 UI,原因从
  planSource/quality 派生:`planSource=unknown` → "x.ai token carries no plan claim")。
- Activity:scope 切换 Requests/Sessions/Usage/Log;attempts 表全宽(G2);
  其余表面平移不重设计。
- System:加 "Connect the grok CLI" 块(数据来自 W2 暴露的接口)。
- OAuth 卡片:动作先行、倒计时次要、归零即转 expired(G13;过期转态逻辑已存在,勿回退)。
- Provenance 收进 hover/footer(G11);假名降为次要子标签(G12)。
- 测试迁移纪律:旧断言逐条迁移或显式记录废弃理由(redesign/test-migration.md 的规则),
  **禁止静默删除**;`data-surface`/`data-surface-state` 锚点保留。
- 禁区:`web/src/api.ts` 与 generated client 复用不重写;不动 src/(后端);
  不动 test/journeys/(J1-J4 以行为断言为主,若选择器断裂,最小修复选择器而非改旅程语义)。

验收(合并前,主会话执行):web:typecheck/build、L1 25/25、product 20/20、
e2e 8/8、npm test 全绿;截图对照 §3 逐表面核对;code review。

## W2 — 后端产品行为(Opus,主 worktree,先行合并)

1. **Remove 编排**(决策 3):实现层建议在 `AccountManagementService.remove` 编排
   (t02 handler 不变):读当前状态 → enabled/draining 则先 control('disable')
   (reasonCode `management.account.remove-pre-disable`,幂等键派生)→
   绑定>0 则解绑(复用调度/会话层既有 API,禁止直改 sqlite)→ removeWithCleanup。
   版本链:每步后重读 revision。冲突(409)语义保留。
2. **CLI 接入信息接口**(G3 数据):management API 暴露 model gateway origin
   (服务端已知)+ 建议 env 行,供 System 页与 Pool 空态读取。走 contract 生成流程
   (`npm run management:contract` 校验,additive)。
3. **J4 改写**:去掉 Disable 前置步,断言 enabled 账号一键 remove 成功 + 审计含子步骤。
4. L0 单测:编排三分支(已 disabled / enabled / 有绑定会话)。

验收:npm test、e2e 8/8、contract 校验 additive、code review。

## W3 — 旅程 J5~J10(Opus,等 W1 合并后开工)

按 PRODUCT_TEST_PLAN v3.1 的 J5~J10 定义,选择器按新 IA 写。
J10 字段断言从 REDESIGN_V2 §3.1 表格逐字段派生。

## 顺序与合并

```
W2(小,先行)→ 合并 → J4 一键语义生效
W1(大,worktree)→ 基于含 W2 的 main rebase → 验收 → 合并
W3 → 基于新 IA → 验收 → Gate 2
L3 真实走查(主会话 + 操作者)→ Gate 3
```
