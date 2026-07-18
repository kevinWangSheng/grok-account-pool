# M11 Web Management UI 重设计 — 方案包（kimi-code 实现入口）

> **状态：已批准（2026-07-18，产品责任人）**。方向 C（Instrument），亮/暗双主题。经对抗性审查（1 S1 + 9 S2 全部修复：对比度 token 重定、原型数据真实性、13 态对齐、测试迁移映射、窄屏控件可见性、CSP 主题机制、OAuth 恢复语义）。visual-baselines/ 为批准基线。

本目录是 M11 重设计的完整方案。旧设计（../PRODUCT_DESIGN.md 及现有 web/ 的视觉/IA）**已作废（superseded）**，实现以本目录为唯一设计依据；功能/隐私/性能地板仍以 ../PLAN.md（M11-R01–R14）与 docs/wiki/PHASE3_TEST_PLAN.md 为准。

## 阅读顺序

1. `product-brief.md` — 给谁、解决什么、成功判据、非目标、工程约束
2. `available-data.md` — 45 个 M10 操作的真实响应字段普查（**取数边界，含契约与实现不一致清单**）
3. `flows.md` — 七条关键流程（F1–F7）
4. `wireframes.md` — 导航（7 标签）与页面结构
5. `content-and-states.md` — 字段选取、术语表、13 状态文案模式、Attention 计数取数规则
6. `visual-foundation.md` — 亮/暗 tokens、字体、密度、反目标
7. `screen-specs.md` — 逐页实现契约（组件、状态、data-* 测试锚点、响应式、焦点）
8. `review-rubric.md` — 验收标准（自动化 A–E + 人工门禁 F）
8b. `test-migration.md` — 旧 Playwright 断言 → 新锚点的迁移映射（A3 门禁的执行依据）
9. `prototype/` — 可交互 HTML 样例（视觉真源）：index.html 起步，◐ 切换亮暗
10. `visual-baselines/` — 批准截图基线（实现须与其一致，偏离需获批）

## 实现要点（易错项）

- 技术栈不变：React + TypeScript + Vite，同源哈希资产，由 Node 服务经严格 CSP 提供（禁内联/外链——prototype 里的内联 style/script 仅为样例形式，实现必须抽为构建产物）。
- 复用 `web/src/generated/management-client.ts`（45 操作表）与 `web/src/api.ts` 的协议层逻辑（protection token、If-Match、幂等键、LiveCoordinator、快照缓存）——重写 UI 层，不重写协议层。
- 旧 Playwright 断言迁移到 `data-surface` / `data-surface-state` / `data-action` / `data-nav` 等新锚点（见 screen-specs），产出断言映射表，任何删减需 review。
- 契约三处与实现不一致（SSE resource、health deps、账户 quota 覆盖）按 available-data.md 的实测为准。
- 主题：成对 tokens + `data-theme` + localStorage + prefers-color-scheme 默认；`<meta name="color-scheme" content="light dark">`。
