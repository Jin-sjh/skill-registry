# 架构

本文按代码的实际结构描述现状。依据标在每节里；“待确认”表示代码与文档之间有出入，或缺少依据的历史原因。术语定义见 [domain-model.md](domain-model.md)，历史决策见 [decisions/](decisions/)。

## 技术栈与选型

| 选择 | 理由 | 考虑过的其他方案 |
|---|---|---|
| TypeScript 严格模式 + ESM | 类型检查，Electron 与 CLI 共用同一份代码 | 待确认（无记录） |
| 文件即真源：技能正文存于 registry 目录，视图用 symlink 重建（pnpm 式） | 正文只存一份，视图可随时重建，见 ADR-0002 | 待确认（RFC 未记录其他方案） |
| 配置与锁使用 TOML，锁用临时文件加 rename 原子写 | 人可读，写入不留半成品 | 待确认 |
| 运行时依赖只有 `smol-toml` 与 `fflate` | 依赖少；`fflate` 用于 ZIP 流式解压（registry-foundation 新增，用户确认，见 ADR-0009） | 自写 ZIP 解析；调用系统 `tar`、`git`（平台差异大） |
| 桌面端用原生 HTML/CSS/JS，无框架 | 界面简单，减少构建步骤（`public/`） | 待确认 |

## 模块

依赖方向（agent-adapter-sdk 起，见 ADR-0006）：两个入口 `src/cli/entry.ts`（命令行，`src/index.ts` 只调用它）与 `src/electron/api.ts`、`main.ts`（桌面端）只经 `src/sdk/` 的 client 调用业务；client 调用 `src/service/`，服务层再调用核心模块。上下文 `AgentContext` 由入口显式构造并逐层传入，没有模块在加载时读取进程全局。核心模块之间没有循环依赖。

| 模块 | 职责 | 依赖 | 对外提供 |
|---|---|---|---|
| `src/sdk/` | 包入口与 client：`createClient`/`clientFor`、`buildContext`、`SdkError`、动作分类（`result.ts`） | `service/`、`adapters/`、`agents/` | `exports["."]`（见 ADR-0006） |
| `src/adapters/` | Agent 适配描述：类型与证据等级（`schema.ts`、`evidence.ts`）、内置描述（`builtin/`）、`agents.toml` 加载与模板推导（`load.ts`）、安装检测（`detect.ts`） | `smol-toml` | `resolveAdapter`、`allAdapters`、`profileFor`、`toLegacyProfile`、`detectAgents` |
| `src/agents/resolve.ts` | 默认 Agent 与来源的解析，命令行与桌面端共用；叶子模块，只依赖 `adapters/` | `adapters/` | `resolveDefaultAgent`、`knownProfiles`、`builtinOrder` |
| `src/service/` | 业务流程：同步、订阅与场景（新模型的场景命令 `scenes.ts`、多 Agent 的 `use`/`sync`/`add`/`remove` `workbench.ts`、迁移闸门 `migration.ts`、`migrate` 命令 `migrate.ts`、项目登记表 `projects.ts`、`config`/`agent` 命令 `settings.ts` 与 `agent-admin.ts`、harness 别名 `harness-scene.ts`）、registry 导入与引导（`registry.ts`）、技能生命周期 install、update、uninstall（`lifecycle.ts`）、清单与 why（`inventory.ts`）、孤立版本（`orphans.ts`）、健康检查与修复（`health.ts`）、备份列出与恢复（`backups.ts`）、共用注册表的 Agent 汇总（`shared-agents.ts`）、harness 投影与管理、MCP 定义、设置、链接状态 | 核心模块、`registry/`、`backups/`、`linking/` | 各流程函数，第一个参数为上下文 |
| `src/scenes/` | 场景模型（ADR-0011）：工作台读写与写锁（`workbench.ts`、`store.ts`）、Agent 配置的判别与写入（`agent-config.ts`、`load.ts`）、整体状态与写入（`model.ts`、`model-write.ts`）、生效计算（`effective.ts`）、档位预设（`tiers.ts`）、迁移计算与提交（`migrate.ts`、`migrate-apply.ts`）、抓取与可移植格式（`capture.ts`、`portable.ts`）、TOML 转义（`toml.ts`） | `config.ts`、`registry.ts`、`fslock.ts`、`smol-toml` | `loadSceneModel`、`mutateSceneModel`、`effectiveScene`、`resolveModel`、`collectMigrationInput`、`planMigration`、`applyMigration` |
| `src/projection/` | 投影（ADR-0012）：按目标文件一次读改写（`target.ts`）、JSON 写入器（`json.ts`）、Codex TOML 写入器与区段编辑器（`toml.ts`、`codex-toml.ts`） | `harness.ts`（条目形状与摘要）、`lock.ts` | `projectFiles`、`ProjectionUnsafe` |
| `src/registry/` | 来源取用与入库：树哈希（`hash.ts`）、来源索引与写锁（`sources.ts`）、安装事务与暂存清理（`txn.ts`）、本地、ZIP、GitHub 来源（`fetch/`） | `fflate`、`smol-toml` | `hashTree`、`readSources`、`updateSources`、`planInstall`、`commitInstall`、`removeStaging`（见 ADR-0009） |
| `src/backups/` | 备份扫描与 ID（`scan.ts`）、恢复（`restore.ts`）、按目标保留 20 份（`retention.ts`） | `linking/`、`lock.ts` | `scanBackups`、`restoreFileBackup`、`restoreViewBackup`、`pruneBackups`（见 ADR-0010） |
| `src/cli/` | 参数解析、`--json`、按命令渲染文字输出（`render/`） | `sdk/` | 命令行（见接口契约） |
| `src/electron/main.ts`、`preload.cts`、`api.ts` | 桌面端进程、IPC 桥、方法分派；`api.ts` 是按页面分组的 IPC 薄封装（只取 SDK 对象、调用、把业务失败状态转成 `{ ok:false, error }`，不含业务流程；`dispatch` 是异步的），方法有 `workbench.*`、`projects.*`、`scene.*`、`library.*`、`mcp.*`、`agents.*`、`settings.*`、`health.*`、`backups.*`、`migrate.*`，保留 `getAgents`；`main.ts` 另提供只返回路径的 `pickDirectory` | `sdk/`、`agents/resolve.ts` | IPC 通道 `api` 与 `pickDirectory`，`dispatch(method, params)` |
| `src/config.ts` | 旧结构 `config.toml`（schema 1）与项目 `.skills.toml`（含 `scene` 固定）的读写；项目根查找。schema 2 的 Agent 配置由 `scenes/` 读写 | `adapters/` | `loadConfig`、`saveConfig`、`loadProjectConfig`、`findProjectRoot` |
| `src/registry.ts` | 扫描真源目录（跳过点开头的名字）；按 name 与版本范围取技能；迁移与并表 | `yaml.ts`、`version.ts` | `listSkills`、`getSkill`、`planMigrate`、`migrateLegacyRegistries` |
| `src/resolver.ts` | 按订阅递归解析依赖；合并全局与项目订阅，项目同名优先 | `registry.ts`、`version.ts` | `resolveSubscriptions`、`resolveContext` |
| `src/materialize.ts` | 按受管判定 prune；按链接策略落地条目；重新导出备份与恢复 | `linking/` | `materialize`、`backupView`、`restoreView` |
| `src/linking/` | 链接策略与 `auto` 顺序（`strategy.ts`）、临时名准备加换入的原子落地（`atomic-copy.ts`）、保留链接的备份与恢复（`backup.ts`）、链接状态（`status.ts`）、可注入的文件操作（`fs-ops.ts`） | — | `placeEntry`、`autoOrderFor`、`backupView`、`restoreView`、`linkStatus`（见 ADR-0008） |
| `src/lock.ts` | `.skills.lock` 读写；`harness.lock` 读写，schema 2 按目标文件分条，读 schema 1 时转换（损坏时抛 `LOCK_CORRUPT`） | — | `writeLock`、`readLockedNames`、`readHarnessLock`、`writeHarnessLock` |
| `src/harness.ts` | 旧投影路径（schema 1 配置、`SKILLS_NO_MIGRATE` 下使用）与共用的条目形状、摘要计算；合并 `harness.lock` 时按 ADR-0010 处理备份路径 | `lock.ts` | `projectMcp`、`projectModel`、`harnessRestore`、`toMcpServerEntry`、摘要函数 |
| `public/` | 桌面端界面：ES 模块 `core.js`（IPC 调用、错误条、确认对话框）、`ui.js`（路由、范围条）、`pages/` 下六个页面；无内联脚本与内联样式（CSP `script-src 'self'`） | 经 preload 调用 `api` | — |
| `src/yaml.ts`、`src/version.ts`、`src/crypto.ts`、`src/doctor.ts`、`src/types.ts` | frontmatter 解析、版本范围、条目哈希、依赖扫描、共享类型 | — | 各自的导出函数 |

**已解决：CLI 与桌面端的重复。** 原来 `index.ts` 与 `electron/api.ts` 各自实现同步、场景切换、harness 等流程。agent-adapter-sdk 把流程收进 `service/`，两个入口都经 SDK client 调用（ADR-0006）。

## 数据流

以“切换场景”（`use <场景>`）为主路径（scene-model 起）：

0. 迁移闸门（`service/migration.ts`）：有未迁移的旧配置时先自动迁移（ADR-0011）；`SKILLS_NO_MIGRATE=1` 时返回 `migration-required`。
1. 读工作台 `workbench.toml` 与目标 Agent 的 schema 2 `config.toml`（`scenes/model.ts`），把当前场景写为目标场景，得到 **生效场景**（共享定义套覆盖，`scenes/effective.ts`）。不指定 Agent 时对每个检测到的 Agent 各做一遍。
2. 读项目 `.skills.toml`（如存在），得到项目固定的场景与项目追加。
3. 扫描真源 `~/.skills-registry/<name>/<version>/SKILL.md`（`registry.ts`），解析依赖（`resolver.ts`），合并两层订阅。
4. 备份当前视图目录为 `<view>.bak.<时间戳>`；视图里的链接只记入备份内的 `.skills-links.json`，不复制目标（`linking/backup.ts`）。
5. 按视图中的受管技能判定（含 `SKILL.md` 的非隐藏目录）做 prune（`use` 默认只删 `.skills.lock` 记录过的条目，`--keep` 不删；`sync` 只在 `--prune` 时删）；按链接配置落地条目：`symlink`（默认）建立 symlink，`contents` 风格下建立真实目录加文件级 symlink，失败时退化为复制；`auto` 按适配描述的顺序尝试 symlink、junction（仅 Windows）、复制；`copy` 直接复制。整目录落地先在点开头的临时名下准备再换入（`linking/`）。每个动作带稳定的 `code` 与原样的中文句子。
6. 写 `.skills.lock`（`lock.ts`），记录每个技能的版本、哈希、场景与来源。
7. 投影（`projection/target.ts`，ADR-0012）：取生效场景的 MCP 定义（工作台 `[[mcp]]`）与模型（档位经 `scenes/tiers.ts` 按 Agent 的预设解析），按目标文件分组，每个文件读一次、备份一次、写一次；只移除该文件投影记录里的受管条目，同名不受管条目跳过；Codex 经区段编辑器写 TOML。最后写 `harness.lock` 的 `targets`。

`harness use <名>` 是过期别名：激活同名场景（不收窄，只在场景有 MCP 或模型时投影）。

以“安装技能”为主路径（registry-foundation，ADR-0009）：解析来源（本地目录、ZIP 文件或地址、GitHub 仓库）→ 取到注册表根目录下的暂存目录（ZIP 与 GitHub 经 `fflate` 解压，检查路径与大小）→ 找出含 `SKILL.md` 的技能并校验名字与版本 → 预览列出将入库的版本与可执行脚本 → `--apply` 时逐个改名换入 `<name>/<version>/`，全部成功后在写锁内更新 `.skills-sources.toml`；失败则回滚。`update` 重新取来源比较树哈希，同版本内容变化时先把旧目录移入 `.backups/update/`；`uninstall` 检查所有共用该注册表的 Agent 与当前项目的订阅，把版本目录移入 `.backups/uninstall/`，再备份视图并删除指向它的链接。

以“恢复备份”为主路径（ADR-0010）：按已知位置扫描视图、投影文件与注册表 `.backups/` 下的备份 → 列出序号与 ID → 预览 → `--apply` 时先备份当前内容再恢复 → 命令结束时按目标保留最近 20 份。

数据存放位置见 [README 第 2 节](../../../../README.md)；本文不重复。

## 实体与关系

核心实体与关系见 [domain-model.md](domain-model.md) 的“关系”一节。要点：

- 一个 **Agent** 对应一份 **适配描述**（ADR-0007），决定检测依据、视图目录、配置目录、受管判定、链接方式与投影位置。
- **Scene**（技能、MCP、模型三面）定义在共享的 **Workbench** 里；每个 Agent 的 **配置**（`config.toml`，schema 2）只有当前场景、设置与 **Override**。真源 **Registry** 在默认设置下由所有 Agent 共享。
- **Skill** 有 **Version**，依赖其他 Skill 的 `name@range`；**Resolved Skill** 是解析后选定版本的结果。
- 项目的 `.skills.toml` 可固定一个 Scene，并按场景名写 **Project Addition**。
- **Harness** 已并入 Scene（ADR-0011 取代 ADR-0003）。

**已解决：订阅是否跨 Agent 统一。** RFC-multi-agent 决策 2（场景订阅跨 Agent 统一）此前未实现；scene-model 实现为共享工作台加每 Agent 覆盖，不指定 Agent 时 `use`、`sync`、`add`、`remove` 作用于全部检测到的 Agent（ADR-0011）。没有 `--agents` 参数。

## 接口契约

### 命令行（`skills`，入口 `dist/index.js`，实现在 `src/cli/`）

| 命令 | 作用 | 备注 |
|---|---|---|
| `init` | 首次引导：建配置、列出检测到的 Agent | 不再吸入技能（registry-foundation） |
| `import [--project] [--apply]` | 把视图里已有的技能导入真源 | 原 `init --apply` 的行为；默认预览 |
| `install <来源> [--skill <名>]... [--all] [--apply]` / `update [<名>] [--apply]` / `uninstall <名>[@版本] [--force] [--apply]` | 技能生命周期 | 默认预览；见 ADR-0009 |
| `restore [<序号或 ID>] [--apply]` | 列出与恢复全部备份 | 见 ADR-0010 |
| `use <场景> [--scope global\|project] [--keep] [--adopt] [--dry-run]` / `use --scope project --unpin` | 激活场景：重建视图（默认按锁收窄）并投影 MCP 与模型 | 场景不存在时报错（不再隐式创建）；不指定 Agent 时作用于全部检测到的 Agent |
| `sync [--global\|--project] [--prune] [--dry-run]` | 重建视图，不投影 | `--prune` 才收窄视图 |
| `add <名>[@范围] [--project] [--scene <s>] [--override]` / `remove …` | 修改场景的技能面或项目追加 | 先校验再写 |
| `scene list \| show \| add \| remove \| rename \| set-model \| add-mcp \| remove-mcp \| capture \| export \| import` | 场景管理 | `capture`、`import` 默认预览 |
| `list [--scene <名>] [--orphans] [--effective]` / `why <name>` | 以注册表为主的清单；版本、来源、订阅、各 Agent 的生效情况 | 旧的解析结果列表用 `list --effective` |
| `doctor [--fix]` | 健康检查：配置、工作台、迁移状态、视图链接与副本、Agent 目录、每个投影目标是否被外部改动、依赖扫描 | 默认只报告；`--fix` 只重建悬空链接、刷新过期副本 |
| `store orphans`（旧名 `store prune`） | 列出 registry 中的孤立版本与占用空间 | 只读，没有删除路径 |
| `config get \| set`、`agent list \| set-path` | 设置与 Agent 的路径、配置面 | |
| `migrate [--apply] [--skip-agent <名>]... [--rename <旧>=<新>]... \| --rollback [--apply]` | 迁移与回退 | 通常由写入命令自动触发 |
| `mcp add \| edit \| list \| remove [--force]` | MCP 定义库（工作台） | 被场景引用时 `remove` 拒绝 |
| `harness …` | 过期别名，映射到场景操作 | 每次输出一行过期提示 |

全局标志：`--agent <name>`（或环境变量 `SKILLS_AGENT`）；都没有时按检测选择第一个已安装的 Agent，兜底 `workbuddy`。`--json` 对所有命令生效，输出 SDK 的返回结构。`--dry-run` 在 `use`、`sync` 与 harness 的写入类命令上生效。会改动场景模型的命令在需要时先自动迁移；只读命令不迁移，只在标准错误提示。

**错误格式与退出码（已确认）：** 不带 `--json` 时，业务错误写到标准错误输出，进程仍以 0 退出；I/O 与解析错误以 `SdkError` 抛出，作为未捕获异常非零退出。带 `--json` 时，异常被捕获并输出 `{ ok: false, error: { code, message } }`，退出码 1；业务失败体现在结果的 `status` 字段。脚本集成时用 `--json` 判断成败，不要依赖文字输出的退出码。

### SDK（包入口 `exports["."]`，`dist/sdk/index.js`）

`createClient({ agent, home?, env?, platform?, projectRoot? })` 返回按能力分组的 client：`agent`、`sync`、`links`、`settings` 为稳定接口，`scene`、`registry`、`mcp`、`doctor`、`backups`、`projects`、`config`、`migrate` 与多 Agent 入口 `createWorkbench` 为 `@experimental`，`harness` 为 `@deprecated`；`registry.install`、`registry.update` 返回 Promise，其余方法同步。另导出 `detectAgents`、`resolveDefaultAgent`、`findProjectRoot`、`SdkError`。动作条目 `{ code, message, path?, label? }` 以 `code` 为契约，`message` 文案不承诺稳定。详见 README 与 ADR-0006。

### 文件格式（外部可见，不能随意改动）

| 文件 | 格式 | 写入方 | 读取方 |
|---|---|---|---|
| `~/.config/skills/workbench.toml` | TOML，`schema = "1"`：`migrated_from`、`skipped_agents`、`[scenes.<n>]`（`skills`、`mcp`、`model`，预留面原样保留）、`[[mcp]]`（含 `server_name`）、`[tiers.presets.<p>]`、`[harness_aliases]`、`[[projects]]` | `scenes/store.ts`（写锁 `workbench.lock`） | `scenes/workbench.ts`（ADR-0011） |
| 各 Agent 的 `config.toml`（workbuddy 为 `~/.config/skills/config.toml`） | TOML，`schema = "2"`：`active_scene`、`mode`、`link`、`share_registry`、`tier_preset`、`[overrides.<场景>]`。旧结构（无 `schema`）：`[scenes.<n>]`、`[[mcp]]`、`[harness.<n>]`，由迁移读取 | `scenes/load.ts`；旧结构 `saveConfig` | `scenes/agent-config.ts`；旧结构 `loadConfig` |
| `<project>/.skills.toml` | TOML：`name`、`inherit_global`、可选 `scene`（项目固定）、`[scenes.<n>] project = [...]` | `saveProjectConfig` | `loadProjectConfig` |
| `.skills.lock`（全局与项目） | TOML，`schema = "2"`，`[[skills]]` 条目含 `name`、`version`、`hash`、`scene` | `writeLock` | 待确认（读取方未逐一核对） |
| `harness.lock` | TOML，`schema = "2"`：`harness`，`[[targets]]` 每条含 `file`、`kind`（`mcp`、`model`、`mcp+model`）、`scene`、`managed`、可选备份、摘要与 `model`（ADR-0012）。schema 1 仍可读 | `writeHarnessLock` | `readHarnessLock` |
| `<registry>/.skills-sources.toml` | TOML，`schema = "1"`，`[[skills]]` 条目含 `name`、`version`、`kind`、`location`、可选 `ref`、`subpath`、`hash`（`tree:sha256:`）、`installed_at` | `updateSources`（写锁 `.skills-sources.lock`） | `readSources`（见 ADR-0009） |
| `<registry>/.backups/{uninstall,update}/<name>@<version>.<时间戳>/` | `content/`（版本目录）、`backup.toml`（名字、版本、相对注册表的 `dir`、创建时间）、可选 `source.toml` | 卸载、更新 | 备份扫描与恢复（ADR-0010） |
| `.mcp.json` / `~/.claude.json` 等 | JSON，顶层 `mcpServers`（只改投影记录里的受管条目） | `projection/json.ts` | 各 Agent |
| `~/.codex/config.toml` | TOML：`[mcp_servers.<名>]` 与顶层 `model`（只改受管区段，两层校验，ADR-0012） | `projection/codex-toml.ts` | Codex |
| `models.json`（CodeBuddy 类）/ `settings.json`（Claude Code） | JSON，写入 `models`、`availableModels` 或顶层 `model` | `projection/json.ts` | 各 Agent |
| `~/.config/skills/agents.toml` | TOML，`[[agents]]` 数组与 `[overrides.<agent>]`（`agent set-path` 写入），字段见 `src/adapters/load.ts` | 用户手写、`agent set-path` | `loadUserAdapters` |
| 视图备份内的 `.skills-links.json` | JSON，记录备份时视图里的链接条目与目标 | `backupView` | `restoreView` |
| `SKILL.md` | YAML frontmatter（`name`、`version`、`depends_on` 等）加 Markdown 正文 | 技能作者 | `parseFrontmatter` |

**不能随意改动的：** `workbench.toml` 与 `config.toml` 的键名、`.skills.lock` 与 `harness.lock` 的 `schema` 与字段名、`SKILL.md` 的 frontmatter 字段，以及 `agents.toml` 的字段名。它们都是用户或其他 Agent 已经在读取的文件。

**已解决：TOML 转义（I-002）。** scene-model 起，所有手写拼接的 TOML（`config.ts`、`scenes/`、`lock.ts`）都经 `scenes/toml.ts` 转义字符串与键名；只含普通字符时输出与原来逐字节相同。

## 工程约定

- 目录：`src/`（源码）、`test/`（vitest）、`public/`（桌面端界面）、`dist/`（构建产物，不入库）、`docs/`（设计文档）。
- 构建：`npm run build`（`tsc`，严格模式）。测试：`npm test`（`vitest run`）。桌面端：`npm run app` 或 `npm run app:dev`。依据：`package.json`。
- 代码风格：源码内相对导入写 `.js` 后缀；注释与用户可见文案为中文；命令行的执行与渲染分开（`cli/entry.ts` 与 `cli/render/`）。依据：`src/` 现有写法与 `.viberigor/rules/project.md`。
- 无 lint 配置，无 CI 配置（仓库内没有 `.github/`）。

## 测试策略

| 层级 | 覆盖 | 运行方式 | 当前状况 |
|---|---|---|---|
| 单元 | `yaml`、`version`、`config`、适配描述、默认 Agent、`resolver`、`lock`、SDK 与 `--json`、链接策略与状态、静态守卫 | `npm test` | 通过 |
| 模块集成（临时目录） | `materialize`（视图重建、备份、prune）、`harness`（MCP 与模型投影、restore）、安装事务与恶意 ZIP、来源取用（本地 HTTP 服务模拟 GitHub）、生命周期命令、健康检查、备份恢复与保留、桌面端 IPC 特征测试、真实 junction 与真实文件占用（仅 Windows，占用由 PowerShell 以不共享删除的方式打开文件模拟） | `npm test`；`node scripts/real-links-electron.mjs` 在 Node 与 Electron 运行时各跑一遍 | 通过；2 个 symlink 用例在无权限的 Windows 上跳过 |
| 沙箱走查 | 构建产物在子进程里按真实用法跑生命周期全流程，同时监视真实 Agent 目录不变 | `node .viberigor/changes/archive/2026-12-12-registry-foundation/evidence/walkthrough.mjs` | registry-foundation 交付时通过 |
| 构建 | 类型检查 | `npm run build` | 通过 |
| CLI 端到端 | 各子命令的实际输出，与冻结基线逐字节比对 | `.viberigor/artifacts/project/context/baseline-cli/` 的 `capture-v2.sh`（`out-v2/`）与 `capture-agents-v2.sh`（`out-agents-v2/`），输出目录用绝对路径，重新采集后 `diff -r`。scene-model 之前的 `capture.sh`、`out/` 已退役（旧输出在 `legacy-output` 测试里以内部开关固定） | 改动命令行或服务层时运行；未在 `npm test` 里重放（记为后续） |
| 桌面端 | IPC 方法（按页面分组的测试）、`public/` 静态守卫（无内联脚本与样式、技能库页无孤立版本删除动作）、沙箱里启动真实 Electron 逐页走查与对比度、溢出检查 | `npm test`；`node .viberigor/changes/desktop-ui-v2/evidence/walkthrough-ui-v2.mjs`；`check-ui-v2.mjs`（归档后在 `.viberigor/changes/archive/` 下同路径） | 通过 |

**靠人工验证的行为：** 真实 `~/.claude/skills` 等目录上的 sync；各 Agent 能否读取投影后的 `.mcp.json`。这些行为依赖外部工具，测试无法模拟。

## 兼容约束与已确认的决策

必须保持的行为：

- `sync` 的默认 prune 语义：`--prune` 才删除视图中的技能；`use` 默认收窄但只删 `.skills.lock` 记录过的条目；非技能文件（隐藏文件、`*.bak`、`*.json` 等）永远不删。依据：`materialize.ts` 的 `isSkillEntry` 与 README 第 7、9 节。
- 非 dry-run 的视图重建前必须备份视图（`backupView`）。依据：`index.ts` 与 `api.ts` 的 `runSync` 路径。
- 投影只移除该目标文件投影记录里的受管 MCP 条目，保留手写条目（同名不受管条目跳过）。依据：`projection/target.ts`（ADR-0012）。
- 迁移前后每个 Agent 的生效技能、MCP 与模型投影结果相同；迁移可回退。依据：`scenes/migrate.ts` 的核对与 `migrate --rollback`（ADR-0011）。
- `contents` 链接模式用于 Claude Code、Codex、Gemini、Copilot、Trae，因为它们不跟随目录级 symlink（ADR-0005；当前依据见 `src/adapters/builtin/` 各描述的 `note`）。`link` 默认仍为 `symlink`，改为 `auto` 或改链接风格需先真机验证（ADR-0008）。

已确认的决策（已有 ADR）：

- [ADR-0001](decisions/ADR-0001-agent-profile-descriptor.md)：Agent 用描述符表（profile）表示，而非字符串前缀。已被 ADR-0007 取代。
- [ADR-0002](decisions/ADR-0002-shared-registry-default.md)：真源默认共享，`share_registry = false` 可回退。
- [ADR-0003](decisions/ADR-0003-harness-references-scene.md)：harness 引用 scene，不内嵌技能列表。已被 ADR-0011 取代。
- [ADR-0004](decisions/ADR-0004-mcp-merge-rebuild.md)：`.mcp.json` 合并重建，而非整体覆盖。
- [ADR-0005](decisions/ADR-0005-contents-link-style.md)：部分 Agent 使用 `contents` 链接模式。
- [ADR-0006](decisions/ADR-0006-in-process-sdk-and-agent-context.md)：命令行与桌面端统一经进程内 SDK 调用，Agent 由按实例的上下文传递。
- [ADR-0007](decisions/ADR-0007-agent-adapter-descriptor.md)：Agent 用带证据等级的适配描述表示。
- [ADR-0008](decisions/ADR-0008-optional-auto-link.md)：视图链接新增可选的 `auto` 策略，默认行为不变。
- [ADR-0009](decisions/ADR-0009-source-index-and-install-transaction.md)：技能来源记在注册表的来源索引里，入库走暂存加改名的事务。
- [ADR-0010](decisions/ADR-0010-backup-scan-and-retention.md)：备份按位置扫描列出，每个目标保留最近 20 份；`harness.lock` 合并保留最早的备份。
- [ADR-0011](decisions/ADR-0011-shared-scene-store-and-migration.md)：场景定义跨 Agent 共享，存于 `workbench.toml`；旧配置自动迁移，可回退。
- [ADR-0012](decisions/ADR-0012-projection-record-per-target.md)：投影按目标文件一次读改写，投影记录按目标文件分条；Codex 用区段编辑器写 TOML。

待用户确认的决策（RFC 有记录，代码与之不一致或未实现）：

- 共享 registry 下的存量并表（`migrateLegacyRegistries`）原在 `init --apply` 中调用，registry-foundation 起在 `import --apply` 中调用，但 RFC 把它写成“一次性迁移”；代码中是否只在首次 init 调用，本阶段未逐一核对。
