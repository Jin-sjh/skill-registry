# Proposal

## Why

桌面端界面是深色背景加简单表格与表单，间距、层级、控件风格都朴素，用户反馈“有点丑”（I-006）。用户没有指出具体哪一处，选择整体重做。

## Classification

- **Type**: refactor（只改外观，不改行为）
- **Level**: L2。复杂度 C2：`public/ui.html`、`public/ui.css` 重写，`public/ui.js` 的六个页面模板与少量渲染辅助函数重写，范围集中在前端三个文件。风险 R1：不改 IPC、不改业务文件，写入链路不动；但改动面覆盖全部页面，容易漏掉某个控件或事件，需要逐页走查。取较高者 L2。
- 不改变任何对外行为，`change.yaml` 设 `skip_specs: true`，不写规格变更。

## What Changes

- **视觉方向（已由用户确认）**：A 浅色清爽（白底卡片、蓝紫强调）与 B 精致深色（深底、青绿强调）两套主题都做，用 CSS 变量实现，跟随系统明暗（`prefers-color-scheme`），不提供手动切换开关。设计稿截图见本次会话。
- 整体换新：侧栏（品牌、图标导航、项目目录输入）、页面标题与副标题、指标卡片、分区面板、表单控件（输入框、下拉框、复选框、按钮的主次危险三级）、表格、标签、日志区、空状态、禁用态与焦点态。
- 反馈区：现有的“操作日志/提示块”改为样式统一的提示条与日志面板，仍沿用 `state.pendingLog` 机制。
- 表单布局：快捷设置、添加订阅、同步、Harness 卡片、MCP 新增等横排大杂烩改为分组网格，窗口缩到最小宽度 880 时不溢出。
- 图标用内联 SVG 或字符，不引入图标库、字体或任何新的运行时依赖；CSP（`default-src 'self'`）保持不变，不使用内联样式脚本之外的新来源。
- 保留现有的 `confirm()` 确认框，不改交互形式。

## Existing Behavior To Preserve

- `window.api.call(method, params)`（`src/electron/preload.cts`）与 `src/electron/api.ts` 的全部方法、参数与返回结构不变；`ui.js` 发出的 IPC 方法、参数名、调用顺序与现在一致。
- 六个页面（概览、初始化、技能、Harness、MCP、诊断）与侧栏项目目录的功能与现在一致：每个 `data-action` 及其处理逻辑、控件 `id`（`ov_scene`、`ov_agent`、`sk_name`、`hscene_<name>` 等）、`localStorage` 的 `sr_projectRoot` 保持不变。
- 全部中文文案的语义不变（允许为排版调整标点与换行，不改词义，不增删功能性提示）。
- Agent 切换区的行为不变：显式指定时禁用并说明、确认框文案、确认后禁用全部操作并显示“正在重启应用”、`getAgents` 失败时降级（依据：`desktop-agent-detection` 的 spec 与提交 2b08622）。
- 所有动态内容仍经 `esc()` 转义后拼入模板。
- 窗口尺寸约束（1120×780，最小 880×600）不变。

## Acceptance Criteria

1. 六个页面在沙箱 Electron 中逐页渲染，浅色与深色（沙箱里切换系统/`prefers-color-scheme` 模拟）各一份截图，均无溢出、截断与不可读的对比度问题；窗口 880×600 下无横向滚动。
2. 逐页逐控件走查：概览（切换场景、模式、链接、共享注册表、Agent 切换含确认框与取消）、初始化（预览与应用）、技能（添加、移除、同步、定位、诊断）、Harness（创建、设场景、设模型、加/移除 MCP、切换 dry-run、回滚、删除）、MCP（新增 stdio 与 remote、删除）、诊断，每个操作的 IPC 调用与走查前一致（对比方式：沙箱 HOME 文件快照或 IPC 调用记录，写入 `verification.md`）。
3. `ui.js` 中的 IPC 方法名与参数结构经静态比对与重构前一致（`git diff` 中 `call(` 的方法名、参数键无增减）。
4. 未新增运行时依赖：`package.json` 的 `dependencies` 无变化，`public/` 下无新增外部资源引用，CSP 未放宽。
5. `npm run build` 通过，`npm test` 不新增失败、跳过数不增加；CLI 基线不受影响（未改 `src/`）。
6. 用户在沙箱窗口中看过后认为观感明显改善（主观验收，记入 `verification.md`）。

## Capabilities

### New Capabilities
None。

### Modified Capabilities
None。只改外观，不改能力。

## Impact

- 修改：`public/ui.html`、`public/ui.css`、`public/ui.js`（CRLF 行尾保持）。
- 不改：`src/`（含 `preload.cts`、`api.ts`、`main.ts`）、`package.json`、测试。
- 与进行中的 `desktop-agent-detection` 任务的关系：该任务的 4.3 沙箱走查尚未完成，且刚改过 `ui.js` 概览页。本任务在阶段 4 开始前先确认该走查已结束并提交，期间只写文档、不改 `public/`。

## Assumptions

- 只做样式与结构重写，不新增页面、不新增功能（不加搜索、排序、深浅色手动开关）。
- 系统字体栈（Segoe UI、system-ui），不嵌入字体文件。
- 沙箱走查用 `.viberigor/changes/archive/2026-12-09-desktop-agent-detection/evidence/launch-sandbox.mjs`；这是另一个任务的证据文件，本任务只引用，不修改。
