# 产品级测试规划（2026-07-18）

背景：自动化套件全绿(274 node + 44 browser)但漏掉了真实使用中的多个问题
（授权卡片过期不消失、remove 确认按钮不可读、removed 账号残留列表、账号无法辨认）。
根因:现有测试只验证"实现了的行为",没有从操作者真实流程出发验证"应该的行为"。
本计划以真实流程为主线,fixture 只做补充。

## 原则

1. **真实环境优先**:核心流程必须在 `npm start`(真实生产入口)+ 真实 auth.x.ai 授权下走通,
   fixture 套件只覆盖难以真实构造的状态(冲突、断连、超大列表)。
2. **每修一个产品 bug,必须先加一个能复现它的测试**(本轮已补:one-click remove、
   label 回填、lazy expired;仍缺:倒计时归零转态的 UI 用例)。
3. **走查以"操作者任务"组织**,不是以页面组织:每条从入口走到出口,观察中间每个状态。

## A. 真实走查清单(需要真实账号,操作者在场)

### A1 添加账号(自动通道)
- [ ] 点 + Add account → 卡片出现 → Continue sign-in → auth.x.ai 批准
- [ ] **观察控制台**:有无 `oauth.callback-forwarder` 命中 → 判定 x.ai 是否真的重定向
  (这是"为什么总要手动贴码"问题的定位手段)
- [ ] 自动完成后:卡片变完成态、账号出现在列表、label = 邮箱(430cff6 特性)
- [ ] 多账号:Copy sign-in link 在另一浏览器 profile 打开并授权第二个账号

### A2 添加账号(手动贴码通道)
- [ ] x.ai 显示代码时,粘贴 → Complete sign-in → 入池
- [ ] 贴错误代码:错误提示清晰、可重试、code 不进 URL/日志

### A3 授权过期
- [ ] 发起授权后不操作,等倒计时归零:卡片立刻转 expired(4ab2edd 修复)
- [ ] 刷新页面/重启服务后,该授权不再显示 pending(60s 清扫落盘)
- [ ] Start over 能重新发起

### A4 账号辨认与详情
- [ ] 旧账号(无 label)Reauthorize 后:label 回填为邮箱(4ab2edd 修复)
- [ ] 详情页:Authorization / Plan / Quota 各行,值与来源标注是否可信、"unknown" 是否解释了原因
- [ ] **未确认项**:真实 x.ai id_token/userinfo 是否携带 email、subscription 字段
  (代码只在 provider 返回时展示;若无,Plan 恒为 unknown → 需要决定是否接 cli-chat-proxy 的
  `subscription_tier` 来源)
- [ ] Usage 页:跑真实流量后,per-account 用量是否累计、quota 观察(429 后)是否出现

### A5 移除账号
- [ ] Remove… → 弹窗一次点击确认(无短语输入)、按钮文字可读(含 busy 态)
- [ ] 确认后:账号从列表消失(不再出现在任何过滤组)、凭证删除、审计留痕
- [ ] 用被移除账号的 refresh_token 无法再用(revoke 语义,参考 D08 脚本)
- ⚠️ 此项用一次性/可弃账号做,不要拿主账号试

### A6 生命周期与调度
- [ ] Disable/Enable/Drain/权重调整:每个操作后列表与详情一致、审计有记录
- [ ] 真实 429(free-usage-exhausted):账号进冷却、会话解绑迁移、冷却结束自动回归
- [ ] invalid_grant:账号转 reauthorization-required,Reauthorize 恢复(D08 已验,回归即可)

### A7 系统面
- [ ] 备份/恢复真实数据目录;重启后账号、label、状态完整
- [ ] 断开服务进程:UI 转 disconnected、恢复后自动重连,期间代理不受影响(双端口独立性)

## B. Fixture 补充覆盖(自动化,已有基础上补缺)

- [ ] **倒计时归零 → 卡片转 expired** 的 UI 用例(当前唯一已修未测的行为)
- [ ] removed 账号不出现在默认列表;显式 `state=removed` 过滤仍可查(management-service 层单测)
- [ ] 空列表→添加第一个账号的引导路径;搜索/过滤/分页边界(0 条、50+ 条)
- [ ] 冲突(revision 变化)、断连、permission-denied 三类状态在每个可变更表面上的呈现

## C. 结果记录方式

走查发现的问题记入 `docs/wiki/PROGRESS.md` 或 issue 清单,按
「现象 → 复现步骤 → 根因(file:line)→ 修复 commit → 回归测试」五段登记;
不允许只修不测。

## 待用户决策

1. cancel 操作是否也要 OAuth 诊断日志(需改 AccountManagementService,m12-entry 待命)
2. Plan 恒 unknown 时,是否接受、还是调 cli-chat-proxy 侧接口取 subscription_tier(需协议探明)
3. A5 revoke 走查需要一个可弃账号,何时安排
