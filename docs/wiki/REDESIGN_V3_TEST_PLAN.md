# REDESIGN_V3 验证与测试规划

配套 `REDESIGN_V3_CODEXLB.md`。原则:以新 UI 为准重建,不背旧断言的债;每一步实施切分
(V3 §8)都有对应的验证出口,不允许"实现完了再补测试"。

## 0. Spike 验收(实施第 1 步的出口条件)— 结果:全部通过(2026-07-19)

- 实测:`web/spike.html` 独立入口(Tailwind v4 + shadcn 式 Button/Badge + lucide +
  recharts 面积图/环形图),经 `web-assets.mjs` 严格 CSP 服务,Playwright 冒烟
  light/dark 双主题 0 CSP 违例、0 console error,hover Tooltip 亦无违例;
  主应用 `/` 入口在新构建下正常挂载。
- 体积基线:改造前 gzip JS 94.6KB / CSS 4.9KB → 改造后主 bundle gzip 96.3KB
  (react 60.8 + index 35.5),spike 页 +12.2KB,recharts 懒加载 chunk 104.5KB gzip。
  均 <300KB。
- 真机目检:经真实 Chrome(codex 浏览器代检)复核——渲染/badge/双图可见、
  CSP 违例 0、light/dark 切换正常、tooltip 正常、console 无 error。

- Tailwind v4 + shadcn 接入后 `vite build` 成功,产物无内联 style/script,
  在现有 `web-assets.mjs` 严格 CSP 下页面正常渲染(手动 + Playwright 冒烟各一次)。
- recharts 渲染一张面积图 + 一张环形图,记录 CSP 是否拦截:
  - 通过 → 图表方案定为 recharts;
  - 拦截 → 二选一并写入 V3 §6:放宽 style-src(仅 style,script 仍严格)或手写 SVG。
- 产物体积记录基线(现约?KB → 新增依赖后),gzip 后主 bundle 超 300KB 需说明。

## 1. 测试分层

**L1 构建/静态(每次 CI)**
- `tsc --noEmit`、`vite build`。
- CSP 合规检查脚本:扫 dist 产物确认无 `style=`/`<script>` 内联注入(对 recharts 结论生效后调整)。

**L2 功能 e2e(Playwright,沿用现有 config 体系,fixture 数据)**
按页组织,每页覆盖「渲染 → 交互 → 写操作 → 错误态」:
- Shell:5 项 pill 导航路由切换、旧路由(`/activity/usage` 等)重定向、主题 light/dark/auto
  切换与持久化、隐私模式模糊开关、StatusBar last-sync 随 SSE 更新。
- Dashboard:KPI 卡数值来自 dashboard snapshot、账户卡片/列表视图切换并持久化、
  Recent requests 行点击开 Dialog、事件流追加。
- Accounts:列表排序/搜索/状态过滤、`?selected=` 深链、详情操作全覆盖
  (Rename、Weight、Drain、Disable/Enable、Reauthorize 流程、Remove 二次确认)、
  写冲突(If-Match 409)与只读态的错误呈现。
- Activity/Requests:筛选(state/routeClass/时间)、Rows 页大小分页、Dialog 详情
  (Attempts 表 + Timeline)、Export JSONL。
- Activity/Sessions:sessions/migrations 切换、详情关联跳转。
- Usage:时间区间切换、面积图/环形图渲染(SVG 存在性 + 关键数值)、unknown 值显式展示
  (不出现伪造百分比)、Quota history。
- System:Settings 读写、Backups 创建/下载/恢复 stepper、Diagnostics。
- 全局错误态:后端不可达、契约不兼容 gate、SSE 断连重连提示。

**L3 可视基线(Playwright screenshot)**
- 矩阵:{Dashboard, Accounts, Accounts-detail, Requests, Usage, System-settings}
  × {light, dark} × {桌面 1280, 窄屏 390} ≈ 24 张,存 evidence 目录作为 V3 新基线。
- 旧 Direction C / V2 基线全部作废删除。

**L4 无障碍(@axe-core/playwright)**
- 每页双主题跑 axe,serious/critical 零违例。
- 专项:badge 不以颜色为唯一状态载体(文字断言)、图表有文字替代(表格并存)、
  焦点可达(Dialog/Sheet 焦点圈闭)。

**L5 真机 walkthrough(人工,对应现有 task #16)**
- 连真实后端与真实账户池过一遍主 journey:看池子状态 → 定位一个异常账户 → 处理
  (reauth/drain)→ 查它的请求与用量。通过标准:全程不需要看代码或文档就能完成。

## 2. 选择器与数据约定

- 稳定锚点沿用 `data-surface` / `data-action` / `data-nav` / `data-metric` 属性方案
  (约定继续用,具体值按新 UI 重新定义),测试禁止用 class/文案做选择器
  (文案断言除外)。
- e2e fixture:mock 45 操作的最小数据集,覆盖 6 种账户状态、unknown quality、
  空池、单账户、50+ 账户分页四种池子形态。

## 3. 节奏(与 V3 §8 实施切分对齐)

| 实施步 | 验证出口 |
|---|---|
| 1 Spike | §0 全过 |
| 2 布局壳 | Shell e2e + axe |
| 3 Accounts | Accounts e2e + 截图 ×4 |
| 4 Dashboard | Dashboard e2e + 截图 |
| 5 Activity | Requests/Sessions e2e |
| 6 Usage | Usage e2e + 图表断言 + 截图 |
| 7 System | System e2e |
| 8 收尾 | 全量 L1–L4 绿 + 旧基线/旧断言清理完毕 → 提请 L5 人工 walkthrough |
