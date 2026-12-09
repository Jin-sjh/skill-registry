# 项目概况

每条信息标明来源；没有验证过的放进最后一节，不混在前面。

## 项目是什么

pnpm 式的 agent 技能注册表 CLI（`skill-registry-cli` 0.1.0）：用一份内容真源（registry）加全局/项目两层 symlink 视图，再用“场景”（scene）决定每层暴露哪些技能，统一管理 WorkBuddy、CodeBuddy、Claude Code 等编码 agent 的技能集合。附带 harness 功能，可把 MCP 与模型预设投影到各 agent 的配置文件。另有 Electron 桌面端。面向使用这些 agent 的开发者本人。
依据：`package.json` 的 `description`、`README.md` 第 1 节。

## 技术栈

| 类别 | 使用的技术与版本 | 依据（文件或命令） |
|---|---|---|
| 语言 | TypeScript ^5.6，严格模式，ESM（`"type": "module"`） | `package.json`、`tsconfig.json` |
| 运行时 | Node.js（本机 v24.21.0）；桌面端 Electron ^33.4.11 | `package.json`，`engineering.md` 环境记录 |
| 运行时依赖 | `smol-toml` ^1.3.0（唯一的运行时依赖） | `package.json` `dependencies` |
| 开发依赖 | `tsx` ^4.19.0（开发运行）、`vitest` ^2.1.0（测试）、`@types/node` ^22 | `package.json` `devDependencies` |
| 构建产物 | `dist/`（`tsc`，`bin` 与 `main` 指向这里） | `package.json`、`.gitignore` |
| 桌面界面 | 原生 HTML/CSS/JS（`public/ui.html`、`ui.css`、`ui.js`），无前端框架 | `public/` 目录、`src/electron/main.ts` |

## 目录与代码地图

| 路径 | 职责 | 入口或关键文件 |
|---|---|---|
| `src/index.ts` | CLI 入口与全部子命令（约 840 行） | `main` 分派；`cmdHarness*`、`cmdStore`、`sync` 等 |
| `src/agent.ts` | 解析全局 `--agent` 或 `SKILLS_AGENT`，给出当前 agent 的 profile | `AGENT_PROFILE` |
| `src/profiles.ts` | agent 描述符表：内置 7 个（workbuddy、codebuddy、claude-code、codex、gemini、copilot、trae），可由 `~/.config/skills/agents.toml` 追加或覆盖 | `BUILTIN`、`resolveProfile`、`allProfiles` |
| `src/config.ts` | 全局 `config.toml` 与项目 `.skills.toml` 的读写；路径常量；项目根查找 | `loadConfig`、`saveConfig`、`findProjectRoot` |
| `src/registry.ts` | 扫描真源目录（`<registry>/<name>/<version>/SKILL.md`），迁移与并表 | `listSkills`、`getSkill`、`planMigrate`、`migrateLegacyRegistries` |
| `src/resolver.ts` | 按订阅解析依赖（lenient 跳过缺失，strict 报错），合并全局与项目订阅 | `resolveSubscriptions`、`resolveContext` |
| `src/materialize.ts` | 把解析结果物化为视图：备份、prune、symlink（dir 或 contents）或复制 | `backupView`、`materialize`、`restoreView` |
| `src/lock.ts` | 写 `.skills.lock`；读写 `harness.lock`（损坏时报错） | `writeLock`、`readHarnessLock`、`writeHarnessLock` |
| `src/harness.ts` | 把 MCP 与模型投影到 agent 配置文件（合并重建，先备份） | `projectMcp`、`projectModel`、`harnessRestore` |
| `src/version.ts`、`src/yaml.ts` | 版本范围判断；SKILL.md frontmatter 解析 | `satisfies`、`parseDep`、`parseFrontmatter` |
| `src/crypto.ts`、`src/doctor.ts`、`src/types.ts` | 哈希（条目 hash）、依赖扫描、共享类型 | `src/types.ts` 中的 `LockFile`、`HarnessLock` 等 |
| `src/electron/main.ts` | 桌面端主进程，创建窗口，注册 IPC `api` | `ipcMain.handle('api', …)` |
| `src/electron/api.ts` | 桌面端 API 分派（约 570 行），与 CLI 共用 `materialize`、`resolveContext`、`writeLock` 等 | `dispatch(method, params)` |
| `src/electron/preload.ts` | 预加载脚本，向渲染进程暴露 API | — |
| `public/` | 桌面端界面 | `ui.html`、`ui.js`（约 400 行）、`ui.css` |
| `test/` | vitest 测试，8 个文件 | `harness.test.ts`、`materialize.test.ts`、`lock.test.ts` 等 |
| `docs/` | 设计草稿与调研：harness 切换 RFC、多 agent 扩展 RFC、调研计划 | `docs/RFC-harness-switching.md` 等 |
| `README.md` | 完整使用手册（16 节），是行为规格的主要来源 | 第 2 节存储结构、第 7 节 prune、第 9 节安全与回滚 |
| `CLAUDE.md`、`.viberigor/` | 工程流程与规则入口（接入产物，提交 89f01f9） | `.viberigor/rules/project.md` |
| `.claude/skills/`、`skills-lock.json` | 项目内安装的 39 个 `vr-` Skill（接入产物） | `skills-lock.json` |
| `.codebuddy/plans/` | 一份已提交的计划文件（harness 切换） | `.codebuddy/plans/harness-switching_69576d02.md` |

## 运行、构建与测试

| 目的 | 命令 | 实际运行结果 |
|---|---|---|
| 安装依赖 | `npm install`（`npm ci` 因 lock 历史镜像地址被拒，已在 `d1c575f` 修正，尚未用 `npm ci` 在本机重验） | 2026-12-06 用 `npm install --no-package-lock --ignore-scripts` 安装成功；`npm ci` 结果见未验证事项 |
| 构建与类型检查 | `npm run build`（`tsc` 严格模式，输出 `dist/`） | 2026-12-08 运行，无错误输出 |
| 测试 | `npm test`（`vitest run`） | 2026-12-08 运行：8 个文件通过，50 个用例通过，2 个跳过（symlink 权限相关，本机无权限） |
| 开发运行 CLI | `npm run dev -- <参数>`（`tsx src/index.ts`） | 未运行 |
| 桌面端 | `npm run app:dev`（`electron .`）；`npm run app` 先构建再启动 | 未运行 |
| Lint | 未配置（`package.json` 无 lint 脚本） | — |
| CI | 仓库内无 `.github/` 等 CI 配置 | 由 `git ls-files` 与目录检查确认 |

## 核心业务链路

1. **切换场景（`skills use <scene>`，CLI 与桌面端 `setScene`/`sync`）**
   `index.ts` 读 `config.toml`（`config.ts`）→ `resolveContext`（`resolver.ts`，依据 `registry.ts` 的 `listSkills`）得到全局与项目的有效技能集 → `backupView` 备份当前视图 → `materialize`（`materialize.ts`）按 `linkStyle` 重建视图（dir 为整目录 symlink，contents 为真实目录加文件级 symlink，失败时退化为复制并如实标注）→ `writeLock`（`lock.ts`）写 `.skills.lock`。
   依据：`src/index.ts` 第 75–78、108–143 行；`src/electron/api.ts` 第 73、108–111、152–159 行。

2. **技能解析**：真源位于 `~/.skills-registry`（`share_registry` 为真时的默认值，见 `config.ts` `resolveRegistryDir`），各 agent 的视图目录由 profile 决定（如 `~/.claude/skills`）。依赖按 `depends_on` 递归解析，lenient 模式下跳过缺失依赖并警告。
   依据：`src/registry.ts`、`src/resolver.ts`。

3. **harness 投影（`skills harness use <name>`）**
   读 `config.toml` 的 `[harness.<name>]` → 切换 scene（链路 1）→ `projectMcp` 合并重建目标 `.mcp.json`（只移除上次 `harness.lock` 记录的受管 server，保留手写项）→ `projectModel` 写模型配置（codebuddy-models 与 claude-settings 两种形状，ui-only 只提示）→ 每次写入前备份，并更新 `harness.lock`。
   依据：`src/harness.ts` 全文；`src/index.ts` 第 600–630 行附近的 restore 逻辑。

4. **项目订阅**：项目根由 `.skills.toml` 或 `.git` 标记查找（`config.ts` `findProjectRoot`）。`resolveContext` 合并全局与项目订阅，同名时项目侧优先。
   依据：`src/resolver.ts` 第 113–142 行。

5. **桌面端**：`main.ts` 创建窗口并注册 IPC `api` → 渲染进程通过 `preload.ts` 调用 → `api.ts` `dispatch` 分派，调用的是与 CLI 相同的模块。
   依据：`src/electron/main.ts`、`src/electron/api.ts` 第 358 行起。

## 外部依赖

- **文件系统**（全部位于用户目录）：`~/.skills-registry/`（真源）；各 agent 的视图目录（如 `~/.claude/skills/`、`~/.codebuddy/skills/`）；`~/.config/skills/config.toml`、`.skills.lock`、`harness.lock`；各 agent 的 `.mcp.json`、`models.json`、`settings.json`、`~/.claude.json`；`~/.config/skills/agents.toml`（可选，用户自定义 agent）。
- **环境变量**：`SKILLS_AGENT`（指定 agent，`--agent` 优先）。
- **网络服务**：无。代码中不调用外部 API。
- **数据库**：无。
- **第三方运行时依赖**：`smol-toml`。

## 未验证事项

- **`npm ci` 能否在本机通过**：`package-lock.json` 的镜像地址已在 `d1c575f` 改为公共源，但本机只验证过 `npm install --no-package-lock`，以及在临时副本上用 `npm ci` 验证（见执行记录）。
- **2 个 symlink 相关测试**（`test/materialize.test.ts`）：本机无 symlink 权限，被跳过，真实 symlink 路径未验证。
- **contents 模式复制兜底的取舍**：symlink 不可用时复制会让视图脱离单一真源，执行记录中标为待用户确认，代码中没有相应的决定记录。
- **CLI 的 `dev` 与 `skills` 子命令的实际行为**：只看了分派代码，没有逐个命令运行。README 的行为描述未与代码逐条核对。
- **桌面端**：`ui.js`、`api.ts` 的 IPC 路径未运行，未在真实窗口中走过主要流程。
- **harness 的 Agent 实际读取**：MCP 与模型投影的目标文件格式来自 `profiles.ts` 注释引用的官方文档，本次未逐一对照，codex、gemini、trae 未配置投影。
- **`docs/` 中的 RFC 状态**：不清楚哪些已实现、哪些仍是草稿，需要向用户确认。
- **`.codebuddy/plans/` 的用途**：只知道是一份已提交的计划文件，它与当前代码的关系不明。
- **Skill 实测**：`.claude/skills/` 中 39 个 `vr-` Skill 尚未在会话内按名称加载过。
