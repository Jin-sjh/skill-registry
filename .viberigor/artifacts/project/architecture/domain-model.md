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
| **prune** | 删除视图中不在解析结果里的受管技能条目。默认不 prune，只有 `--prune` 才执行。 | 清理（范围不清） |
| **链接方式（Link Style）** | 视图建立条目的方式：`dir`（整目录 symlink）或 `contents`（真实目录加文件级 symlink）。 | |
| **备份（Backup）** | 覆盖或删除前留下的可恢复副本：视图与投影文件的 `<原路径>.bak.<时间戳>`，以及卸载、更新前移入注册表 `.backups/` 的技能版本。每份有 ID `<类型>:<目标短名>:<时间戳>`，每个目标保留最近 20 份。 | 快照 |
| **来源（Source）** | 技能入库时的出处：本地目录、ZIP 文件或地址、GitHub 仓库（可带子路径与 ref），或从视图导入（`import`）。 | 上游、仓库（与 GitHub 仓库混淆） |
| **来源记录（Source Record）** | 来源索引 `.skills-sources.toml` 里的一条，对应一个技能版本，记录来源与树哈希；`update` 依据它检查更新。 | |
| **孤立版本（Orphan）** | 注册表里不被任何共用该注册表的 Agent 的任何场景选中的版本。只列出，不自动删除。 | 垃圾、无用版本 |
| **健康检查（Health Check）** | `doctor` 对配置、视图链接与副本、Agent 目录、投影是否被外部改动、依赖的检查；`--fix` 只重建悬空链接与刷新过期副本。 | 体检 |
| **场景（Scene）** | 一组全局订阅（技能名列表）的名字。`active_scene` 决定全局视图当前暴露哪些技能。 | 环境（环境指 harness） |
| **全局订阅（Global Subscription）** | 场景里的 `global` 列表，即该场景订阅的技能名。 | |
| **项目订阅（Project Subscription）** | 项目 `.skills.toml` 中 `[scenes.<n>] project = [...]` 的列表，只作用于该项目。 | |
| **项目根（Project Root）** | 含 `.skills.toml` 或 `.git` 的目录，从当前目录向上查找。 | 工作区 |
| **模式（Mode）** | `lenient` 或 `strict`。lenient 跳过缺失的技能与依赖并警告；strict 报错。 | |
| **锁（Lock）** | 记录上次同步结果的文件：`.skills.lock` 记录技能条目，`harness.lock` 记录投影状态。 | 缓存 |
| **哈希（Hash）** | 技能条目的内容指纹，写入 `.skills.lock`。比较来源与注册表内容另用树哈希（`tree:sha256:`，按相对路径排序），只写入来源记录。 | |
| **Harness（环境预设）** | 一次切换的完整环境：一个场景、一组启用的 MCP、可选的模型。由 `[harness.<name>]` 定义。 | 模式（与 Mode 混淆）、工作流 |
| **MCP 定义（MCP Definition）** | 存于 `config.toml` 的 `[[mcp]]` 中的一个 MCP server 配置（stdio 或 remote），可被多个 harness 引用。 | 服务器（指代不清） |
| **投影（Projection）** | 把 harness 的 MCP 与模型写入 Agent 配置文件的动作。 | 同步（sync 指技能视图的重建） |
| **受管 MCP（Managed MCP）** | 上次投影写入、由 `harness.lock` 的 `managed_mcp` 记录的 server 名。只有它们会在下次投影时被移除。 | |
| **恢复（Restore）** | 把一份备份写回原位置。`restore` 列出并恢复全部类型的备份；`harness restore`、`sync --restore` 是保留的旧入口。 | 回滚（作为名词时可以用，但命令用“恢复”） |
| **模型形状（Model Shape）** | 模型投影写入的格式：`codebuddy-models`、`claude-settings`，或 `ui-only`（只提示，不写文件）。 | |

## 关系

- 一个 **Agent** 对应一份 **适配描述**，并拥有自己的 **配置**（`config.toml`，位于适配描述给出的配置目录）。
- 一个 **Registry** 包含多个 **技能**，每个技能有一个或多个 **版本**。
- **技能** 通过 **依赖** 指向其他技能；**解析结果** 是依赖解析后的集合。
- 一个 **Agent** 的 **全局视图** 由其当前 **场景** 的 **全局订阅** 物化而来；每个 **项目** 的 **项目视图** 由 **项目订阅** 物化而来。两者合并时，项目侧同名技能优先。
- **Harness** 引用一个 **场景**，并启用若干 **MCP 定义**，可选地指定 **模型**。
- 切换 **Harness** 时，先切换 **场景** 并重建视图，再把 **MCP** 与 **模型** 投影到 Agent 的配置文件。**受管 MCP** 名单记录在 **锁** 中，用于下一次合并。
- 每次写入视图或配置前产生一个 **备份**；卸载与更新前，技能版本也移入 **备份**；**恢复** 使用这些备份。
- 注册表里的每个技能 **版本** 最多有一条 **来源记录**；没有记录的版本无法 `update`。
