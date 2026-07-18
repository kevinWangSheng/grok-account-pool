# kimi-code 移交提示词（复制给 kimi-code 使用）

按已批准的设计方案包重新实现本仓库的 M11 Web Management UI（web/ 目录）。

必读（按序）：docs/wiki/modules/M11-web-management-ui/redesign/README.md 及其列出的全部文档。该目录是唯一设计依据；旧设计（PRODUCT_DESIGN.md、现有 web/ 的视觉与 IA）已作废，不要参考其外观与文案。

硬性要求：
1. 保留并复用协议层：web/src/generated/management-client.ts 与 web/src/api.ts 的 protection token / If-Match / 幂等键 / LiveCoordinator / 快照缓存逻辑，只重写 UI 层。
2. 视觉以 redesign/prototype/*.html 的 tokens 与 redesign/visual-baselines/ 截图为准（方向 C，亮/暗双主题，默认跟随系统，◐ 切换）。
3. 数据字段只取 redesign/available-data.md 普查确认存在的字段；注意其中三处契约与实现不一致。
4. 全部 13 种共享状态按 content-and-states.md 实现；测试锚点按 screen-specs.md 的 data-* 契约。
5. 旧 Playwright 套件按 redesign/test-migration.md 迁移，产出逐断言映射勾选表；禁止静默删除断言；axe 检查需亮/暗两主题各跑一遍。
6. 生产 CSP 禁内联脚本：主题引导按 visual-foundation.md 的既定机制处理（构建期内联 + CSP sha256 白名单，或不跨刷新持久，实现记录二选一）。
7. 完成后按 redesign/review-rubric.md A–E 组自验并产出证据包（截图、计时、断言映射表）；F 组人工门禁留给用户执行。

验证命令：npm run web:build；npx playwright test（默认/product/scale 三配置见 playwright*.config.ts）。
