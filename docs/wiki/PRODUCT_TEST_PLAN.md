# 产品测试体系规划 v2（2026-07-19）

## 背景与教训

自动化 275 node + 44 browser 用例全绿的情况下,真实走查 5 分钟发现 4 个基础功能 bug
(remove 确认按钮悬停白字、removed 账号残留列表、授权卡片过期不消失、移除后重新添加永久不可见)。
根因不是"没写浏览器测试",而是:

1. 浏览器测试全部跑在**非生产后端**上(fixture 假服务器 / 假 OAuth 的 Phase2 后端),
   生产入口 `scripts/production-server.mjs` 零自动化覆盖;
2. 用例**按模块/实现组织**(m11-t01~t04),不按操作者使用流程组织,
   跨模块的旅程(remove→重新添加、授权→过期→重来)没有任何用例;
3. 汇报时把"回归通过"当成了"产品验证"。

## 目标测试体系(四层)

```
L0 单元/集成 (node)          已有 275,继续按 bug 补
L1 UI 状态呈现 (fixture)      已有,定位为显示状态覆盖(空/错/冲突/断连/大列表)
L2 旅程 e2e (生产入口)        ★新建,本规划核心投入
L3 agent 真实走查 (验收门)     ★新建,验收完成后 agent 走真实浏览器页面
```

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
2. **Gate 2 L2 落地**:基础设施 + J1~J10 全绿,且 L0/L1 既有套件不回退
3. **Gate 3 L3 走查**:agent 真实走查报告,blocking = 0
4. 长期规则:新功能先写旅程(或改旅程)再实现;bug 先写复现测试再修

## 工作量与分工建议(待确认)

- 基础设施(stub IdP + 假上游 + e2e config):1 个 agent 会话,可派 m12-entry
- J1~J4(授权/移除主线,含历史 bug 回归):与基础设施同人连做
- J5~J10:第二会话并行或接续
- L3 走查脚本与首次执行:主会话(需操作者在场配合 OAuth 批准)

## 遗留未确认项

- 真实 x.ai id_token/userinfo 是否携带 email、subscription 字段(L3 首次走查核实;
  email 已由 06:19 走查间接证实——label 成功变为邮箱)
- Plan 恒 unknown 时是否探 cli-chat-proxy 的 `subscription_tier`(待 L3 结果决策)
- cancel 操作的 OAuth 诊断日志(待用户决策)
