# visual-foundation — 视觉系统与 tokens

状态：设计 gate（用户）待批。唯一真源是 prototype/*.html 中的 `:root` 块；本文档为其规范化描述。方向：**C — Instrument**（高密度仪表，克制版 Grafana/GitHub 参照系）。

## 主题机制

- CSS custom properties 成对定义：`:root`（light）+ `:root[data-theme="dark"]`。
- 默认跟随 `prefers-color-scheme`；◐ 切换写 `data-theme` + localStorage 持久；`color-scheme` 属性随主题设置（原生控件/滚动条跟随）。
- 禁止只在一个主题下调色后"翻译"到另一主题——每次改色两边同调并分别验对比度。
- **防 FOUC（CSP 约束下的既定机制）**：生产 CSP 为 `script-src 'self'` 无 inline——主题引导用一段构建期固定的极小内联脚本，其 sha256 加入 web-assets.mjs 的 CSP `script-src` hash 白名单（实现时的后端小改动，属于本方案范围）；若不改 CSP，则退化为仅跟随 prefers-color-scheme、切换不跨刷新持久，二选一由实现记录决定。

## 色板（light / dark）

| token | light | dark | 用途 |
|---|---|---|---|
| --bg | #f2f3f5 | #0d0f12 | 页面底 |
| --surface | #ffffff | #14171c | 面板/卡片 |
| --surface-2 | #e9eaee | #1b1f26 | 面板头/悬停/骨架 |
| --border | #d9dbe0 | #262b33 | 常规描边 |
| --border-strong | #c3c6cd | #363c47 | 控件描边 |
| --text | #16181d | #e8eaed | 主文字 |
| --text-2 | #4d525c | #a3a9b4 | 次级文字 |
| --text-3 | #5f6570 | #9199a6 | provenance/弱化（AA 实测通过） |
| --accent | #0b57d0 | #6aa1f7 | 链接/选中/主按钮 |
| --accent-soft | #e5eefc | #16233c | 选中底/active tab |
| --on-accent | #ffffff | #0d0f12 | accent 底上的文字（暗色白字不达标，必须用深字） |
| --on-bad | #ffffff | #0d0f12 | bad 底色按钮上的文字 |
| --ok | #146c2e | #3fb950 | 仅确认健康/已提交 |
| --ok-soft | #e2f2e7 | #132a1a | ok 徽章底 |
| --warn | #7d5300 | #d4a72c | 注意/自动恢复中 |
| --warn-soft | #f8ecd0 | #2a2310 | warn 徽章底/警示条 |
| --bad | #c1121f | #f85149 | 需动作/破坏性 |
| --bad-soft | #fbe4e6 | #341417 | bad 徽章底/危险头 |

语义规则：绿=确认无恙（不作装饰）；黄=系统会自愈或需留意；红=需要 operator 动作或破坏性；蓝=交互。灰 mute 徽章=unknown/off——**unknown 永不用红绿表达**。

## 字体（CSP：仅系统栈）

- UI：`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`
- 数据/代码/provenance：`ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace`
- 字阶：正文 13px/1.45；页面题 16/650；面板题 12.5/650；大数值 22px mono/600；provenance 11–11.5px mono；表头 10.5px 大写字距 .06em。
- 所有数值列 `font-variant-numeric: tabular-nums` 且右对齐。

## 形状与层次

- 圆角：面板 8px、控件 6px、徽章 4px、计数丸 8px；不用大圆角。
- 层次靠 1px 描边 + surface 分层，不用投影（模态例外：0 24px 64px rgba(0,0,0,.35)）。
- 密度：表格单元 7–8px 纵向内边距；面板间距 16px；页面最大宽 1280px。

## 图标与插图

- 不引图标库。状态用色点/徽章文字表达；少量 emoji 字形（👋📡⛔⚡⏳）仅用于空态/断态插图位。
- live 指示：7px 圆点 + 等宽状态行 `live · evt N · hh:mm:ss`。

## 动效

- 仅两类：骨架 shimmer（1.4s opacity 脉动）与悬停底色过渡。无入场动画、无位移动画。
- `prefers-reduced-motion: reduce` → shimmer 停止（保留静态占位）。

## 反目标（防回潮）

- 禁黑底霓虹终端风：饱和荧光强调色（#c8ff3d 类）、装饰性 serif 大标题、全大写口号式 kicker。
- 禁 calm-paper 杂志风：暖纸色底、编辑感 serif 正文、大留白低密度、叙事化问候语（"Good morning"）。
- 禁外部字体/图标 CDN、禁图片插图、禁玻璃拟态/渐变卡片（品牌小方块的单渐变除外——可在实现时简化为纯色）。

## 无障碍底线

- 两主题所有文字/背景对 ≥ WCAG 2.2 AA（含徽章 soft 底上的文字）。本表数值已逐对实算通过（含 11px 小字按 4.5:1）；改任何色值必须重算两主题全部使用对。
- 焦点环：2px `--accent` outline + 2px offset，全部可聚焦元素可见。
- 状态徽章同时有文字（不只靠颜色）；任何 CSS 条形图旁必有数字。
