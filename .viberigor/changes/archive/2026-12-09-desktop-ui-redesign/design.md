# Design

## Context

- 前端只有三个文件：`public/ui.html`（外壳，26 行）、`public/ui.css`（95 行，深色单主题）、`public/ui.js`（447 行，字符串模板渲染六个视图，`onAction` 统一派发 `data-action`）。
- 事件靠 `data-action`、`data-name`、`data-mcp`、`data-view` 和控件 `id` 绑定（`ov_scene`、`ov_agent`、`hscene_<name>` 等）。这些是 `onAction` 与 IPC 调用的接线，重做时不能动。
- CSP 为 `default-src 'self'; style-src 'self'; script-src 'self'`：禁止内联 `<style>` 与 `style="..."` 属性。现有模板里的 `style="min-width:200px"`、`<div style="height:14px">` 在这个 CSP 下按规范会被拦截（属性样式不生效），重做时统一换成 class，不再依赖内联样式（阶段 4 在沙箱里实测确认）。
- 相关知识：`.viberigor/changes/archive/` 目前没有 `knowledge.md`，无可引用经验。

## Goals / Non-Goals

**Goals**：浅色（A）与深色（B）两套主题跟随系统明暗；统一的间距、字号、圆角、控件、卡片、表格、标签、日志、提示条；880×600 下不溢出。

**Non-Goals**：不改 IPC、`src/`、`package.json`；不加新页面或功能；不加手动主题开关；不把 `confirm()` 换成自绘对话框；不拆分 `ui.js` 为多文件（见 D6）。

## Decisions

### D1 主题：CSS 变量加 `prefers-color-scheme`

`:root` 定义浅色变量，`@media (prefers-color-scheme: dark)` 覆盖同名变量；`:root { color-scheme: light dark }` 让下拉框弹层、滚动条、复选框等原生部件跟随系统。组件样式只引用变量，不出现颜色字面量（日志背景、危险按钮底色也各有变量）。

| 变量 | 浅色 A | 深色 B | 用途 |
|---|---|---|---|
| `--bg` | `#f6f7f9` | `#0d0f14` | 主区背景 |
| `--surface` | `#ffffff` | `#141821` | 卡片、分区面板 |
| `--side` | `#ffffff` | `#12151c` | 侧栏 |
| `--field` | `#ffffff` | `#0d0f14` | 输入框、下拉框底 |
| `--border` | `#e1e5ec` | `#232937` | 边框、分隔线 |
| `--text` | `#1c2330` | `#e7e9ee` | 正文 |
| `--muted` | `#5f6879` | `#98a1b1` | 次要文字（设计稿的 `#7a8396` 在白底上对比度不足 4.5:1，已加深） |
| `--accent` | `#4f6bff` | `#2dd4bf` | 主按钮、选中项、焦点环 |
| `--on-accent` | `#ffffff` | `#04201c` | 主按钮文字 |
| `--accent-soft` | `#eef1ff` | `#1b2230` | 导航选中底、`.tag.on` 底 |
| `--ok` / `--warn` / `--err` | `#1a7f45` / `#9a6700` / `#c62828` | `#4ade80` / `#fbbf24` | 日志与提示条文字（深色 `--err` 为 `#f87171`） |
| `--ok-bg` / `--warn-bg` / `--err-bg` | 浅底 | 深底 | 提示条底色 |
| `--log-bg` | `#f1f3f7` | `#0b0d11` | 日志面板底 |
| `--shadow` | `0 1px 2px rgb(28 35 48 / 8%)` | `none` | 卡片阴影 |

对比度验收：正文与次要文字对各自背景不低于 4.5:1，按钮文字对按钮底不低于 4.5:1，阶段 5 用脚本或 axe 量取（记入 `verification.md`）。

### D2 外壳

- 侧栏固定 216px：顶部品牌（圆角方块 logo 加 “Skill Registry”）；导航六项，每项一个内联 SVG 图标加文字，选中态为 `--accent-soft` 底加左侧强调线；底部放“项目目录”输入框及其标签（`#projectRoot` 的 `id` 与 `change` 事件保持，占位文字保持“留空=自动检测当前项目”）。
- 主区 `#panel`：内边距 28px，内容最大宽度 960px 居中靠左，竖向滚动。页面标题 `h2.panel-h` 22px。
- 最小窗口 880：侧栏 216 加主区 664，所有网格用 `repeat(auto-fit, minmax(...))`，不出现横向滚动条。
- 图标是 `ui.js` 里一个 `ICONS` 对象的内联 SVG 字符串（`stroke="currentColor"`，24×24 viewBox），不是外部资源，CSP 不受影响。

### D3 通用组件（沿用现有类名，新增只在必要处）

| 组件 | 类名 | 说明 |
|---|---|---|
| 按钮 | `.btn`（主）、`.btn.ghost`（次）、`.btn.danger`（危险） | 高 32px；主=`--accent` 实底，次=描边，危险=`--err-bg` 底加 `--err` 字；`:hover`、`:active`、`:focus-visible`（2px 焦点环）、`:disabled`（降低不透明度，`cursor: not-allowed`）四态 |
| 表单字段 | `.field`（上标签下控件）、`.field.wide`（宽 260px）、`.field.grow`（占满剩余） | 取代模板里的内联 `min-width` |
| 行内勾选 | `label.inline` | 自绘复选框外观用 `accent-color: var(--accent)`，不隐藏原生 input |
| 表单行 | `.row`（flex，`gap: 12px`，`align-items: flex-end`，换行） | 保持类名；分组用 `.group`（一个字段加其按钮，作为不拆行的整体） |
| 卡片 | `.cards` 网格加 `.card`（`.k` 小标签、`.v` 数值） | `minmax(200px, 1fr)`；项目目录卡片用 `.v` 的 `word-break: break-all` |
| 分区 | `.section`（面板：`--surface` 底、边框、12px 圆角、内边距 18px），`.section > h3` 14px 加粗，不再用下划线 | |
| 表格 | `table` | 表头 12px 灰色大写感（`--muted`，字重 600），行高 40px，行分隔线，`tr:hover` 浅底，数字与版本用等宽数字 `font-variant-numeric: tabular-nums` |
| 标签 | `.tag`、`.tag.on` | 胶囊；`.on` 为 `--accent-soft` 底加 `--accent` 字 |
| 提示 | `.tip` | 信息条，左侧强调线 |
| 日志 | `.log`（等宽，`--log-bg` 底，圆角 8px，最大高 320px），`.o`/`.w`/`.e` 三色 | 结构不变 |
| 空状态 | `.muted`（保持现有“暂无 harness”“无发现”文案）加 `.empty` 居中虚线框 | |

### D4 反馈区（`pendingLog` 机制不变）

`state.pendingLog` 仍是 HTML 字符串，`flash(text, cls)` 仍生成 `<span class="o|e|w">`，`render()` 仍把它放在页面最前并在显示一次后清空。变化只在样式与包装：

- `render()` 的 `head` 包装成 `<div class="log feedback">…</div>`，不再用内联 `style` 的占位 div，改由 `.feedback { margin-bottom: 16px }`。
- `.feedback` 里只含一个 `.o/.e/.w` 单行时（`flash` 产生的），用提示条样式（左侧强调线加状态底色）；含多行日志时保持日志面板样式。实现：`flash` 生成的 span 外层多一个 `.log.flash` 类，由 CSS 区分，无需改调用点。
- `setAgent` 确认后注入的“正在重启应用，请稍候…”提示继续用 `.tip`，文案与注入方式不变；禁用态通过 `:disabled` 样式体现。

### D5 六个页面的版式

1. **概览**：标题；8 张指标卡中保留现有 7 张（当前 Agent 卡片含来源标签；不新增“技能”数卡，因为 `getState` 没有该字段）；“快捷设置”分区：场景、模式、链接各是一个 `.group`（下拉加其按钮），“共享注册表”勾选加其“设置”按钮为一组；分隔线之后是 Agent 切换组（下拉、主按钮“切换并重启”，显式指定时的 `.tip` 说明在其下方）。所有 `id` 与按钮文案不变。
2. **初始化**：标题；现有 `.tip` 说明放在分区上方；分区内两个勾选加主按钮“运行”；结果日志出现在页首（`pendingLog`）。
3. **技能**：标题；“注册表技能（n）”表（名称/版本/订阅，订阅用标签）；“生效技能视图（n）”表加其警告日志；“添加订阅”与“移除订阅”两个分区，字段布局为名称（`.field.wide`）、场景、项目级勾选、按钮；“同步视图”分区（四个勾选加按钮）；“定位与诊断”分区。原先两个 `h3`（添加、移除）挤在同一分区，改为各自分区，文案不变。
4. **Harness**：标题；“新建”分区；“现有（n）”下每个 harness 一张卡片，卡片头部是名称、“激活”标签、一行“场景 · 模型 · MCP 标签（带 ×）”摘要；卡片内三个编辑组（场景、模型、加 MCP，各一个 `.group`），底部操作栏：左侧 dry-run 勾选，其后“切换”（主）“回滚”（次），“删除”（危险）靠右。按钮与 `data-*` 不变。
5. **MCP**：标题；“已注册（n）”表，类型为标签，详情列用 `.sub` 并允许折行，“删除”为危险小按钮；“新增”分区按两列网格排版（名称与类型一行，command 与 args 一行，env 与 headers 两个文本域一行，url 与描述与“添加”一行），字段与 `id` 不变。
6. **诊断**：标题；每条发现一块 `.log` 卡片，首行 `.o` 带圆点，其余为日志行；无发现时空状态。

### D6 `ui.js` 的改动范围

只改模板字符串与少量辅助函数（`ICONS`、导航渲染、`render` 的 `head` 包装），不重构 `onAction` 与状态。`onAction` 内 `call(` 的方法名与参数结构一行不改；若模板调整导致某个 `val('id')` 取值方式必须变，视为接口变化回到本设计修订。不拆多文件：拆分会引入新的脚本加载与 CSP 面，对本任务没有收益。

### D7 行尾与编码

`public/ui.html`、`ui.css`、`ui.js` 保持 CRLF；用能保持行尾的方式编辑并在提交前用 `file` 核对。

### D8 验证方式

- **IPC 不变**：静态比对（`git diff` 中 `call(` 的方法名、参数键无增减）；运行比对：新增 `evidence/walkthrough-ui.mjs`，沿用 `archive/2026-12-09-desktop-agent-detection/evidence/launch-sandbox.mjs` 与 `probe-startup.mjs` 的做法（`--remote-debugging-port`，临时目录覆盖 `USERPROFILE`、`HOME`、`APPDATA`、`LOCALAPPDATA`），用 CDP 按固定脚本点击各控件，每步后对沙箱目录做文件快照。脚本先在重构前的提交（本任务起点）上跑一次作为基准，再在改后跑，两份快照逐步比对。
- **截图**：同一脚本用 CDP `Emulation.setEmulatedMedia` 分别模拟浅色与深色，对六个页面各截一张，并用 `Emulation.setDeviceMetricsOverride` 设 880×600 检查溢出（`document.documentElement.scrollWidth <= clientWidth`）。
- **主观验收**：把截图发给用户看，用户在沙箱窗口里亲自看一遍。

## Risks / Trade-offs

- 改动面覆盖全部页面，容易漏掉某个控件。缓解：保留所有 `id` 与 `data-action`；走查脚本逐控件覆盖；静态比对。
- 内联样式在 CSP 下的实际行为尚待实测。缓解：设计上已完全不依赖内联样式。
- `prefers-color-scheme` 在 Electron 中跟随系统设置，用户在系统里切换时界面即时变化；没有手动开关，是已确认的范围。
- 与 `desktop-agent-detection` 的 `ui.js` 概览页改动叠加：本任务重写概览模板时必须逐项保留其行为（来源标签、`agentControls`、确认框、禁用逻辑、降级）。阶段 4 开始前先确认该任务的走查已完成并提交。

## Compatibility

不改 IPC、数据与配置文件；仅静态资源变化。`localStorage` 键 `sr_projectRoot` 不变。

## Regression Scope

`test/` 不覆盖前端，`npm test` 与 `npm run build` 作为不退化的保险；主要回归手段是 D8 的沙箱走查：六个页面、全部 `data-action`、`getAgents` 降级与显式指定两种状态（沿用 `probe-startup.mjs` 的 (f)(g) 情形）。

## Rollback

只涉及三个静态文件，任一提交都可单独 `git revert`；未改 `src/`，无数据迁移。

## Open Questions

无会改变实现的未决问题。每页副标题文案（设计稿里的“当前 Agent 与场景的整体状态”）不加，避免新增文案。

## 任务拆分预告（阶段 3 细化）

1. 主题变量、外壳、通用组件（`ui.html`、`ui.css`、`ICONS` 与导航）。
2. 概览与初始化页。
3. 技能、MCP、诊断页。
4. Harness 页。
5. `walkthrough-ui.mjs` 基准与改后走查、截图、用户验收。
