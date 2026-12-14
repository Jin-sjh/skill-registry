# 术语表（领域模型）

本表只定义术语，不写实现细节。实体之间的关系见文末“关系”一节。术语名称以本表为准，代码与文档中出现的别名在“避免使用”列标出。

| 术语 | 定义 | 避免使用 |
|---|---|---|
| **技能（Skill）** | 一个含 `SKILL.md` 的目录，是工具管理的基本单位。 | 插件、工具 |
| **真源（Registry）** | 存放技能正文的唯一目录，默认是共享的 `~/.skills-registry`。每个技能按 `<name>/<version>/` 存放。 | 仓库（与 git 仓库混淆）、存储 |
| **版本（Version）** | 技能的版本号，由 `SKILL.md` 的 `version` 字段给出，缺省为 `0.0.0`。 | |
| **依赖（Dependency）** | 技能在 `depends_on` 中声明的 `name@range`，解析时递归选取满足范围的最高版本。 | 引用 |
| **解析结果（Resolved Skill）** | 解析后选定版本的技能，带有它来自全局还是项目的标记。 | |
| **代理（Agent）** | 一种编码工具，如 WorkBuddy、Claude Code。由 `--agent` 或 `SKILLS_AGENT` 指定。 | 客户端、工具（指 Agent 时） |
| **适配描述（Adapter）** | 一个 Agent 的检测依据、路径与格式约定，每个取值带证据等级（ADR-0007，取代 ADR-0001 的 profile）。代码里仍可经 `toLegacyProfile` 得到旧的 profile 形状。 | 配置（配置指 `config.toml`） |
| **视图（View）** | 某个 Agent 读取技能的目录，里面的技能条目是 symlink 或副本，可随时重建。全局视图位于 Agent 的用户目录，项目视图位于项目根下。 | 技能目录（易与真源混淆） |
| **受管技能（Managed Skill）** | 视图中含技能标记文件（`SKILL.md`）的非隐藏目录。只有受管技能会被 prune 删除。 | |
| **prune（收窄）** | 删除视图中不在解析结果里的受管技能条目。`use` 默认收窄，且只删 `.skills.lock` 记录过、由本工具物化的条目（`--keep` 不收窄）；`sync`、`add`、`remove` 只有 `--prune` 才执行。 | 清理（范围不清） |
| **链接方式（Link Style）** | 视图建立条目的方式：`dir`（整目录 symlink）或 `contents`（真实目录加文件级 symlink）。 | |
| **备份（Backup）** | 覆盖或删除前留下的可恢复副本：视图与投影文件的 `<原路径>.bak.<时间戳>`，以及卸载、更新前移入注册表 `.backups/` 的技能版本。每份有 ID `<类型>:<目标短名>:<时间戳>`，每个目标保留最近 20 份。 | 快照 |
| **来源（Source）** | 技能入库时的出处：本地目录、ZIP 文件或地址、GitHub 仓库（可带子路径与 ref），或从视图导入（`import`）。 | 上游、仓库（与 GitHub 仓库混淆） |
| **来源记录（Source Record）** | 来源索引 `.skills-sources.toml` 里的一条，对应一个技能版本，记录来源与树哈希；`update` 依据它检查更新。 | |
| **孤立版本（Orphan）** | 注册表里不被任何共用该注册表的 Agent 的任何生效场景（以及当前项目）选中的版本。只列出，不自动删除。 | 垃圾、无用版本 |
| **健康检查（Health Check）** | `doctor` 对配置、视图链接与副本、Agent 目录、投影是否被外部改动、依赖的检查；`--fix` 只重建悬空链接与刷新过期副本。 | 体检 |
| **工作台 / 共享场景文件（Workbench）** | `~/.config/skills/workbench.toml`：全部 Agent 共用的场景定义、MCP 定义库、档位预设、harness 改名记录与项目登记表（ADR-0011）。 | 全局配置（全局配置指 Agent 的 `config.toml`） |
| **场景（Scene）** | 一个完整工作环境的名字，由若干**配置面**组成：技能、MCP、模型。定义在工作台里，跨 Agent 共享。`general` 始终存在。 | 环境、预设、harness |
| **配置面（Surface）** | 场景的一个组成部分。已实现：`skills`（技能名或名@范围）、`mcp`（定义库名字）、`model`（档位或模型名）；预留：`instructions`、`knowledge`、`env`、`commands`、`permissions`（原样保留，不读取）。Agent 是否支持某个面由适配描述推导。 | 字段、模块 |
| **当前场景（Active Scene）** | 每个 Agent 各自记住的场景（`config.toml` 的 `active_scene`），各 Agent 可以不同。 | 统一场景 |
| **覆盖（Override）** | 某个 Agent 对某个场景的差异化定义（`config.toml` 的 `[overrides.<场景>]`）。出现的面整体替换共享定义的那一面，不合并。 | 补丁、局部配置 |
| **生效场景（Effective Scene）** | 共享定义套用某 Agent 的覆盖之后的结果，决定该 Agent 的视图与投影。 | |
| **范围（Scope）** | 场景作用的位置：全局（Agent 的用户目录下的视图与配置文件）或项目（项目根下的视图与项目级配置文件）。 | 作用域（可以用，但命令写 `--scope`） |
| **项目固定（Project Pin）** | 项目 `.skills.toml` 的 `scene = "<名>"`：该项目的项目视图使用固定场景，不随 Agent 的当前场景变化。 | 项目场景 |
| **项目追加（Project Addition）** | 项目 `.skills.toml` 中 `[scenes.<名>] project = [...]` 的列表：当前（或固定）场景为该名字时，只在该项目的项目视图里追加的技能。 | 项目订阅（旧称） |
| **项目登记表（Project Registry）** | 工作台的 `[[projects]]`：固定过场景或有项目追加的项目路径，供改名、删除场景时检查引用。 | |
| **档位（Tier）** | 场景记录的模型等级：`lite`、`standard`、`pro`、`fast`、`max`。 | 级别、规格 |
| **档位预设（Tier Preset）** | 档位到模型名的映射。内置 `claude`、`openai`、`gemini`、`custom`，用户可在工作台覆盖或新增；每个 Agent 用 `tier_preset` 选一套。没有映射时跳过投影，不取近似。 | |
| **迁移（Migration）** | 把旧的每 Agent 一份的 `[scenes]`、`[harness]`、`[[mcp]]` 改写为工作台加 schema 2 的 Agent 配置。核对每个 Agent 前后生效结果相同；带提交点与崩溃恢复，可回退（ADR-0011）。 | 升级（指版本升级） |
| **项目根（Project Root）** | 含 `.skills.toml` 或 `.git` 的目录，从当前目录向上查找。 | 工作区 |
| **模式（Mode）** | `lenient` 或 `strict`。lenient 跳过缺失的技能与依赖并警告；strict 报错。 | |
| **锁（Lock）** | 记录上次同步结果的文件：`.skills.lock` 记录技能条目（收窄据此判断受管条目），`harness.lock` 是**投影记录**。 | 缓存 |
| **哈希（Hash）** | 技能条目的内容指纹，写入 `.skills.lock`。比较来源与注册表内容另用树哈希（`tree:sha256:`，按相对路径排序），只写入来源记录。 | |
| **Harness** | 已并入场景（ADR-0011 取代 ADR-0003）：旧的 `[harness.<名>]` 迁移为同名场景，`harness` 命令是过期别名。新文档不再使用这个词，只在说明兼容时出现。 | 环境预设（新文档中） |
| **MCP 定义（MCP Definition）** | 工作台 `[[mcp]]` 里的一个 MCP server 配置（stdio 或 remote），定义库全部 Agent 共用，可被多个场景引用。 | 服务器（指代不清） |
| **投影键（Server Name）** | MCP 定义投影到 Agent 配置文件时使用的键，即定义的 `server_name`，缺省等于定义名。受管名单记录的是投影键。 | |
| **投影（Projection）** | 把生效场景的 MCP 与模型写入 Agent 配置文件的动作；按目标文件一次读改写（ADR-0012）。 | 同步（sync 指技能视图的重建） |
| **投影记录（Projection Record）** | `harness.lock`（schema 2）：每个目标文件一条 `targets`，记录受管名单、备份、摘要与最近投影的场景。 | |
| **受管 MCP（Managed MCP）** | 某个目标文件的投影记录里 `managed` 列出的投影键。下次投影只移除它们；同名但不受管的条目跳过（`--adopt` 才接管）。 | |
| **恢复（Restore）** | 把一份备份写回原位置。`restore` 列出并恢复全部类型的备份；`harness restore`、`sync --restore` 是保留的旧入口。 | 回滚（作为名词时可以用，但命令用“恢复”） |
| **模型形状（Model Shape）** | 模型投影写入的格式：`codebuddy-models`、`claude-settings`、`codex-toml`，或 `ui-only`（只提示，不写文件）。 | |

## 关系

- 一个 **Agent** 对应一份 **适配描述**，并拥有自己的 **配置**（`config.toml`，schema 2）：**当前场景**、设置与 **覆盖**。
- **工作台** 包含全部 **场景**、**MCP 定义** 库、**档位预设** 与 **项目登记表**；全部 Agent 共用。
- 一个 **场景** 由 **配置面** 组成：技能面列出技能（名或名@范围），MCP 面引用 **MCP 定义**，模型面记一个 **档位**（覆盖里可以是模型名）。
- 某 Agent 的 **生效场景** = 其当前场景的共享定义套用该 Agent 的 **覆盖**。
- 一个 **Registry** 包含多个 **技能**，每个技能有一个或多个 **版本**；**技能** 通过 **依赖** 指向其他技能，**解析结果** 是依赖解析后的集合。
- 一个 Agent 的 **全局视图** 由其生效场景的技能面物化而来；项目视图由 **项目固定** 的场景（如有）加 **项目追加** 物化而来。两者叠加，项目侧同名技能优先。
- `use` 切换 **当前场景** 时：重建视图（默认 **收窄**），再把生效场景的 MCP（按 **投影键**）与模型（档位经 **档位预设** 解析）**投影** 到该 Agent 的配置文件；每个目标文件的 **受管 MCP** 与备份记在 **投影记录** 中。
- 旧配置经 **迁移** 进入工作台；旧的 **Harness** 成为同名场景。
- 每次写入视图或配置前产生一个 **备份**；卸载与更新前，技能版本也移入 **备份**；**恢复** 使用这些备份。
- 注册表里的每个技能 **版本** 最多有一条 **来源记录**；没有记录的版本无法 `update`。
