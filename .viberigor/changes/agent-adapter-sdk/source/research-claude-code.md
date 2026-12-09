# Claude Code 适配描述调研（首版平台 Windows）

调研日期：2026-12-09。只读：未读取真实 ~/.claude、~/.claude.json，未运行 claude。
证据等级：A=官方文档原文；B=官方 issue 或维护者回复；C=社区报告；U=未确认。
说明：以下 issue 页面里均**没有 Anthropic 维护者回复**，只有 github-actions bot 的标签/去重/关闭，所以 issue 内容只能算"issue 中的用户报告"，不能升格为"维护者确认"。本文把这类标 C（社区报告，发生在官方 issue 区）。

## 1. 技能目录与 SKILL.md

| 结论 | 来源 | 等级 |
|---|---|---|
| 用户级 `~/.claude/skills/<name>/SKILL.md`；项目级 `.claude/skills/<name>/SKILL.md`；另有企业级、嵌套 `<subdir>/.claude/skills/`、`--add-dir` 目录、插件 `<plugin>/skills/` | https://code.claude.com/docs/en/skills | A |
| 项目级从启动目录向上到仓库根逐级加载；子目录下的 skills 目录在首次读写该子目录文件时才加载 | 同上 | A |
| 监视 skill 目录变更，增删改在当前会话内生效；新技能不出现可执行 `/reload-skills` | 同上 | A |
| frontmatter：`All fields are optional`，仅 `description` 推荐；`name` 默认取目录名；`name`/description 其余字段见下 | 同上 | A |
| frontmatter 必须以文件第 1 行 `---` 开头；YAML 解析失败时技能仍加载但无字段；未知字段名静默忽略，字段名须与表完全一致 | 同上 | A |
| `description`+`when_to_use` 在技能列表里合计截断到 1,536 字符；description 省略时取正文首个非空行 | 同上 | A |
| `name` 禁止：零宽空格/控制字符、私有区/未分配字符、改变文字方向字符、除单个普通空格外的空白（含首尾空格、连续空格、NBSP）、`<` `>`。保留名：`anthropic-skills`（或以 `anthropic-skills:` 开头）在插件外不加载；不要把技能文件夹命名为 `synced`（任何大小写） | 同上 | A |
| 全部 frontmatter 字段：`name, description, when_to_use, argument-hint, arguments, disable-model-invocation, user-invocable, allowed-tools, disallowed-tools, model, effort, context, agent, background, hooks, paths, shell, metadata, license, compatibility` | https://code.claude.com/docs/en/claude-directory | A |
| 没有 `name` 长度/字符集（如 `[a-z0-9-]`、64 字符）的硬性限制被我读到；上面的禁止字符清单是所见全部 | skills 页（前 100000 字符；末尾 12208 字符未读） | U（对"长度上限"） |
| 另：`~/.claude/skills/.trash/` 是 claude.ai 同步技能被移除后的回收站，工具写入 skills 根时应避开 `.trash`、`synced` | https://code.claude.com/docs/en/claude-directory | A |

## 2. 技能条目是 symlink / junction（关键）

### 官方说法
- 原文："a `<skill-name>` entry in the enterprise, personal, or project location can be a symlink to a directory elsewhere on disk. Claude Code reads `SKILL.md` from the target and loads the skill once even if several locations point at the same target."（https://code.claude.com/docs/en/skills，A）
- 文档**没有提到 junction**（U）；没有写 Windows 与 macOS/Linux 的差别（U）；没有写该能力从哪个版本开始（U）。
- 对照：`.claude/rules/` 明确写了支持 symlink（https://code.claude.com/docs/en/memory，A）。
- 插件技能"对 symlink 处理方式不同"（skills 页，A，细节未读）。

### 各 issue 的具体现象（均无维护者回复，均已 locked）
| Issue | 平台 | symlink 范围 | 现象 | 状态/修复 |
|---|---|---|---|---|
| #37590 https://github.com/anthropics/claude-code/issues/37590 | Linux | 未说明（标题指 `.claude/skills/` 目录） | 本质是文档请求：rules 文档说支持 symlink，skills 文档没写 | 2026-03-26 bot 以重复关闭（dup #36659），无修复 |
| #25367 https://github.com/anthropics/claude-code/issues/25367 | Ubuntu 24.04，CC 2.1.39 | **整个根**：`~/.claude/skills -> dotfiles/.claude/skills`（CLAUDE.md、settings.json 的 symlink 正常） | `/jira` 报 `Unknown skill: jira`，但 Claude 随后直接读文件能执行；报告者的假设是"发现不跟随 symlink，执行读文件跟随"，未验证 | 2026-02-16 bot 以重复关闭（dup #14836），无修复 |
| #14836 https://github.com/anthropics/claude-code/issues/14836（规范跟踪 issue） | macOS（2.0.73；后有人报 2.1.212） | **条目级**：`~/.claude/skills/sourcegraph -> ~/my-skills/sourcegraph`；另有人 16 个条目 symlink | `/skills` 显示 "No skills found"，但模型仍能用；同帖有评论称"整个根 symlink 可用、条目 symlink 也可用"，互相矛盾；有评论说早先可用、近期坏了；社区根因分析（非官方）：用 `readdirSync(withFileTypes)` + `dirent.isDirectory()`，symlink 的 Dirent 返回 false 被跳过 | **仍 open**，有 `area:skills` 标签，无维护者回复、无修复版本（页面所见） |
| #36659 https://github.com/anthropics/claude-code/issues/36659 | macOS | 项目 `.claude` 整个是 symlink；也试了 `.claude/skills -> ../x/.claude/skills` | 自动补全看不到，`/skill` 报 Unknown skill，但技能内容仍能进模型上下文 | 2026-03-24 以重复关闭 |
| #37435 https://github.com/anthropics/claude-code/issues/37435 | macOS，**Desktop** 2.1.81 | 条目 symlink（`browse -> gstack/browse`） | 报告者后来撤回结论："问题与 symlink 无关，Desktop 根本不扫描 `~/.claude/skills/`，只加载云同步技能与已装插件"；并称 CLI 跟随条目 symlink | 以完成关闭（撤回） |
| #38051 https://github.com/anthropics/claude-code/issues/38051 | 未说明，CC 2.1.81 | 根 symlink；条目 symlink 也试过 | 用户级技能不加载；报告者随后自己关闭：**完整复制的真实目录也不加载**，所以不是 symlink 问题 | 报告者关闭 |
| #41177 https://github.com/anthropics/claude-code/issues/41177 | **Windows 11**，版本未写 | **条目级 junction**：`mklink /J ~/.claude/skills/<name> <dev-repo>/<name>`，skills 根是真实目录 | junction 技能**出现在会话开头的技能列表里**（发现部分可用），但立即 `/skill-name` 报 "Unknown skill"/"not a prompt-based skill"；任意一次无关工具调用（Read/Bash）之后同一技能就能调用成功；报告者怀疑初始校验扫描不解析 junction，执行层解析 | 2026-04-03 bot 以重复关闭（dup #34586），无修复 |
| #34586 https://github.com/anthropics/claude-code/issues/34586 | macOS，CC 2.1.74 | **无 symlink**（普通目录） | 技能列在系统提示里但调用报 Unknown skill——说明"Unknown skill"在普通目录下也会出现，不能自动归因于 symlink/junction | 2026-04-15 stale 关闭 |

另有搜索结果标题（只见标题与摘要，未打开原文，等级 C/U）：#68318（Desktop `/` 菜单漏掉 Windows junction/symlink 技能，agent 加载器能解析；摘要称已标 resolved）、#70586（Cowork 在 Windows 不加载 `.claude/skills`，CLI 与 Code 标签正常；resolved）、#80819（Desktop 在新会话 worktree 把 junction 的 `.claude/skills` 实体化成真实目录副本，Windows）、#24140（Windows+网络盘，symlink 的 `.claude` 下 commands 被当重复跳过，自 v2.1.30）。

### 对本项目假设的判断
本项目假设："Claude Code 不跟随条目级目录 symlink，所以用 真实目录 + 内部文件 symlink"。

- **官方文档的现行说法与该假设相反**：官方明说条目可以是指向目录的 symlink（A）。
- 但 issue 证据对**CLI+Windows junction**是混合的：#41177 显示 junction 条目至少会被列出，只是"首次调用前"可能 Unknown skill（C，已被去重关闭，修复未确认）。#14836 对 macOS 条目 symlink 有"不显示/显示正常"互相矛盾的报告，仍 open。没有任何一条是维护者确认的"不支持"。
- 还要注意：#38051、#34586 表明"Unknown skill/不加载"也出现在**无 symlink**的场景，所以现象不能只归因于链接类型。
- 结论：该假设"Claude Code 不跟随条目级目录 symlink"在**官方文档层面不成立**；在**实现层面**对 Windows junction 有一条未解决的社区报告（#41177）显示首次调用异常。"真实目录 + 内部文件 symlink"作为保守回退是安全的，但那条路径（SKILL.md 本身是 symlink）官方文档未说明是否支持——文档只说"`<skill-name>` 条目可以是目录 symlink"，**没有说条目内的文件可以是 symlink**（U），Desktop #37435 里有人贴出代码路径称 `qIt` 会跳过 symlink 的 SKILL.md（该分析被撤回，C，不可靠）。建议用真机实测（Windows 上分别测：目录 symlink、junction、真实目录+文件 symlink、复制）并把结果作为适配器的能力探测，而不是写死假设。

## 3. 指令文件

来源：https://code.claude.com/docs/en/memory（A，除非注明）

| 项 | 结论 |
|---|---|
| 用户级 | `~/.claude/CLAUDE.md`，全项目生效 |
| 项目级 | `./CLAUDE.md` **或** `./.claude/CLAUDE.md`（原文 "stored in either"） |
| 本地级 | `./CLAUDE.local.md`，项目根，建议加入 .gitignore；同目录内追加在 CLAUDE.md 之后 |
| 加载 | 工作目录及其上层的 CLAUDE.md/CLAUDE.local.md 启动时全部拼接加载（跳过文件系统根）；子目录的按需加载；根到当前目录排序，越靠近工作目录越后读 |
| @import | `CLAUDE.md` 可用 `@path/to/import` 导入，导入文件随引用方一起展开加载（深度上限我没读到，U）；项目内文件 symlink/导入到工作目录之外的路径需要用户批准"外部导入"对话框；用户级文件的导入不弹窗 |
| rules | 项目 `.claude/rules/*.md`、用户 `~/.claude/rules/`；无 `paths:` frontmatter 的规则启动时加载，优先级同 `.claude/CLAUDE.md`；有 `paths:` 的在匹配文件被读/写/改时加载；rules 目录支持 symlink（指向工作目录外按"外部导入"处理，批准后只加载没有 `paths` 的）；UNC 网络路径的 symlink 不跟随，`\\wsl$` 不算网络路径 |
| AGENTS.md | 默认仅当工作目录及上层没有 CLAUDE.md/CLAUDE.local.md 时才读 AGENTS.md；`~/.claude/CLAUDE.md` 与 rules 不算 |
| 写入限制 | 文档称 Edit/Write 工具**拒绝写穿 symlink**（针对 CLAUDE.md 是 symlink 的场景）；Windows 上创建 symlink 需管理员或开发者模式，Git 在 `core.symlinks` 关闭时会把 symlink 检出成文本文件 |
| 体量 | 超过 200 行有警告；单文件超过 4 MiB 被跳过 |

**最适合"受管标记区块"写入的位置**（推断，非官方建议，标 U）：
1. 首选**用户级 `~/.claude/CLAUDE.md`** 或 **`~/.claude/rules/<tool>.md`**。后者是整个文件归工具所有，不需要区块标记也不破坏用户内容，且用户级导入/规则不触发批准对话框（A：原文 "User-scope memory files ... load their imports without the dialog"）。
2. 项目级用 `./.claude/rules/<tool>.md`（无 `paths`）整文件托管，比在用户可能手写的 `./CLAUDE.md` 内插入区块更安全；要写区块则 `CLAUDE.local.md`（用户私有、不进 git）较合适。
3. 若必须在 CLAUDE.md 里放内容，可在受管区块里放一行 `@path` 导入指向工具自己的文件。
4. 注意：工具若自己创建了 `CLAUDE.md`/`CLAUDE.local.md`，会使原本靠 `AGENTS.md` 的项目不再读 AGENTS.md（A）。

## 4. 环境变量（settings.json `env`）

| 结论 | 来源 | 等级 |
|---|---|---|
| 文件与作用域：`~/.claude/settings.json`（用户）、`.claude/settings.json`（项目共享）、`.claude/settings.local.json`（项目本地，个人）、managed。Windows 上 `~/.claude` 即 `%USERPROFILE%\.claude` | https://code.claude.com/docs/en/settings | A |
| 优先级（高→低）：managed > 命令行 `--settings` > 项目本地 > 项目共享 > 用户。标量取最高者，列表合并 | 同上 | A |
| `env` 字段：索引描述 "Set environment variables for every session and its subprocesses"，Scope=Any file；是普通键，按上述层级覆盖（具体是整对象覆盖还是逐变量合并，我未读到，U） | https://code.claude.com/docs/en/settings-reference（索引行）、settings 页 | A（索引）/U（合并语义） |
| `env` 值原样复制，不经 shell，`~`、`$HOME` 不展开，路径类变量须写绝对路径 | https://code.claude.com/docs/en/env-vars | A |
| 同一变量在 shell 与 settings `env` 都设时，多数会话以 settings 文件值为准；`env` 里只能设置，不能删除，要覆盖可设为空字符串；从文件里删除某变量不会在运行中会话取消 | 同上 | A |
| 项目/本地 settings 不能设置某些变量（如 `CLAUDE_CONFIG_DIR`、OpenTelemetry 导出变量）；项目共享文件里的多数 `env` 值要等用户"信任文件夹"后才生效 | env-vars 页、settings 页 | A |
| `ANTHROPIC_MODEL` 在 shell 中会盖过任何文件里的 `model`；`ANTHROPIC_DEFAULT_MODEL` 仅在没有文件设 `model` 时生效 | settings 页 | A |

**是否适合承载"场景级环境变量"**：适合。推荐落点是 `.claude/settings.local.json`（项目、个人、不进 git、免信任步骤）或 `~/.claude/settings.json`（全局）。限制：不能写 `CLAUDE_CONFIG_DIR`（项目/本地）；不能展开 `~`；只能加不能删；切换场景时需要自己记录哪些键由工具写入以便清理。写 `env` 时要用 JSON 合并，不要覆盖用户其他键（settings 是严格 JSON，不允许注释/尾逗号，A）。

## 5. 模型

来源：https://code.claude.com/docs/en/model-config、settings-reference（A）。

别名原文表：
- `default`：配合 `--model` 或 `/model`，恢复账号的运行时默认
- `best`：与 `opus` 同
- `fable`：提供商对应的 Fable 模型
- `sonnet`：最新 Sonnet；`opus`：最新 Opus；`haiku`：快速的 Haiku
- `sonnet[1m]`、`opus[1m]`：1M token 上下文变体（当别名已解析到原生 1M 模型时无效果）
- `opusplan`：plan 模式用 opus，执行切 sonnet；另有 `opusplan[1m]`
- 也可用完整模型 ID（如 `claude-sonnet-5`、`claude-opus-5-5` 出现在文档示例）

**`[1m]` 后缀存在**（A）。

设置方式及优先级（原文）：1) 会话内 `/model`；2) 启动 `--model`；3) `ANTHROPIC_MODEL`；4) settings 的 `model`；5) `ANTHROPIC_DEFAULT_MODEL`（需 v2.1.236+）。

`model`：Scope 为 Any file，字符串，别名或完整 ID；`--model` 与 `ANTHROPIC_MODEL` 优先于它，包括管理员设置的 `model`；管理员的 `availableModels` 仍限制选择。

`availableModels`：Scope Any file（原文"Deploy it in managed settings to enforce"），类型字符串数组；条目可以是族别名（`sonnet`）、版本前缀（`claude-sonnet-4-5`，也匹配延伸的后续 ID）、完整 ID。语义：约束 `/model`、`--model`、`model` 键。非 managed 作用域间数组合并；managed 定义时按原样应用并忽略用户/项目/本地添加的条目。设计意图是管理员限制，**不适合当作"用户可选模型清单"来承载场景**（推断，U）。

其他相关键（settings 页提到）：`fallbackModel`、`modelPicker`（v2.1.242+，只认 managed/--settings/用户，项目与本地忽略）、`modelSettings`+`effortLevel`、`modelOverrides`（Anthropic 模型 ID 映射到 Bedrock 等提供商 ID）。别名到版本的解析可用 `ANTHROPIC_DEFAULT_SONNET_MODEL`/`_OPUS_`/`_HAIKU_`/`_FABLE_MODEL` 覆盖（env-vars 页，A）。

注意：别名列表随版本变化很快（本次读到 Sonnet 5.5、Opus 4.7+ 等描述），适配描述里应只存"别名字符串 + 自由文本"，不要写死模型集合。

## 6. MCP

来源：https://code.claude.com/docs/en/mcp（读了前 100000 字符，另读了后段的 OAuth 部分，中间未全读）。

| 项 | 结论 | 等级 |
|---|---|---|
| 三种作用域与存储 | local（默认）：仅当前项目、私有，存于 `~/.claude.json` 的**该项目路径下**；project：`.mcp.json` 在项目根，可入版本库；user：所有项目，存于 `~/.claude.json` | A |
| 优先级 | local > project > user > 插件提供 > claude.ai 连接器；"整个 server 条目取自一个来源，不跨作用域合并字段" | A |
| `~/.claude.json` 的具体 JSON 结构 | 文档只说 user 范围存于 `~/.claude.json`、local 存于"项目路径下"；**顶层 `mcpServers`、`projects[<path>].mcpServers` 的精确形状文档原文我没读到** | U（社区常见做法与此一致，但此处不算证据） |
| `.mcp.json` | 顶层 `mcpServers`；stdio 用 `command`/`args`/`env`；远程用 `type` + `url`（+`headers`） | A |
| `type` | 可取 `stdio`、`http`、`sse`、`ws`；`streamable-http` 是 `http` 的别名；**有 `url` 无 `type` 是配置错误**（无 type 被当作 stdio）；`sdk` 仅 SDK 宿主使用 | A |
| 变量展开 | 在 `command`、`args`、`env`、`url`、`headers` 中支持 `${VAR}` 和 `${VAR:-default}`；空字符串视为已设置；远程 `url`/`headers` 里 `ANTHROPIC_API_KEY`、`ANTHROPIC_AUTH_TOKEN` 等读作空 | A |
| CLI | `claude mcp add --transport http|sse <name> <url>`；`claude mcp add [options] <name> -- <command> [args...]`；`add-json <name> '<json>'`；`--scope/-s local|project|user`；`--env/-e`、`--header/-H`；还有 `list/get/remove/login/logout/reset-project-choices` | A |
| settings 开关 | `enabledMcpjsonServers`、`disabledMcpjsonServers`（任何 settings 文件里的 disabled 都会拒绝）、`enableAllProjectMcpServers`、`allowedMcpServers`、`deniedMcpServers`：索引行 Scope=Any file；**在不受信文件夹中提交到 `.claude/settings.json` 的 enabled/enableAll 被忽略**；`disabledMcpServers`/`enabledMcpServers`（存于 `~/.claude.json`、按项目）与上面 `...McpjsonServers` 无关 | A（索引与摘录）；键的完整语义 U |
| 项目 `.mcp.json` 需批准 | 交互式会话中"已批准"的项目 MCP 才加载 | A（claude-directory） |
| Windows `cmd /c npx` | 官方 mcp 页（前 100000 字符）**没有**该包装的说明；搜索也未见官方 Windows 专节；快速入门称 `claude mcp add` 在各 shell（含 PowerShell/CMD）行为相同。是否需要 `cmd /c` | U |
| Windows 关闭行为 | 关闭 server 的 stdin，300ms 后仍在则结束进程树 | A |

## 7. CLAUDE_CONFIG_DIR 与"已安装"判定

| 结论 | 来源 | 等级 |
|---|---|---|
| `CLAUDE_CONFIG_DIR` 把个人设置、会话历史、插件和 **`.claude.json` 文件**改到另一个目录 | https://code.claude.com/docs/en/claude-directory（"use a different directory for your personal settings, session history, plugins, and `.claude.json` file"） | A |
| settings 页同句："Claude Code then stores your settings, session history, and plugins there"（这里没提 `.claude.json`，与上一条略不同，以 claude-directory 页为准） | https://code.claude.com/docs/en/settings | A |
| `~/.claude/child-logs/` 在设了 `CLAUDE_CONFIG_DIR` 时仍留在 `~/.claude`（个别例外） | claude-directory 页 | A |
| `CLAUDE_CONFIG_DIR` 不能在项目/本地 settings 的 `env` 里设；写在用户 `env` 时要写绝对路径 | env-vars 页 | A |
| `CLAUDE_CONFIG_DIR` 设置后 `~/.claude.json` 的**确切新位置**（是 `<dir>/.claude.json` 还是别处）、以及 `~/.claude/skills`、`CLAUDE.md`、`rules/` 是否全部随之移动 | env-vars 页的 CLAUDE_CONFIG_DIR 行未读到（页面被截断，仅读前 100000 字符）；claude-directory 页只列到"个人设置、会话历史、插件、.claude.json" | U（对 skills/CLAUDE.md 具体子路径） |
| `~/.claude.json` 若缺失，Claude Code 会在启动会话或运行如 `claude auth status` 的子命令时创建（`--version`/`--help` 不创建） | claude-directory 页 | A |
| `~/.claude/settings.json`：安装本身不创建任何 settings 文件 | settings 页 | A |
| 原生安装位置（Windows）：`%USERPROFILE%\.local\bin\claude.exe` 与 `%USERPROFILE%\.local\share\claude`（来自卸载步骤）；macOS/Linux 为 `~/.local/bin/claude` → `~/.local/share/claude/versions/` | https://code.claude.com/docs/en/setup | A |
| 其他安装方式：WinGet（`Anthropic.ClaudeCode`）、npm（`@anthropic-ai/claude-code`，Windows 为 `win32-x64`/`win32-arm64` 二进制）、Homebrew、Linux 包管理器 | 同上 | A |
| 官方验证方式：`claude --version`（打印版本号）、`claude doctor`（只读诊断，不启动会话） | 同上 | A |
| Desktop 应用、VS Code 扩展、JetBrains 插件也写 `~/.claude/` 目录，所以 **`~/.claude` 目录存在不等于装了 CLI** | 同上（"Remove configuration files"段） | A |

**"已安装"判定建议**（推断，U）：以可执行文件为准——PATH 上有 `claude`，或 `%USERPROFILE%\.local\bin\claude.exe` 存在；`~/.claude` 目录存在仅可作为"用过/配置过"的弱信号。不要为探测而运行 `claude`（它会读真实目录）。若要读取配置目录，先看 `CLAUDE_CONFIG_DIR`（进程环境变量），未设时才用 `%USERPROFILE%\.claude` 与 `%USERPROFILE%\.claude.json`。

## 未读完 / 局限
- skills 页末尾 12208 字符、model-config 页 100000 字符之后、settings-reference 100000 字符之后（含 `env` 完整条目、"Variables Claude Code ignores in env"、global config 列表）、env-vars 页 100000 字符之后（含 `CLAUDE_CONFIG_DIR` 完整行）、mcp 页中段，均未读到；对应结论已标 U。
- 所有 GitHub issue 没有维护者回复；修复版本一律为"未确认"。
- Windows 上我没有做任何实测（题目要求只读，且不得运行 claude）。
