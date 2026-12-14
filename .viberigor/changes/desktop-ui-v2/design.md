# Design

## Context

- 现状：`src/electron/api.ts`（341 行）把 IPC 方法映射到单 Agent 的 SDK client，仍含胶水逻辑（`syncOutputApi`、`harnessUseApi` 等）与旧方法名（`harnessUse`、`setScene`、`setAgent` 等，共 30 个）；`public/ui.js` 494 行，六页的渲染与事件都在一个文件里；`main.ts` 启动时确定一个 Agent，`setAgent` 写“记住的选择”并重启应用。
- 已交付的底座：`createWorkbench`（多 Agent 的 `use`、`sync`、`add`、`remove`、`agents()`）、`client.scene.*`、`client.mcp.*`、`client.config`、`client.agent`、`client.projects`（登记表的 list、add、remove）、`client.migrate`（含 `notice()`）、`client.doctor`、`client.backups`、`client.registry`。`use --dry-run` 已逐 Agent 返回将发生的同步与投影。没有单 Agent 的 `scene.pin/unpin`，项目固定经 `createWorkbench().use(场景, { scope: 'project' })`。
- 约束：CSP 为 `style-src 'self'`（模板不写内联 `style`）；主题与对比度沿用已达成的 4.5:1；进程全局只在入口文件读取，由 `static-guards.test.ts` 强制；`api.ts` 的直接导入只能来自 SDK 入口与 `agents/resolve.ts`。
- 引用的归档经验：
  - `2026-12-09-desktop-agent-detection/knowledge.md`：模块加载时固定的全局状态不能在运行期切换。本设计把“作用于全部检测到的 Agent”建在 `createWorkbench` 的运行期解析上，不再依赖启动时固定的 Agent 来做场景操作；仍用启动时的默认 Agent 只回答“单 Agent 的只读展示”，因此不引入新的模块加载副作用，`main.ts` 的静态闭包测试保持不变。
  - `2026-12-09-desktop-ui-redesign/knowledge.md`：界面改动先写沙箱走查脚本、保留 `id` 与 `data-*` 骨架做比对、对比度用公式量取、不写内联样式。本设计沿用走查与对比度脚本；因为页面结构有意重划，旧的“逐步比对新旧”改为“新走查脚本自己的断言”，旧走查保留作主题与外壳不回退的基线。

## Goals / Non-Goals

**Goals:**

- 六个页面按提案的职责实现；界面只渲染，校验与业务规则来自 SDK。
- `api.ts` 成为薄封装：IPC 方法与返回值直接映射 SDK，不含业务逻辑。
- 失败必显原因；破坏性操作先预览再确认；常驻范围条；项目列表只用已登记项目。
- 场景切换作用于全部检测到的 Agent，预览与结果逐 Agent 显示。

**Non-Goals:**

- 指令文件、知识库、环境变量三个配置面（`scene-facets`），界面不显示、不占位。
- 项目自动发现、新的 SDK 业务能力（缺口记为问题，不在本变更里补）。
- macOS 与 Linux 的界面适配（首版 Windows）。
- 重做主题与外壳样式。

## Impact Analysis

- **Direct changes**: `src/electron/api.ts`（重写为薄封装，约 30 个旧方法替换为按页面分组的新方法）、`src/electron/main.ts`（去掉 `setAgent` 的重启分支）、`src/electron/preload.cts`（不变，仍只暴露 `window.api.call`）、`public/ui.html`、`public/ui.css`（增量）、`public/ui.js`（拆成入口加按页模块）；`test/api-*.test.ts` 按新方法重写，新增页面级 IPC 测试；`.viberigor/` 下新的走查与检查脚本。
- **Upstream / downstream and interfaces**: 只依赖 SDK 入口，不改 SDK 的公共表面（如发现缺口，记入范围外问题并改走已有方法）。IPC 方法名属桌面端内部契约（提案标为 BREAKING，仅限桌面端内部），无外部调用方；`getAgents` 保留，因为 `desktop-agent-selection` 规格要求它继续返回原字段。
- **Existing data and state**: 不改任何配置、锁、视图的文件格式。`agent-choice.json`（记住的选择）不再被界面写入，仍被启动解析读取，旧用户的选择继续生效；文件不删除。打开应用时若有未迁移的旧配置，界面提示并提供迁移入口（预览、确认），不静默迁移。

## Decisions

**D1 IPC 分组与薄封装。** 新方法按页面分组并直接映射 SDK：`workbench.state`（Agent 一行状态、当前场景、迁移提示）、`workbench.use`（`dryRun` 决定预览或执行）、`projects.list/add/remove`、`scene.*`（list、show、add、remove、rename、setModel、addMcp、removeMcp、capture、export、import）、`library.*`（list、why、install、import、checkUpdate、update、uninstall、orphans）、`mcp.*`、`agents.*` 与 `settings.*`、`health.check/fix`、`backups.list/preview/restore`。`api.ts` 内只做“取 SDK 对象、调用、把 `SdkError` 与业务失败状态转成 `{ ok:false, error }`”，不拼装多步流程。依据：提案验收 9，`grep` 核对。
- 备选：保留旧方法名只改内部实现。否决：旧方法名绑着旧模型（`harness*`、隐式建场景），留着会继续误导页面写法；它们只被 `public/ui.js` 调用，一次替换无外部兼容负担。

**D2 页面拆分。** `public/ui.js` 拆成 ES 模块：`ui.js`（入口、路由、范围条）、`core.js`（`call`、错误展示、确认对话框、转义）、`pages/workbench.js`、`pages/scenes.js`、`pages/library.js`、`pages/mcp.js`、`pages/agents.js`、`pages/health.js`。`ui.html` 用 `<script type="module">`，同源脚本满足 `script-src 'self'`。依据：单文件已近 500 行，六页重划后会翻倍。
- 备选：打包工具。否决：项目运行时依赖只有两个，不为界面引入构建链。

**D3 预览与确认。** 预览数据由 SDK 提供，不在界面推导：切换场景先调 `workbench.use(scene, { dryRun: true })`，渲染逐 Agent 的将新增/移除（技能、MCP、模型）；确认后调同一方法 `dryRun: false`。同一套 `core.js` 的确认对话框用于卸载、恢复、覆盖、固定与取消固定。验收 2 用沙箱对比“预览列出的变更”与“确认后实际变更”。
- 备选：界面自己 diff 视图目录。否决：重复业务规则，且与 CLI 预览会不一致。

**D4 范围条与项目。** 范围（全局或某个项目）是渲染层状态，随每次 IPC 调用传 `projectRoot`；选项来自 `projects.list`（`client.projects.list`），添加走目录选择加校验（路径存在、含或可建 `.skills.toml` 由 SDK 判断），移除只取消登记。每个项目显示它固定的场景或“跟随全局”。范围切换后所有页面重新取数。取消固定与固定都走 `workbench.use(…, { scope: 'project' })`。
- 备选：把范围写进持久化设置。否决：范围是会话态，写文件会引入新的状态文件。启动默认全局。

**D5 错误与反馈。** `core.js` 的 `call` 统一处理：IPC 抛异常、`ok:false`、`SdkError`（带 `code`）都转为页面顶部的错误条，显示原因与错误码，不再停在上一页；`render()` 外层 try/catch，失败时页面显示“加载失败：原因”并保留重试按钮。验收 3 用损坏的 `config.toml` 与 `workbench.toml` 构造。

**D6 Agent 选择。** 删除 `setAgent` 的界面入口与 `main.ts` 的重启分支；`getAgents` 保留并返回原字段（`current`、`profiles`、`source`、`agents`）。启动解析顺序不变（显式 > 记住的选择 > 第一个已检测到 > 兜底），记住的选择文件变为只读的历史输入。工作台页每个 Agent 一行，不再有下拉与重启按钮。`desktop-agent-selection` 规格：删除“在界面中选择并记住 Agent”与“概览页的 Agent 区块”两条（后者改为工作台的每 Agent 一行，写进 `desktop-workbench`），其余三条保留。
- 备选：连同“记住的选择”整体删除。否决：会让已有该文件的用户的当前 Agent 悄悄改变；是否彻底移除留给以后，需先确认没有依赖它的流程。

**D7 迁移提示。** `workbench.state` 带 `migration` 可选字段（来自 `client.migrate.notice()`）；工作台与场景页顶部显示提示，按钮走 `migrate.run` 预览、确认后 `--apply`；回看备份走 `backups.list`。这是 scene-model 里约定“IPC 暂不加 migration 字段”之后在本变更里补上的字段。

**D8 单 Agent 与多 Agent 的取数。** 场景、MCP 库、项目登记、设置是共享数据，经启动默认 Agent 的 client 读取即可；各 Agent 的生效与链接状态、投影状态经 `createWorkbench().agents()` 的 `forEach` 逐个取；切换、同步、技能增删经 `createWorkbench`。`api.ts` 持有一个 `Workbench` 与一个 `Client` 的缓存（沿用现有缓存方式）。

**D9 测试策略。** 每个 IPC 方法有沙箱用户目录下的测试（沿用 `api-*.test.ts` 的夹具，改为调新方法）；`static-guards` 增加“`api.ts` 不直接导入底层模块”（已有）与“`public/` 脚本不含内联 `style` 与 `on*=` 属性”的断言；新沙箱走查 `walkthrough-ui-v2.mjs` 用 CDP 驱动真实 Electron，同时覆盖四个用户目录环境变量，不触碰真实目录，不按进程名结束 Electron；对比度与溢出沿用 `check-ui.mjs`。

## Compatibility

- 文件格式不变；旧桌面端会话内的 IPC 不存在跨版本调用，方法替换无兼容窗口。
- CLI 与 SDK 的公共表面不变。
- `getAgents` 的返回字段不变（`desktop-agent-selection` 规格保留）；`setAgent` 移除，桌面端内部方法，无外部调用方。
- 旧用户的记住选择继续生效（D6）。

## Regression Scope

- `test/api-characterization.test.ts`、`api-harness-characterization.test.ts`、`api-agents.test.ts`、`api-scene-model.test.ts`：因方法名替换需要重写，每处修改在 verification.md 写明原因。
- `static-guards.test.ts`、`service-agents-boundary.test.ts`（`main.ts` 静态闭包）、`legacy-output` 与两份 v2 基线（CLI 未改，应无差异）。
- 旧界面走查 `walkthrough-ui.mjs` 的主题、深色、溢出检查；新走查覆盖新页面。
- 全量 `npm test` 与 `npm run build`。

## Rollback

- 代码层：整个变更在一个 PR 内，`git revert` 该合并提交即可回到旧界面与旧 IPC，无数据迁移，用户文件不受影响。
- 数据层：界面不引入新文件格式；唯一的写入是已有的 CLI 同等操作（切换、固定、迁移、卸载、恢复），这些操作各自有备份或预览，沿用现有恢复手段。

## Checkpoints

- **C0**：IPC 薄封装骨架——`api.ts` 重写、旧方法替换、`core.js` 与路由骨架、范围条、错误条；`api` 层测试与静态守卫通过。停下确认。
- **C1**：工作台页（每 Agent 一行、场景切换预览与确认、首次引导、迁移提示）。
- **C2**：场景页（四种创建方式、按面编辑、项目固定、导入导出）。
- **C3**：技能库页与 MCP 页。
- **C4**：Agent 与设置页、健康与备份页。
- **C5**：真实 Electron 沙箱走查、对比度与溢出检查、规格同步前的自查；写入 verification.md。

每个检查点结束停下，等用户确认后再进入下一个。

## Risks / Trade-offs

- [方法名整体替换，界面与 IPC 必须同时改，中途状态不可运行] → C0 一次完成 IPC 与路由骨架，页面逐个接入，每个检查点都能启动并走通已接入的页面；未接入页面显示“重做中”之类的占位会被走查脚本发现并在 C5 前清零。
- [预览与实际结果不一致造成误操作] → 预览与执行走同一 SDK 方法的 `dryRun` 开关，沙箱对比。
- [真实 Electron 走查脆弱、耗时] → 沿用已验证的 CDP 脚本骨架；只在 C5 与各检查点的必要页面运行。
- [SDK 缺口（例如单 Agent 的固定方法）逼出界面内的业务逻辑] → 遇缺口停下，改走已有方法或记入范围外问题，不在界面里补逻辑。
- [项目目录选择在 Electron 里需要主进程的对话框] → 经 `main.ts` 增加一个只返回路径的 IPC（`dialog.showOpenDialog`），业务校验仍在 SDK。这是 `main.ts` 的新增点，需保持其静态闭包不含 `api.js`。

## Open Questions

- 是否彻底移除“记住的选择”文件的读取：本变更保留，之后如要移除另立任务。
- 技能库“各 Agent 是否生效”的列在 Agent 数多时的显示方式（折叠或图标），实现时按走查截图定。
