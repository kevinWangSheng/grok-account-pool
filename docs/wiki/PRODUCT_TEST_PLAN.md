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
D  设计裁决 (产品视角)        ★新建,先行:审旧 ADR、定字段/交互基准,J10 与 L1 断言的依据
L0 单元/集成 (node)          已有 275,继续按 bug 补
L1 UI 状态呈现 (fixture)      已有,定位为显示状态覆盖(空/错/冲突/断连/大列表)
L2 旅程 e2e (生产入口)        ★新建,本规划核心投入
L3 agent 真实走查 (验收门)     ★新建,验收完成后 agent 走真实浏览器页面
```

## D 设计裁决层——实现方案

**为什么要有**:J10"必要信息清单"如果只是我拍脑袋列的,那就是新的未经裁决的 ADR。
必须显式地:盘点旧决定 → 逐条裁决(维持/修订/推翻)→ 落成决策记录 → 测试从记录派生。

### 输入(证据,不凭记忆)

1. 现有决策盘点:`docs/wiki/modules/M11-web-management-ui/redesign/`(评审标准、隐私契约)、
   SYSTEM_PLAN、各模块 wiki 里隐含的 UI/字段决定,提取成决策清单(每条:决定内容、当时理由、现状)。
2. 全表面截图集:Playwright 脚本对每个页面 × 关键状态(空/正常/错误/冲突/移除弹窗/授权卡片
   × 明暗主题 × 宽窄视口)自动截图,作为评审材料。

### 裁决方式

- 以**操作者任务**为纲逐表面评审,每个字段/交互回答三问:
  操作者靠它完成什么判断?现在的呈现能完成吗?代价(隐私/复杂度)是否还成立?
- 由独立评审 agent(2 个不同视角:可用性优先 / 隐私与简洁优先)各出裁决表,
  分歧项列给用户仲裁;一致项直接落定。
- **本产品定位是"仅供个人自用"**——企业化仪式(audit 行、provenance 串、revision 展示、
  多重确认)是否过度设计,是本轮评审的重点疑点之一。

### 已知待裁决项(起始清单,评审中扩充)

| 旧决定 | 现状 | 疑点 |
|---|---|---|
| 纯假名标识(隐私契约) | 已部分推翻(email→label) | 假名 id 还需要对操作者展示吗?展示在哪级? |
| 输入短语确认删除 | 已推翻(一键确认) | 其他确认(restore)是否同样过重? |
| removed 留在默认列表 | 已推翻(隐藏) | 是否需要一个"已移除"历史入口? |
| audit/provenance/revision 满屏展示 | 维持中 | 个人工具是否需要?收进详情/诊断页? |
| Plan/quota 只展示 provider 返回值 | 维持中 | unknown 时是否主动探 cli-chat-proxy? |
| 用量只在 Usage 页 | 维持中 | 列表行是否要内联今日用量/剩余额度? |
| 双端口(4789/4790)对用户暴露 | 维持中 | 首页是否要引导式的"接入 CLI"说明? |

### 产出

`docs/wiki/DESIGN_DECISIONS.md`:轻量 ADR 日志,每条
「决定 → 理由 → 取代哪条旧决定 → 派生哪些测试断言」;状态可为 superseded。
J10 必要信息清单与 L1 状态矩阵**改为从该文件派生**,不再独立维护。

## 每层工具与执行者

| 层 | 工具 | 执行者(agent 分配) |
|---|---|---|
| D 截图集 | Playwright screenshot 脚本(复用 L1 fixture 环境) | 基础设施 agent 顺带产出 |
| D 评审 | 2 个独立评审 agent 出裁决表 + 用户仲裁分歧项 | 2 个一次性评审 agent,主会话汇总 |
| L0 | node:test(内置)、better-sqlite3 真实存储 | 谁修 bug 谁补 |
| L1 | @playwright/test + phase3-fixture-server(现有) | 随 D 裁决结果修订断言 |
| L2 基础设施 | node http 写 stub IdP + 假上游;playwright.e2e.config.ts | 专职 agent(建议 m12-entry) |
| L2 旅程 | @playwright/test(chromium+webkit)+ axe-core(沿用) | 基础设施同人连做 J1~J4;J5~J10 第二会话 |
| L3 | claude-in-chrome(真实 Chrome + 真实 auth.x.ai)+ 截图/GIF | 主会话执行,操作者在场点 OAuth 批准 |

## 执行顺序与依赖

```
D 截图集 ─┐
          ├→ D 裁决(agent×2 + 用户仲裁)→ DESIGN_DECISIONS.md ─→ J10/L1 断言定稿
L2 基础设施 ─→ J1~J9(不依赖 D,先行)                        ─→ J10
全部绿(Gate 2)─→ L3 agent 真实走查(Gate 3)
```

D 与 L2 基础设施**并行**;只有 J10/L1 的字段断言等 D 收口。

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
2. **Gate D 设计收口**:DESIGN_DECISIONS.md 落定,分歧项经用户仲裁,J10/L1 断言据此定稿
3. **Gate 2 L2 落地**:基础设施 + J1~J10 全绿,且 L0/L1 既有套件不回退
4. **Gate 3 L3 走查**:agent 真实走查报告,blocking = 0
5. 长期规则:新功能先改 DESIGN_DECISIONS + 旅程再实现;bug 先写复现测试再修;
   设计裁决被推翻时,同一提交里更新派生断言

## 遗留未确认项

- 真实 x.ai id_token/userinfo 是否携带 email、subscription 字段(L3 首次走查核实;
  email 已由 06:19 走查间接证实——label 成功变为邮箱)
- Plan 恒 unknown 时是否探 cli-chat-proxy 的 `subscription_tier`(待 L3 结果决策)
- cancel 操作的 OAuth 诊断日志(待用户决策)
