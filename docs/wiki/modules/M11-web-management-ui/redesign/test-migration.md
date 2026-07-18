# test-migration — 旧 Playwright 断言 → 新实现的迁移映射

状态：A3 门禁（review-rubric）的执行依据。规则：**每条旧断言必须迁移或被显式标记废弃并说明原因，禁止静默删除**；功能/隐私/a11y/性能语义不得弱化。实现时逐条勾选，本表随 spec 重写同步扩充为逐断言粒度。

来源套件：`test/product-browser/m11-v01-product.spec.ts`（产品验收）、`test/browser/*`（fixture 状态）、`test/scale-browser/*`（规模）。

## 路由映射

| 旧路由 | 新路由 | 说明 |
|---|---|---|
| `/` `/accounts` `/requests` `/sessions` `/usage` | 不变 | |
| `/recovery` | `/sessions/migrations` | 迁移并入 Sessions 标签 |
| `/settings` | `/system/settings` | |
| `/backups` | `/system/backups` | |
| `/diagnostics` | `/system/diagnostics` | |
| （无） | `/audit` | 审计独立成页——补新断言 |
| `/oauth/callback` | 不变 | |

## 选择器映射

| 旧锚点 | 新锚点 |
|---|---|
| `.hero-copy` / `.record-card` / `.inspection-panel` / `.rail-foot` 等类名 | 一律废弃 → `data-surface="{name}"` + 语义角色（table/dialog/button 文字） |
| `[data-domain-operation]` | `data-surface` + provenance 文本（含 operationId） |
| 状态断言（11 态类名） | `data-surface-state="{13 态}"`（新增 retrying、terminal 两态断言） |
| 导航链接文字（Overview 等） | `data-nav="{route}"` + 可见文字 |
| live 计数元素 | `data-live-state` / `data-live-cursor` |
| 账户行 | `[data-account-id]`（假名） |
| 动作按钮（按文字） | `data-action="{语义名}"` + 按钮文字（文案表为准） |

## 文案断言映射

| 旧断言文本 | 新文本来源 |
|---|---|
| 标题 "Grok Pool Control Room" | "grok-pool"（品牌）+ 各页 h1（content-and-states） |
| "accounts carrying traffic" / hero 句式 | Overview 指标条 + READY 徽章语义断言 |
| "SIMULATED DOMAIN DATA" / "LIVE M10 DATA" | fixture 模式标识保留语义：`data-data-source="fixture|live"` |
| 导出文件名 `grok-pool-export.jsonl` | 改断言后端真实名 `grok-pool-requests.jsonl` / `grok-pool-audit.jsonl`（Content-Disposition 透传） |

## 必须逐条保留语义的断言组（不允许废弃）

1. OAuth 全生命周期（start→pending→launch 303→callback→completed→count+1→refresh→cancel→reauthorize→disable→remove 短语确认）。
2. 真实 restore：preflight→短语确认→202→轮询→completed。
3. 设置保存 revision 检查、备份计数+1、内容无关导出下载。
4. 破坏性对话框焦点困禁/Escape/焦点还原。
5. axe WCAG 2a/2aa/21aa/22aa 零违规（1440×900 与 390×844）——**新增：亮/暗两主题各跑一遍**。
6. 键盘焦点、reduced motion、深链、200% 缩放不丢信息。
7. 性能：首个 live 事件 ≤500ms；缓存路由导航 p95 ≤150ms。
8. 规模：游标分页、DOM 有界、1k 账户/10k 请求延迟。
9. 隐私扫描：DOM/URL 无凭据/内容/原始 ID。

## 新增断言（旧套件没有，新设计要求）

- 主题切换：`data-theme` 切换后 tokens 生效；两主题分别截图对比基线。
- Attention 计数客户端推导正确性（不等于 dashboard.accounts.attention）。
- timelineCompleteness=retention-gap 警示条渲染。
- unknown 值位禁数字断言（C2）。
- 窄屏顶栏两行且 live/主题/Add account 可见（E3/F9）。
