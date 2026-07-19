# 产品测试与设计裁决体系规划 v3（2026-07-19）

## 背景与教训

自动化 275 node + 44 browser 用例全绿的情况下,真实走查 5 分钟发现 4 个基础功能 bug
(remove 确认按钮悬停白字、removed 账号残留列表、授权卡片过期不消失、移除后重新添加永久不可见)。
根因不是"没写浏览器测试",而是:

1. 浏览器测试全部跑在**非生产后端**上(fixture 假服务器 / 假 OAuth 的 Phase2 后端),
   生产入口 `scripts/production-server.mjs` 零自动化覆盖;
2. 用例**按模块/实现组织**(m11-t01~t04),不按操作者使用流程组织,
   跨模块的旅程(remove→重新添加、授权→过期→重来)没有任何用例;
3. 汇报时把"回归通过"当成了"产品验证"。

此外,本轮证实**部分历史设计决策本身是错的**(纯假名标识、输入短语确认、removed 留列表
——三条都已推翻)。测试只能验证"是否符合决定";决定错了,全绿也是错的产品。
因此体系必须在测试层之前加一个**设计裁决层(D)**:先审旧决定、定新基准,测试断言从基准派生。

## 目标体系(D + 四层测试)

```
D  产品重设计 (正向)          ★新建,先行:高级产品视角产出调整/重设计方案,
                              获批后成为实现与 J10/L1 断言的唯一基准
L0 单元/集成 (node)          已有 275,继续按 bug 补
L1 UI 状态呈现 (fixture)      已有,定位为显示状态覆盖(空/错/冲突/断连/大列表)
L2 旅程 e2e (生产入口)        ★新建,本规划核心投入
L3 agent 真实走查 (验收门)     ★新建,验收完成后 agent 走真实浏览器页面
```

## D 产品重设计层——实现方案

**定位**:不是审计现状合理性,而是**正向重新设计**——一个高级产品视角,只带着
"产品是什么、给谁用、操作者要完成什么任务",产出一份把现状变得更好的
**调整/重设计方案**。现状(含 2026-07-18 已批准的 redesign 方案包)只作为材料输入,
**不作为权威**——本轮走查已证明其中的产品层决定(纯假名标识、短语确认、removed 留列表)
在真实使用中是错的。方案获批后:实现向方案对齐,J10/L1 测试断言从方案派生。

### 输入(材料,非约束)

1. **产品定位一句话**:个人自用的 Grok 多账号池——让操作者最少心智负担地
   保持池子健康、知道每个账号还能用多少、出问题一眼定位。
2. **真实数据边界**:redesign/available-data.md 的字段普查(什么数据真实存在——
   设计不得虚构数据;金额不存在,只有 token 计数)。
3. **现状截图集**:Playwright 全表面 × 关键状态 × 明暗主题 × 宽窄视口自动截图。
4. **本轮走查发现的问题清单**(作为"现状哪里让用户受挫"的实证)。

### 产出:重设计方案(REDESIGN_V2.md)

- 操作者任务清单(jobs):每条任务 → 需要什么信息 → 几步完成
- 信息架构:页面结构是否重组(个人工具需要 7 个 tab 吗?)
- 每个表面的应然设计:字段、层级、状态、交互(含空态/错误态的引导)
- 与现状的**差距清单**:P0(阻碍任务)/P1(摩擦)/P2(润色),每条可独立实现
- 显式列出被取代的旧决定(superseded 标记),含理由

### 执行方式

- 1 个**高级产品 agent** 产出完整方案初稿(不看旧 redesign 的结论,只看材料);
  可选:第 2 个 agent 从"最小改动成本"视角出对案,供对比
- 用户评审方案(这是 D 层唯一的人工门:批准/改向)
- 授权范围(用户 2026-07-19 确认):**没有什么不能动**——信息架构、字段、交互、
  视觉语言(含已批准的方向 C)全部开放,以更好完成操作者任务为唯一标准

## 每层工具与执行者

| 层 | 工具 | 执行者(agent 分配) |
|---|---|---|
| D 截图集 | Playwright screenshot 脚本(复用 L1 fixture 环境) | 基础设施 agent 顺带产出 |
| D 重设计 | 高级产品 agent 出 REDESIGN_V2 方案 + 用户批准 | 1 个专职产品 agent(可选第 2 个出最小改动对案) |
| L0 | node:test(内置)、better-sqlite3 真实存储 | 谁修 bug 谁补 |
| L1 | @playwright/test + phase3-fixture-server(现有) | 随 D 裁决结果修订断言 |
| L2 基础设施 | node http 写 stub IdP + 假上游;playwright.e2e.config.ts | 专职 agent(建议 m12-entry) |
| L2 旅程 | @playwright/test(chromium+webkit)+ axe-core(沿用) | 基础设施同人连做 J1~J4;J5~J10 第二会话 |
| L3 | claude-in-chrome(真实 Chrome + 真实 auth.x.ai)+ 截图/GIF | 主会话执行,操作者在场点 OAuth 批准 |

## 执行顺序与依赖

```
D 截图集 ─┐
          ├→ D 产品 agent 出 REDESIGN_V2 ─→ 用户批准 ─→ 差距清单实现(P0 先)─→ J10/L1 断言定稿
L2 基础设施 ─→ J1~J9(测行为,不依赖 D,先行)                                  ─→ J10
全部绿(Gate 2)─→ L3 agent 真实走查(Gate 3)
```

D 与 L2 基础设施**并行**;J1~J9 测行为不受重设计影响,只有 J10/L1 的字段断言
和 UI 调整实现等 D 批准。

## L2 旅程 e2e——实现方案

### 基础设施(一次性)

- `playwright.e2e.config.ts` + `test/journeys/`,webServer 直接拉起
  **`scripts/production-server.mjs` 本体**(不是任何 fixture),配临时
  `GROK_POOL_DATA_DIR`、独立端口。
- **本地 stub IdP**(`scripts/e2e-idp.mjs`):模仿 auth.x.ai 行为,通过已有环境变量注入
  (`GROK_POOL_OIDC_ISSUER` / `GROK_POOL_AUTHORIZATION_ENDPOINT` / `GROK_POOL_TOKEN_ENDPOINT` /
  `GROK_POOL_USERINFO_ENDPOINT`),支持两条完成通道:302 重定向回环 + 显示代码手动贴;
  id_token 携带可配置的 email/sub;可注入 invalid_grant、慢响应、拒绝授权。
- **假上游 cli-chat-proxy**(`GROK_POOL_UPSTREAM` 注入):SSE 流式响应、
  可注入 429 `subscription:free-usage-exhausted`、按 Authorization header 区分账号。
- 授权 TTL 可调短(过期旅程用)。

生产代码不为测试改行为——全部用已存在的 env 覆盖点;若缺覆盖点,加 env 而不是加测试分支。

### 旅程用例(按操作者流程,每条同时断言 UI 可见状态 + 服务端真值)

| # | 旅程 | 覆盖的历史 bug |
|---|------|----------------|
| J1 | 空池 → 添加账号(自动回调)→ label=邮箱 → serving | 手动贴码误导、label 缺失 |
| J2 | 添加账号(手动贴码通道),错误代码可重试且不泄漏 | — |
| J3 | 发起授权 → 不操作 → 倒计时归零卡片转 expired → 落盘 → Start over | 卡片永远 pending |
| J4 | remove(一键确认)→ 列表消失 → 重新添加同一账号 → **复活 enabled** | 残留列表、复活缺失 |
| J5 | disable/enable/drain/rename/weight,每步审计留痕、列表详情一致 | — |
| J6 | CLI 流量经 4789 → 会话粘住 → 注入 429 → 冷却+会话迁移 → 冷却结束自动回归 | — |
| J7 | 注入 invalid_grant → reauthorization-required → Reauthorize 恢复 | — |
| J8 | 重启服务 → 账号/label/状态/凭证完整,进行中授权不复活 | — |
| J9 | 第二账号入池 → 权重分配生效 → 每账号用量分开累计 | — |
| J10 | 显示完整性:按下方清单逐字段断言列表与详情 | 账号无法辨认 |

### 账号必要信息清单(J10 的验收基准,也是显示问题的裁决标准)

- 列表行:邮箱(label)、状态、授权、健康、容量、权重;缺数据必须显示原因而不是空白
- 详情:邮箱、订阅计划(或 unknown + 为什么 unknown)、配额与重置时间、
  今日/累计用量、绑定会话数、冷却截止、授权/刷新时间、凭证状态
- 悬停/禁用/busy 三态下所有按钮文字可读(J4/J5 顺带断言 computed style)

## L3 agent 真实走查——验收门

时机:每个里程碑验收完成后、宣布"完成"之前。L2 绿不能替代 L3。

- 执行者:agent 通过浏览器自动化(claude-in-chrome)操作**真实生产服务 + 真实 auth.x.ai**;
  OAuth 批准页由操作者本人点(涉及真实凭证),其余全部 agent 执行。
- 脚本:按 J1~J10 同样的流程单走一遍真实环境,每个状态截图,
  对照必要信息清单逐项核对;重点核真实差异项:x.ai 是否真的带 email/subscription 声明、
  真实 429 行为、真实 token 轮换。
- 产出:走查报告,按「现象 → 复现步骤 → 根因(file:line)→ 修复 commit → 回归测试」登记;
  **blocking 发现 = 0 才算验收通过**。
- 纪律:走查发现的每个 bug,必须先落一个能复现它的 L2/L1/L0 测试,再修。

## 验收流程(闸门)

1. **Gate 1 规划确认**(本文档,用户点头范围与分工)
2. **Gate D 方案批准**:REDESIGN_V2.md 经用户批准,差距清单排定 P0/P1/P2,J10/L1 断言据此定稿
3. **Gate 2 L2 落地**:基础设施 + J1~J10 全绿,且 L0/L1 既有套件不回退
4. **Gate 3 L3 走查**:agent 真实走查报告,blocking = 0
5. 长期规则:新功能先改 DESIGN_DECISIONS + 旅程再实现;bug 先写复现测试再修;
   设计裁决被推翻时,同一提交里更新派生断言

## 遗留未确认项

- 真实 x.ai id_token/userinfo 是否携带 email、subscription 字段(L3 首次走查核实;
  email 已由 06:19 走查间接证实——label 成功变为邮箱)
- Plan 恒 unknown 时是否探 cli-chat-proxy 的 `subscription_tier`(待 L3 结果决策)
- cancel 操作的 OAuth 诊断日志(待用户决策)
