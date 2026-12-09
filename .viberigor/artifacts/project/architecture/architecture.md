# 架构

本文按代码的实际结构描述现状。依据标在每节里；“待确认”表示代码与文档之间有出入，或缺少依据的历史原因。术语定义见 [domain-model.md](domain-model.md)，历史决策见 [decisions/](decisions/)。

## 技术栈与选型

| 选择 | 理由 | 考虑过的其他方案 |
|---|---|---|
| TypeScript 严格模式 + ESM | 类型检查，Electron 与 CLI 共用同一份代码 | 待确认（无记录） |
| 文件即真源：技能正文存于 registry 目录，视图用 symlink 重建（pnpm 式） | 正文只存一份，视图可随时重建，见 ADR-0002 | 待确认（RFC 未记录其他方案） |
| 配置与锁使用 TOML，锁用临时文件加 rename 原子写 | 人可读，写入不留半成品 | 待确认 |
| 仅依赖 `smol-toml`（运行时） | 依赖少，`package.json` `dependencies` 只有它 | 待确认 |
| 桌面端用原生 HTML/CSS/JS，无框架 | 界面简单，减少构建步骤（`public/`） | 待确认 |

## 模块

依赖方向：`index.ts`（CLI）与 `electron/api.ts`（桌面端）是两个入口，都调用同一组核心模块；核心模块之间没有循环依赖（`agent.ts → profiles.ts → config.ts` 的求值顺序由 ESM 依赖保证，见下）。

| 模块 | 职责 | 依赖 | 对外提供 |
|---|---|---|---|
| `src/agent.ts` | 从 `--agent` 或 `SKILLS_AGENT` 解析当前 agent，写回环境变量 | `profiles.ts` | `AGENT_NAME`、`AGENT_PROFILE` |
| `src/profiles.ts` | agent 描述符表：路径约定、视图格式、链接方式、MCP 与模型投影目标；合并内置与 `agents.toml` | `smol-toml`（不依赖 config） | `resolveProfile`、`allProfiles` |
| `src/config.ts` | 路径常量；`config.toml` 与项目 `.skills.toml` 的读写；项目根查找 | `agent.ts`、`profiles.ts` | `loadConfig`、`saveConfig`、`loadProjectConfig`、`findProjectRoot` |
| `src/registry.ts` | 扫描真源目录；按 name 与版本范围取技能；迁移与并表 | `config.ts`、`yaml.ts`、`version.ts` | `listSkills`、`getSkill`、`planMigrate`、`migrateLegacyRegistries` |
| `src/resolver.ts` | 按订阅递归解析依赖；合并全局与项目订阅，项目同名优先 | `registry.ts`、`version.ts` | `resolveSubscriptions`、`resolveContext` |
| `src/materialize.ts` | 备份视图；按受管判定 prune；建立 symlink 或复制；从备份恢复 | `config.ts` | `backupView`、`materialize`、`restoreView` |
| `src/lock.ts` | `.skills.lock` 写入；`harness.lock` 读写（损坏时报错） | `config.ts` | `writeLock`、`readHarnessLock`、`writeHarnessLock` |
| `src/harness.ts` | MCP 与模型投影（合并重建，先备份，dry-run 无副作用） | `lock.ts`、`profiles.ts` | `projectMcp`、`projectModel`、`harnessRestore` |
| `src/index.ts` | CLI 分派与所有子命令的输出（约 840 行） | 以上全部 | 命令行（见接口契约） |
| `src/electron/main.ts`、`preload.ts` | 桌面端进程与 IPC 桥 | `api.ts` | IPC 通道 `api` |
| `src/electron/api.ts` | 桌面端方法分派（约 570 行），与 CLI 重复实现了一部分业务流程 | 以上全部 | `dispatch(method, params)` |
| `public/` | 桌面端界面 | 经 preload 调用 `api` | — |
| `src/yaml.ts`、`src/version.ts`、`src/crypto.ts`、`src/doctor.ts`、`src/types.ts` | frontmatter 解析、版本范围、条目哈希、依赖扫描、共享类型 | — | 各自的导出函数 |

**待确认：CLI 与桌面端的重复。** `index.ts` 与 `electron/api.ts` 各自实现了同步、场景切换、harness 操作等流程（例如两处都调用 `backupView`、`materialize`、`writeLock`，各自拼装了 lock 条目）。是否应抽成一个共享的服务层，需要用户决定；本阶段只记录，不改动。

## 数据流

以“切换场景”为主路径：

1. 读 `config.toml`（`config.ts`），得到 `active_scene` 与各场景的 `global` 订阅。
2. 读项目 `.skills.toml`（如存在），得到项目订阅。
3. 扫描真源 `~/.skills-registry/<name>/<version>/SKILL.md`（`registry.ts`），解析依赖（`resolver.ts`），合并两层订阅。
4. 备份当前视图目录为 `<view>.bak.<时间戳>`（`materialize.ts`）。
5. 按视图中的受管技能判定（含 `SKILL.md` 的非隐藏目录）做 prune；建立 symlink，或在 `contents` 模式下建立真实目录加文件级 symlink；失败时退化为复制并在动作里标注。
6. 写 `.skills.lock`（`lock.ts`），记录每个技能的版本、哈希、场景与来源。

以“harness 切换”为主路径：在上述第 1–6 步之上，`harness.ts` 读取该 harness 启用的 MCP 定义（`config.toml` 的 `[[mcp]]`），合并重建目标 `.mcp.json`，写入模型配置，并更新 `harness.lock`。每次写入前先备份为 `<file>.bak.<时间戳>`。

数据存放位置见 [README 第 2 节](../../../../README.md)；本文不重复。

## 实体与关系

核心实体与关系见 [domain-model.md](domain-model.md) 的“关系”一节。要点：

- 一个 **Agent** 对应一个 **Profile**，决定视图目录、配置目录、受管判定与链接方式。
- 每个 Agent 有自己的 **配置**（`config.toml`）与 **订阅**（场景中的 `global` 列表）。真源 **Registry** 在默认设置下由所有 Agent 共享。
- **Skill** 有 **Version**，依赖其他 Skill 的 `name@range`；**Resolved Skill** 是解析后选定版本的结果。
- **Scene** 只包含全局订阅；**Project Subscription** 只存在于项目的 `.skills.toml`。
- **Harness Preset** 引用一个 Scene、启用的 **MCP Definition** 名单，以及可选的模型名。

**待确认：订阅是否跨 Agent 统一。** RFC-multi-agent 第 6.3 节与决策记录第 2 条写明“场景订阅跨 agent 统一管理，`--agents` 参数同步物化到多个视图”。代码中没有 `--agents` 参数（搜索 `src/index.ts` 与 `src/electron/api.ts` 无结果），每个 Agent 的 `config.toml` 位于各自的配置目录（`profiles.ts` 的 `configDir`），订阅互相独立。这与 RFC 的决策不一致，需要用户确认：是 RFC 尚未实现，还是决策已改变。

## 接口契约

### 命令行（`skills`，入口 `dist/index.js`）

| 命令 | 作用 | 备注 |
|---|---|---|
| `init [--project] [--apply]` | 预览或执行把现有技能吸入真源 | 默认预览，不改文件 |
| `use <scene>` | 设置 `active_scene` 并同步（prune=false） | 场景不存在时自动创建空场景 |
| `sync [--global\|--project] [--prune] [--dry-run]` | 重建视图 | `--prune` 才收窄视图 |
| `add <name> [--project] [--scene <scene>]` / `remove …` | 修改订阅 | |
| `list` / `why <name>` / `doctor` | 查看解析结果、解释来源、扫描未声明依赖 | |
| `store prune` | 预览 registry 中的孤立版本 | 只预览，不删除 |
| `harness list \| use \| add \| remove \| set \| set-model \| add-mcp \| remove-mcp \| restore` | harness 预设管理与投影 | `use` 支持 `--dry-run` |
| `mcp add \| list \| remove` | MCP 定义库 | |

全局标志：`--agent <name>`（或环境变量 `SKILLS_AGENT`）；`--dry-run` 在 `sync` 与 harness 的写入类命令上生效。

**错误格式与退出码（已确认）：** 错误信息写到标准错误输出（`err` 调用 `console.error`），`src/index.ts` 与 `src/electron/api.ts` 中没有显式的 `process.exit` 或 `exitCode` 设置。也就是说，业务错误时进程仍以 0 退出；只有未捕获的异常才会非零退出。脚本集成时不能依赖退出码判断成败。

### 文件格式（外部可见，不能随意改动）

| 文件 | 格式 | 写入方 | 读取方 |
|---|---|---|---|
| `~/.config/skills/config.toml` | TOML：`active_scene`、`mode`、`link`、`share_registry`、`[scenes.<n>]`、`[[mcp]]`、`[harness.<n>]` | `saveConfig` | `loadConfig` |
| `<project>/.skills.toml` | TOML：`name`、`inherit_global`、`[scenes.<n>] project = [...]` | `saveProjectConfig` | `loadProjectConfig` |
| `.skills.lock`（全局与项目） | TOML，`schema = "2"`，`[[skills]]` 条目含 `name`、`version`、`hash`、`scene` | `writeLock` | 待确认（读取方未逐一核对） |
| `harness.lock` | TOML，`schema = "1"`，含 `harness`、`mcp_file`、`mcp_backup`、`managed_mcp`、`model_file`、`model_backup`、`model` | `writeHarnessLock` | `readHarnessLock` |
| `.mcp.json` / `~/.claude.json` 等 | JSON，顶层 `mcpServers`（只改由 harness 管理的条目） | `projectMcp` | 各 Agent |
| `models.json`（CodeBuddy 类）/ `settings.json`（Claude Code） | JSON，写入 `models`、`availableModels` 或顶层 `model` | `projectModel` | 各 Agent |
| `~/.config/skills/agents.toml` | TOML，`[[agents]]` 数组，字段见 `profiles.ts` 注释 | 用户手写 | `loadUserProfiles` |
| `SKILL.md` | YAML frontmatter（`name`、`version`、`depends_on` 等）加 Markdown 正文 | 技能作者 | `parseFrontmatter` |

**不能随意改动的：** `config.toml` 的键名、`.skills.lock` 与 `harness.lock` 的 `schema` 与字段名、`SKILL.md` 的 frontmatter 字段，以及 `agents.toml` 的字段名。它们都是用户或其他 Agent 已经在读取的文件。

**已知的格式问题：** `saveConfig`（`config.ts`）对 `active_scene`、`mode`、`link`、`active_harness`、场景名、harness 的 `scene` 字段是直接拼接，没有转义；`saveProjectConfig` 对 `name` 与项目订阅也没有转义。`lock.ts` 的 `q()` 做了完整转义（见提交 `50387fd`），`config.ts` 只对 MCP 字段和订阅列表使用 `tomlStr`。含反斜杠或引号的名字写入 TOML 时可能产生无效文件。这一点未在测试中覆盖，待确认是否在阶段 3 补测试。

## 工程约定

- 目录：`src/`（源码）、`test/`（vitest）、`public/`（桌面端界面）、`dist/`（构建产物，不入库）、`docs/`（设计文档）。
- 构建：`npm run build`（`tsc`，严格模式）。测试：`npm test`（`vitest run`）。桌面端：`npm run app` 或 `npm run app:dev`。依据：`package.json`。
- 代码风格：源码内相对导入写 `.js` 后缀；注释与用户可见文案为中文；函数以 `cmd*` 命名 CLI 子命令处理器（`index.ts`）。依据：`src/` 现有写法与 `.viberigor/rules/project.md`。
- 无 lint 配置，无 CI 配置（仓库内没有 `.github/`）。

## 测试策略

| 层级 | 覆盖 | 运行方式 | 当前状况 |
|---|---|---|---|
| 单元 | `yaml`、`version`、`config`、`profiles`、`resolver`、`lock` | `npm test` | 通过 |
| 模块集成（临时目录） | `materialize`（视图重建、备份、prune）、`harness`（MCP 与模型投影、restore） | `npm test` | 通过；2 个 symlink 用例在无权限的 Windows 上跳过 |
| 构建 | 类型检查 | `npm run build` | 通过 |
| CLI 端到端 | 各子命令的实际输出 | 手工（`npm run dev -- <命令>`） | 未覆盖 |
| 桌面端 | 界面与 IPC 路径 | 手工（`npm run app:dev`） | 未覆盖 |

**靠人工验证的行为：** 真实 `~/.claude/skills` 等目录上的 sync；各 Agent 能否读取投影后的 `.mcp.json`。这些行为依赖外部工具，测试无法模拟。

## 兼容约束与已确认的决策

必须保持的行为：

- `sync` 的默认 prune 语义：`--prune` 才删除视图中的技能；非技能文件（隐藏文件、`*.bak`、`*.json` 等）永远不删。依据：`materialize.ts` 的 `isSkillEntry` 与 README 第 7、9 节。
- 非 dry-run 的视图重建前必须备份视图（`backupView`）。依据：`index.ts` 与 `api.ts` 的 `runSync` 路径。
- harness 投影只移除 `harness.lock` 记录的受管 MCP 条目，保留手写条目。依据：`harness.ts` 的 `projectMcp`。
- `contents` 链接模式用于 Claude Code、Codex、Gemini、Copilot、Trae，因为它们不跟随目录级 symlink（`profiles.ts` 注释引用 GitHub #37590、#25367）。

已确认的决策（已有 ADR）：

- [ADR-0001](decisions/ADR-0001-agent-profile-descriptor.md)：Agent 用描述符表（profile）表示，而非字符串前缀。
- [ADR-0002](decisions/ADR-0002-shared-registry-default.md)：真源默认共享，`share_registry = false` 可回退。
- [ADR-0003](decisions/ADR-0003-harness-references-scene.md)：harness 引用 scene，不内嵌技能列表。
- [ADR-0004](decisions/ADR-0004-mcp-merge-rebuild.md)：`.mcp.json` 合并重建，而非整体覆盖。
- [ADR-0005](decisions/ADR-0005-contents-link-style.md)：部分 Agent 使用 `contents` 链接模式。

待用户确认的决策（RFC 有记录，代码与之不一致或未实现）：

- 场景订阅跨 Agent 统一管理（RFC-multi-agent 决策 2）：代码中未实现，见“模块”一节的待确认项。
- 共享 registry 下的存量并表（`migrateLegacyRegistries`）在 `init --apply` 中调用，但 RFC 把它写成“一次性迁移”；代码中是否只在首次 init 调用，本阶段未逐一核对。
