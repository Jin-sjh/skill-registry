# skill-registry 使用手册（完整版）

> 一份内容真源（registry）+ 全局/项目两层视图（view）+ 跨 Agent 共享的场景（scene = 技能 + MCP + 模型）。
> 参考 pnpm 的 store + 解析视图范式：正文只存一份，视图用 symlink 重建。

本手册覆盖全部指令与所有边界行为。若只想快速上手，可直接跳到第 8 节「一个完整场景示例」。

---

## 1. 几个概念如何分工

- **注册表（registry）**：技能正文只存一份。
- **场景（scene）**：一个完整的工作环境 = 一组技能 + 一组 MCP server + 一个模型档位。场景定义在共享场景文件里，所有 Agent 共用；某个 Agent 需要不同时，写该 Agent 的覆盖。
- **Agent**：各自记住自己的当前场景（可以不同），`skills use <场景>` 一次切换技能视图、MCP 与模型。
- **全局 / 项目**：视图的范围。项目可以固定一个场景，也可以只在当前场景之上追加技能。

```text
注册表（唯一真源）
共享场景文件 workbench.toml
  ├── scene general   技能 [...]  MCP []        无模型
  └── scene knowledge 技能 [...]  MCP [search]  档位 pro
各 Agent 的 config.toml：当前场景 + 设置 + 覆盖
  ├── workbuddy   当前场景 knowledge ──► ~/.workbuddy/skills、.mcp.json、models.json
  └── claude-code 当前场景 knowledge ──► ~/.claude/skills、~/.claude.json、settings.json
```

> 从旧版本升级：原来每个 Agent 各一份的 `[scenes]`、`[harness]`、`[[mcp]]` 会在第一条改动场景的命令时自动迁移到共享场景文件，见第 9 节。harness 已并入场景。

---

## 2. 存储结构

```text
~/.workbuddy/skills-registry/       # 唯一真源：所有技能正文（含版本子目录）
  docx-to-wiki-ingest/0.0.0/SKILL.md
  web-to-wiki-ingest/0.0.0/SKILL.md

~/.workbuddy/skills/                # 全局 view（可重建，默认只放 symlink）
~/.workbuddy/skills.bak.<时间戳>/    # 每次 sync 前的自动备份（同结构副本）

<project>/.skills.toml              # 当前项目订阅配置
<project>/.workbuddy/skills/         # 项目 view（只放 symlink）

~/.config/skills/workbench.toml      # 共享场景文件：场景、MCP 定义库、档位预设、项目登记表
~/.config/skills/config.toml         # workbuddy 的配置：当前场景、设置、覆盖（其他 Agent 在 ~/.config/skills-<agent>/）
~/.config/skills/.skills.lock        # 全局解析锁（记录已物化的技能+hash+场景）
~/.config/skills/harness.lock        # 投影记录（按目标文件记录受管的 MCP、模型与备份，供 restore）
<project>/.skills.lock               # 项目解析锁
<project>/.mcp.json                  # 项目级 MCP 投影目标（按 agent 约定路径）
```

要点：

- **registry 不区分「全局正文」和「项目正文」**；scope 只是订阅关系。同一技能被多个项目引用，只保留一份内容。
- **view 是派生的、可随时重建**；删掉 view 里的 symlink 不会动 registry 正文。
- **视图目录里的非技能文件永远受保护**：`.DS_Store`、JSON 元数据（如 `agent-created-skills.json`、`_bm_skillid_migration.json`）、`.bak` 目录等不会被任何 prune 操作删除。

---

## 3. 安装与运行

### 3.1 从 GitHub 获取并安装（首次 / 换机器）

```bash
git clone https://github.com/Jin-sjh/skill-registry.git
cd skill-registry
npm install
npm run build
npm link            # 可选：注册全局 skills 命令
```

### 3.2 在本地仓库内安装

```bash
cd ~/dev/skill-registry-cli   # 替换为你的本地仓库实际路径
npm install
npm run build
npm link            # 可选：注册全局 skills 命令
```

### 3.3 使用方式

- 未注册全局命令时，用 `npm run skills -- <命令>`。
- 注册后，直接用 `skills <命令>`。
- 注册后的全局命令位于 npm 全局 bin 目录，可用 `which skills` 查看实际路径。

> 若后续发布到 npm，可省略 clone 与构建步骤，直接 `npm install -g skill-registry-cli` 全局安装（安装后即提供 `skills` 命令）。

---

## 4. 首次接入（init、import、install）

技能进入注册表有三条路：`import` 导入视图里已有的技能，`install` 从本地目录、ZIP 或 GitHub 安装。`init` 只做首次引导，不再搬运技能。三者都默认只预览，加 `--apply` 才写入。

> **BREAKING**：`init` 不再吸入技能。原来的 `init`、`init --apply`、`init --project` 改名为 `import`、`import --apply`、`import --project`，输出与原来相同。旧写法 `init --apply` 与 `init --project` 仍被接受，但只提示改用 `import`，不执行吸入。

### 4.1 首次引导：`skills init`

```bash
skills init
```

- 全局配置不存在时创建它（默认 `general` 场景、lenient、symlink）；已存在则跳过并说明；
- 列出检测到的 Agent；
- 不碰视图与注册表。

### 4.2 导入已有技能：`skills import`

```bash
skills import            # 预览：当前 Agent 全局视图里含 SKILL.md 的技能
skills import --apply    # 复制进注册表；原视图目录不会自动删除（之后由 sync 重建）
```

预览输出：

```text
扫描来源: ~/.workbuddy/skills
注册表目标: ~/.workbuddy/skills-registry
发现 61 个全局技能可迁入注册表：
  (已存在) frontend-dev@1.0.0
  (待复制) my-skill@0.0.0
预览模式（未改动）。确认无误后执行 --apply。
```

导入的版本在来源索引里记为“导入”，`update` 不检查它们。

### 4.3 项目技能纳管：`skills import --project`

```bash
skills import --project          # 预览当前项目视图可吸入的技能
skills import --project --apply  # 执行吸入，并创建 <project>/.skills.toml
```

把当前项目视图中的技能正文吸入**同一个全局 registry**，并按需创建项目 `.skills.toml`（初始将项目技能登记进当前 active 场景的项目订阅）。

> 注意：`import --project` 不是「注册一个项目」，而是「把项目自带的技能纳管进全局 registry + 生成项目订阅配置」。

### 4.4 安装新技能：`skills install <来源>`

```bash
skills install ./my-skill                          # 本地目录
skills install D:/downloads/skills.zip             # 本地 ZIP（绝对路径）
skills install https://example.com/skills.zip      # ZIP 地址
skills install github:owner/repo                   # GitHub 公开仓库的默认分支
skills install github:owner/repo/skills/demo@v1.2  # 子路径与 ref
skills install https://github.com/owner/repo/tree/main/skills/demo
skills install <来源> --skill alpha --skill beta   # 来源里有多个技能时点名
skills install <来源> --all                        # 或者全部安装
skills install <来源> --apply                      # 执行
```

- 来源里的每个技能在临时目录里准备和校验（`SKILL.md` 的名字与版本、版本号格式、路径安全），全部通过后才改名换入注册表；任何一步失败都不会留下半装的版本。
- 注册表里已有同名同版本：内容相同则跳过，内容不同则报告冲突，不覆盖。
- 预览列出每个技能的名字、版本与其中的可执行脚本（`.sh`、`.ps1`、`.py` 等），安装前请确认来源可信。
- GitHub 只支持公开仓库，经 `api.github.com` 下载仓库 ZIP；不读取任何令牌。
- 每个入库的版本都记录来源（注册表根目录的 `.skills-sources.toml`），`update` 据此检查更新。

---

## 5. 配置文件详解

### 5.1 共享场景文件：`~/.config/skills/workbench.toml`

```toml
schema = "1"
migrated_from = ["workbuddy", "claude-code"]   # 已迁移的 Agent（自动维护）

[scenes.general]
skills = ["frontend-dev", "code-review"]
mcp = []

[scenes.knowledge]
skills = ["docx-to-wiki-ingest", "web-to-wiki-ingest", "llm-wiki-init", "markdown-formatter"]
mcp = ["search"]
model = { tier = "pro" }              # 或 model = { name = "具体模型名" }

[[mcp]]
name = "search"                       # 定义库里的名字；投影名缺省相同（server_name 可改）
type = "stdio"
command = "npx"
args = ["-y", "mcp-search"]
env = { API_KEY = "xxx" }

[tiers.presets.custom]
pro = "my-model"
```

| 字段 | 说明 |
|---|---|
| `scenes.<名>.skills` | 技能名，可带版本或范围（`foo@1.0.0`、`foo@^1.2.0`）；**只包含列出的技能**（不再有“空 = 全部”） |
| `scenes.<名>.mcp` | 启用的 MCP 定义名 |
| `scenes.<名>.model` | 模型档位或具体模型名；没有时 `use` 不改模型 |
| `[[mcp]]` | MCP 定义库（`skills mcp add/edit/remove` 维护） |
| `tiers.presets.<预设>` | 档位到模型名的映射，覆盖内置预设（见 15.2） |

另有自动维护的 `harness_aliases`（旧 harness 改名记录）、`skipped_agents`（迁移时排除的 Agent）与 `[[projects]]`（项目登记表）。

### 5.2 Agent 配置：`~/.config/skills/config.toml`

```toml
schema = "2"
active_scene = "knowledge"
mode = "lenient"
link = "symlink"
share_registry = true
tier_preset = "custom"          # 可选，缺省按 Agent（claude-code 为 claude、codex 为 openai、其余为 custom）

[overrides.knowledge]           # 可选：本 Agent 对某场景的差异化覆盖
skills = ["docx-to-wiki-ingest", "web-to-wiki-ingest"]
model = { name = "special-model" }
```

| 字段 | 说明 |
|---|---|
| `active_scene` | 本 Agent 的当前场景 |
| `mode` | `lenient` 或 `strict`（第 10 节） |
| `link` | `symlink`（默认）、`copy` 或 `auto`（见下） |
| `share_registry` | 是否使用共享注册表 |
| `overrides.<场景>` | 覆盖哪一项就整项替换共享定义的那一项（技能、MCP 或模型） |

`link = "auto"` 按各 Agent 描述里的顺序依次尝试：Windows 上为 symlink → junction → 复制（`codex` 不使用 junction），其他平台为 symlink → 复制。实际采用的方式写在输出里（如 `junction …`、`copy(symlink 不可用，已复制) …`）。

整目录复制先写到点开头的临时目录，成功后再替换旧条目；视图里有链接时，自动备份只记录“条目 → 目标”，`restore` 会重建这些链接。

设置用 `skills config set` 修改（第 6.12 节），不必手改文件。

### 5.3 项目配置：`<project>/.skills.toml`

```toml
name = "flowai-studio"
inherit_global = true
scene = "work"                  # 可选：项目固定的场景（skills use work --scope project 写入）

[scenes.work]
project = ["vue-debug-helper", "flowai-analysis"]   # 项目追加：只在当前（或固定）场景为 work 时生效
```

- 没有 `scene` 时，项目跟随各 Agent 的当前场景，项目视图只含同名场景的项目追加。
- 有 `scene` 时，项目视图 = 固定场景的技能 + 项目追加（第 11 节）。
- `inherit_global` 只影响项目解析是否把全局技能作为项目侧输入；它**无法阻止** Agent 扫描全局视图目录。

---

## 6. 指令全集（核心）

带 `--apply` 的命令默认只预览，不改任何文件。**未指定 Agent**（没有 `--agent`，也没有 `SKILLS_AGENT`）时，`use`、`sync`、`add`、`remove` 作用于本机检测到的全部 Agent，逐个输出（`== workbuddy ==`）；指定时只作用于该 Agent。

| 指令 | 作用 | 改视图？ | 改配置？ | 备注 |
|---|---|---|---|---|
| `init` | 首次引导：创建配置，列出检测到的 Agent | 否 | 是 | 不吸入技能，见第 4 节 |
| `import [--project] [--apply]` | 把视图里已有的技能导入 registry | 否 | 是（apply） | 导入的技能加入 `general` |
| `install <来源> ... [--apply]` | 从本地目录、ZIP 或 GitHub 安装 | 否 | 否 | 不自动订阅，结果提示 `skills add` |
| `update [<名>] [--apply]` | 检查有来源记录的技能是否有更新 | 否 | 否 | 同版本替换前先备份 |
| `uninstall <名>[@版本] [--force] [--apply]` | 从 registry 卸载一个版本 | 是（先备份） | 否 | 仍被订阅时需 `--force` |
| `use <场景> [--scope global\|project] [--keep] [--adopt] [--dry-run]` | 激活场景：技能、MCP、模型一起切换 | 是（**默认收窄**，先备份） | 是 | 不再隐式新建场景，见 6.2 |
| `sync [--global\|--project] [--prune] [--dry-run] [--restore <path>]` | 按当前场景重建视图 | 是 | 否 | 收窄必须加 `--prune` |
| `add <名>[@范围] [--project] [--scene <s>] [--override]` | 把技能加入场景并同步 | 是（只增） | 是 | 先校验，见 6.4 |
| `remove <名> [--project] [--scene <s>] [--override]` | 从场景移除技能并同步 | 是（不 prune） | 是 | 未订阅时明确提示 |
| `scene ...` | 场景管理 | 否 | 是 | 见 6.6 |
| `list` / `why` / `store orphans` | 注册表清单、技能来龙去脉、无人选中的版本 | 否 | 否 | 读共享场景与各 Agent 的覆盖 |
| `restore [<序号或 ID>] [--apply]` | 列出与恢复备份 | 视备份类型 | 视备份类型 | 恢复前先备份当前内容 |
| `doctor [--fix]` | 健康检查 | `--fix` 时（先备份） | 否 | 默认只报告 |
| `config get` / `config set` | 设置 | 否 | 是 | 见 6.12 |
| `agent list` / `agent set-path` | Agent 的检测状态、路径与支持的配置面 | 否 | `set-path` 时 | 见 6.12 |
| `migrate [--apply] \| --rollback [--apply]` | 预览、执行、回退迁移 | 否 | 是（apply） | 见 6.13 |
| `mcp ...` | MCP 定义库 | 否 | 是 | 见第 15 节 |
| `harness ...` | **已过期**：harness 已并入场景 | 同 `use` | 是 | 仍可用，见 15.4 |

### 6.1 `skills init`、`import`、`install`

见第 4 节。补充：`import --apply` 把导入的技能加入 `general` 场景（不再有“空订阅 = 全部技能”，不加入就看不到）；`install --apply` 不自动订阅，按结果提示 `skills add <名>`。

### 6.2 `skills use <场景>` —— 激活场景

```bash
skills use knowledge --dry-run     # 先预览
skills use knowledge               # 技能、MCP、模型一起切换；默认收窄视图
skills use knowledge --keep        # 不收窄，保留视图里的旧技能
skills use work --scope project    # 只让当前项目固定在 work（写 .skills.toml 的 scene）
skills use --scope project --unpin # 取消项目固定，跟随全局
skills --agent claude-code use dev # 只作用于一个 Agent
```

执行顺序（每个目标 Agent 各做一遍）：

1. 场景必须已存在（`use` 不再隐式新建；不存在时报错并提示 `skills scene add <名>`）；
2. 记下该 Agent 的当前场景；
3. 备份并重建视图：**默认收窄**——只移除 `.skills.lock` 记录过、由本工具物化的条目，你手放的技能目录不删；`--keep` 不收窄；
4. 投影 MCP：把场景启用的 server 合并写入该 Agent 的 MCP 文件；场景没有 MCP 时移除本工具受管的 server；手写的 server 不动（同名手写 server 跳过并提示，`--adopt` 接管）；
5. 投影模型：场景有模型时按档位与该 Agent 的预设写入；场景没有模型时不改模型；
6. 写投影记录（`harness.lock`，按目标文件分条）。

`--dry-run` 只打印将要执行的动作，不写任何文件、不备份。示例（两个 Agent 都检测到）：

```text
$ skills use knowledge
== workbuddy ==
已切换到场景 knowledge
已备份全局视图 -> ~\.workbuddy\skills.bak.<时间戳>
已移除 ~\.workbuddy\skills\frontend-dev
copy(symlink 不可用，已复制) ~\.skills-registry\docx-to-wiki-ingest\1.0.0 -> ~\.workbuddy\skills\docx-to-wiki-ingest
...
✓ 已同步场景 knowledge：全局 4 个
== claude-code ==
...
```

### 6.3 `skills sync` —— 手动重建视图

```bash
skills sync                       # 同时同步全局 + 当前项目（全部检测到的 Agent）
skills sync --global              # 只同步全局视图
skills sync --project             # 只同步当前项目视图
skills sync --dry-run             # 只预览，不改任何文件
skills sync --prune               # 重建并删除不在当前场景里的受管技能（收窄）
skills sync --restore <path>      # 从备份恢复视图（也可以用 skills restore，见 6.10）
```

`sync` 只管技能视图，不投影 MCP 与模型（那是 `use` 的事）；默认不 prune。

### 6.4 `skills add <名>` —— 把技能加入场景

```bash
skills add frontend-dev --scene work            # 加入 work 场景（共享定义，所有 Agent 生效）
skills add demo@^1.2.0 --scene work             # 带版本范围
skills add vue-debug-helper --project           # 加入当前项目的项目追加
skills --agent codex add web-search --scene work --override   # 只写 codex 对 work 的覆盖
```

- 先校验：注册表里有这个技能、有满足范围的版本、场景存在；任何一项不满足都不写配置。
- 不写 `--scene` 时用目标 Agent 的当前场景；各 Agent 当前场景不同时要求写 `--scene`。
- 写入后立即同步（只增不减，不 prune）。

### 6.5 `skills remove <名>` —— 从场景移除

```bash
skills remove frontend-dev --scene work
skills remove vue-debug-helper --project
```

只改场景，**不删 registry 正文**，也不从视图删除（`sync --prune` 或下一次 `use` 才移除）。技能不在该场景里时输出“<技能> 不在场景 <名> 的订阅里”，不写配置。

### 6.6 `skills scene` —— 场景管理

```bash
skills scene list                          # 全部场景，* 标出各 Agent 的当前场景
skills scene show knowledge                # 共享定义、本 Agent 的生效内容、各 Agent 的覆盖
skills scene add review [--from work]      # 新建（--from 复制已有场景）
skills scene rename review code-review     # 改名（各 Agent 的当前场景、覆盖、项目固定随之改）
skills scene remove code-review            # 删除；general 不可删，仍是某个 Agent 的当前场景时拒绝
skills scene set-model knowledge --tier pro   # 模型档位：lite / standard / pro / fast / max
skills scene add-mcp knowledge search      # 启用 MCP 定义库里的 search
skills scene remove-mcp knowledge search
skills scene capture mine --from-agent claude-code [--apply]   # 抓取某个 Agent 当前的技能、MCP 与模型
skills scene export knowledge --out knowledge.toml             # 导出可移植文件
skills scene import knowledge.toml [--as kb] [--apply]         # 导入
```

```text
$ skills scene list
场景（2）：
  general  技能 5 · MCP 0 · 无模型
* knowledge  技能 4 · MCP 1 · 档位 pro  （当前：workbuddy, claude-code）
```

- `set-model`、`add-mcp`、`remove-mcp` 加 `--override`（并用 `--agent` 指定）时只改那个 Agent 的覆盖。
- `capture` 反推不出档位时要求 `--model-tier <档位>` 或 `--keep-model`；默认预览，`--apply` 写入。
- `export` 的文件格式为 `skills-scene/1`：技能写成“名称@版本 + 安装来源”，MCP 定义里 `env` 与 `headers` 的值清空、只留键名，疑似密钥的参数一并清空（`--allow-secrets` 保留）。`import` 遇到同名场景时内容相同则复用、不同则要求 `--as`；结果里列出需要补填的键与缺少的技能。

### 6.7 `skills list` —— 注册表里有哪些技能

```bash
skills list                       # 注册表里的每个版本
skills list --scene work          # 只列 work 场景选中的版本
skills --agent claude list        # 只看一个 Agent 的状态
skills list --orphans             # 同 store orphans
skills list --effective           # 当前 Agent 的 global / project / effective 三组
```

```text
  demo@1.0.0  来源: GitHub owner/repo/skills/demo  场景: general, work  当前场景: 是  Agent: claude-code(link), codex(copy-stale)
```

“场景”一栏来自共享场景定义加当前 Agent 的覆盖，以及当前项目里选中这个版本的场景。

### 6.8 `skills why <名>` —— 一个技能从哪来、到哪去

输出注册表里的各版本、来源与 `depends_on`；依赖它的技能；订阅它的场景（共用注册表的全部 Agent，加上当前项目；共享定义的来源配置为 `workbench.toml`，覆盖的来源为该 Agent 的 `config.toml`）；各 Agent 视图里的状态；是否在当前 Agent 生效，未生效时说明原因。

### 6.9 `skills doctor` —— 健康检查

```bash
skills doctor          # 只报告，不改任何文件
skills doctor --fix    # 安全修复
```

逐项输出 `✓`、`⚠️`、`❌`，末行合计。检查：

- 全局配置、共享场景文件（`workbench.toml`）、项目配置、来源索引、`harness.lock` 能否解析；
- **迁移状态**：还有未迁移的旧配置时报警告；上次迁移没有完成（留下迁移日志或 `.pending`）时报错误（下一条 skills 命令会自动复原）；迁移时被 `--skip-agent` 排除的 Agent、迁移后配置被旧版本改写（不再是 schema 2）的 Agent 报警告；
- Agent 目录、注册表版本目录与 `SKILL.md` 版本是否一致；悬空链接、过期副本与其他视图条目；
- 每个投影目标文件里受管的 MCP 与模型是否被外部改动（旧锁没有摘要时报告“无法判断”，重新 `skills use` 一次即可）；
- 依赖扫描：正文提到、却没有在 `depends_on` 声明的技能。

`--fix` 只处理订阅解析结果里、且注册表版本存在的条目，动手前先备份视图，不删除任何条目，不改配置与注册表。

### 6.10 `skills store orphans` 与 `skills restore`

```bash
skills store orphans                 # 不被任何场景选中的版本（只读，从不删除）
skills restore                       # 列出全部备份，带序号与 ID
skills restore 3                     # 预览第 3 份
skills restore view:claude-code:2026-12-11T10-15-00-000Z --apply
```

`store orphans` 的判断范围是共用同一注册表的全部 Agent 的全部场景（共享定义套覆盖），以及当前项目的 `.skills.toml`。`restore` 能恢复的备份类型（视图、MCP、模型、卸载、更新）、保留上限（每个目标最近 20 份）与第 9 节相同；`sync --restore <路径>` 与 `harness restore <名>` 继续可用。

### 6.11 `skills update` 与 `skills uninstall`

```bash
skills update                     # 检查全部有来源记录的技能（只读）
skills update demo --apply        # 只更新 demo
skills uninstall demo             # 预览：版本、谁在订阅、哪些视图链接或复制了它
skills uninstall demo@1.0.0 --apply
skills uninstall demo --apply --force   # 仍被订阅时
```

`uninstall` 检查共用注册表的全部 Agent 的全部场景与当前项目；仍被订阅时需要 `--force`。不再有“空订阅 = 全部技能”，没有任何场景列出它时直接可卸。

### 6.12 `skills config` 与 `skills agent`

```bash
skills config get                        # 全部设置
skills config set mode strict            # 按 Agent：mode、link、share-registry、tier-preset
skills config set tier-preset claude
skills config set tiers.custom.pro my-model   # 共享：某套预设里某档位对应的模型名
skills agent list                        # 每个 Agent：检测状态、视图目录、MCP 文件与格式、各配置面是否支持
skills agent set-path codebuddy mcp ~/.codebuddy/mcp.json   # 改某个配置面的路径（写 agents.toml 的 [overrides.<agent>]）
```

按 Agent 的设置写在该 Agent 的 `config.toml`（`--agent` 指定，缺省为当前 Agent），不触发迁移；`tiers.*` 写在共享场景文件里。

### 6.13 `skills migrate` —— 迁移与回退

```bash
skills migrate                         # 预览：会改哪些文件、各场景如何展开或合并
skills migrate --apply                 # 执行（先备份每个改写的文件）
skills migrate --skip-agent codex      # 某个 Agent 暂不参与（保持旧配置，记入 skipped_agents）
skills migrate --rename "my scene=my-scene"   # 迁移时修正不合法的场景名
skills migrate --rollback              # 预览回退最近一次迁移
skills migrate --rollback --apply
```

一般不需要手动运行：**第一条会改动场景的命令（`use`、`add`、`scene add`、`mcp add` 等）会先在内存里校验、再自动迁移**，并输出迁移内容；只读命令（`list`、`why`、`scene list` 等）不迁移，只在标准错误提示“配置尚未迁移”。迁移规则与回退细节见第 9 节。

```text
$ skills migrate
迁移预览（未写入）：
  workbuddy：~\.config\skills\config.toml
共享场景：general, work
  workbuddy 的场景 general：空订阅展开为 2 个技能
执行：skills migrate --apply
```

---

## 7. 收窄视图（prune）

**只有 `use` 默认收窄**；`sync`、`add`、`remove` 默认不 prune，`--prune` 才收窄。

- `use <场景>`：先备份视图，再移除不在新场景里的受管条目。受管条目 = `.skills.lock` 记录过、由本工具物化的技能；你手放进视图的技能目录不删。要保留旧技能，加 `--keep`。
- `add` / `remove` / `sync`：只增不减，视图里的旧技能保留，直到 `sync --prune` 或下一次 `use`。

prune 删什么、不删什么：

- **删**：视图中属于受管技能、但不在当前解析集里的条目（链接或副本）。
- **不删**：`.DS_Store`、JSON 元数据（`agent-created-skills.json`、`_bm_skillid_migration.json` 等）、`.bak` 目录、没有被本工具物化过的技能目录。
- **不删 registry 正文**：视图随时可重建。

撤销收窄：

```bash
skills restore                    # 找到 use 之前的视图备份
skills restore <ID> --apply
skills use general                # 或者切回包含全部技能的场景
```

---

## 8. 一个完整场景示例（knowledge）

目标：建一个「知识沉淀」场景，只暴露 4 个技能，再给它启用一个 MCP、设模型档位，一键切换。

```bash
# 1. 新建场景并加入技能（add 先校验，再同步当前场景，不收窄）
skills scene add knowledge
skills add docx-to-wiki-ingest --scene knowledge
skills add web-to-wiki-ingest  --scene knowledge
skills add llm-wiki-init       --scene knowledge
skills add markdown-formatter  --scene knowledge
skills scene show knowledge

# 2. 启用 MCP、设模型档位（下次 use 生效）
skills mcp add search --type stdio --command npx --args -y,mcp-search --env API_KEY=xxx
skills scene add-mcp knowledge search
skills scene set-model knowledge --tier pro

# 3. 先预览，再切换：视图收窄到 4 个技能，MCP 与模型写入各 Agent 的配置
skills use knowledge --dry-run
skills use knowledge
```

第 3 步对每个检测到的 Agent 输出一段。档位按该 Agent 的预设解析：Claude Code 缺省用 `claude` 预设，`pro` 写成 `opus`；预设里没有这个档位时跳过模型投影并提示设置方法（不自动取近似）：

```text
已写入 server search -> ~\.workbuddy\.mcp.json
⚠️ tier-unmapped：预设 custom 没有档位 pro 对应的模型，跳过模型投影（在 workbench.toml 的 [tiers.presets.custom] 中设置 pro = "<模型名>"）
== claude-code ==
...
已写入 server search -> ~\.claude.json
已设置模型 opus -> ~\.claude\settings.json
```

切回：`skills use general`（`general` 始终存在）。

---

## 9. 安全、迁移与回滚

- 非 dry-run 的视图重建先备份视图（`<视图目录>.bak.<时间戳>`），投影先备份目标文件（`<文件>.bak.<时间戳>`）；`skills restore` 列出与恢复。
- 只有本工具物化过的技能会被收窄删除；非技能文件永不删除；手写的 MCP server 与模型设置永不删除，只移除投影记录里的受管项。
- 配置与锁文件先写临时文件再改名，不留半写状态。

### 9.1 自动迁移

升级到场景模型后，旧配置（各 Agent 的 `config.toml` 里的 `[scenes]`、`[harness]`、`[[mcp]]`）在第一条会改动场景的命令时自动迁移：

- 写共享场景文件 `~/.config/skills/workbench.toml`，各 Agent 的 `config.toml` 改为 schema 2（只留当前场景、设置与覆盖）；
- 宽松模式下订阅为空的场景展开为迁移当时注册表里的全部技能名；各 Agent 同名场景内容相同则合并，不同则以一份为共享定义、其余写成覆盖；`[harness.x]` 变成同名场景（与已有场景重名时改名并记 `harness_aliases`）；检测到但没有配置的 Agent 也为它建配置。**每个 Agent 迁移前后的生效技能、MCP 与模型投影结果相同**；
- 改写的每个文件先备份为 `<文件>.pre-scene-model.<时间戳>`；迁移日志与提交点保证进程中途被杀时下次启动自动复原；
- 之后新检测到的 Agent 增量纳入（它原来生效的技能保持不变）。

应急开关：环境变量 `SKILLS_NO_MIGRATE=1` 时不迁移，会改动场景的命令返回“需要先迁移”，其余命令照常。

### 9.2 回退与降级

```bash
skills migrate --rollback          # 预览
skills migrate --rollback --apply  # 各 config.toml 复原为迁移前的备份，迁移时新建的配置删除，workbench.toml 改名保留
```

迁移之后在新模型下的修改不会带回旧配置（它们留在改名后的共享场景文件里）；视图与投影文件不受影响，需要时用 `skills restore`。

降级到旧版本：先 `skills migrate --rollback --apply`，再安装旧版本。

> ⚠️ **桌面端与命令行需同时升级**。旧版本读到 schema 2 的配置会当作没有场景，写配置时会丢掉 schema 2 的键；迁移之后某个 Agent 的配置不再是 schema 2 时，`doctor` 报警告（下一条改动场景的命令会重新迁移它）。

---

## 10. lenient 与 strict

> **BREAKING**：不再有“空订阅 = 全部技能”。场景只包含列出的技能；迁移时空场景已展开为当时的全部技能，之后新装的技能要 `skills add` 才会出现。

- lenient：缺少 `depends_on` 时只警告；
- strict：只物化场景里的技能及其 `depends_on` 闭包，缺依赖时报错。由于现有技能普遍未声明 `depends_on`，建议先 `doctor` 补齐依赖声明再切 strict（`skills config set mode strict`）。

---

## 11. 范围：全局与项目

```text
Agent 实际可见技能 = 全局视图 + 项目视图（叠加，不是替换）
```

- 全局视图按该 Agent 的当前场景重建。
- 项目**未固定**场景时，项目视图只含项目追加（`.skills.toml` 里与当前场景同名的 `[scenes.<名>] project = [...]`），与以前一样。
- 项目**固定**场景后（`skills use <场景> --scope project`，写 `.skills.toml` 的 `scene = "<名>"`），项目视图 = 固定场景的技能 + 项目追加；全局视图不受影响。`--unpin` 取消固定。
- 项目内容只做追加与同名覆盖（“项目优先”），不做排除；当前 CLI 不能让 Agent 完全看不到全局视图。
- 固定过场景或有项目追加的项目记入项目登记表（`workbench.toml`），供 SDK 的 `projects` 分组列出；改名、删除场景时据此检查引用。

---

## 12. 常见问题 / 排错

**Q：升级后第一条命令输出了一段“已迁移到场景模型”？**
A：自动迁移（第 9 节）。内容如实列出；不满意可 `skills migrate --rollback --apply`。

**Q：`use` 之后技能变少了？**
A：`use` 默认收窄到新场景。要保留旧技能用 `--keep`；误收窄可 `skills restore` 取回 `use` 之前的视图备份。

**Q：`use` 报“场景 x 不存在”？**
A：`use` 不再隐式新建场景。先 `skills scene add x`。

**Q：新装的技能看不到？**
A：不再有“空订阅 = 全部技能”。`skills add <名> --scene <场景>`，或 `install` 之后按提示加入。

**Q：`add` 报“注册表中没有 X”？**
A：用 `skills import --apply` 或 `skills install <来源> --apply` 把它放进 registry。

**Q：`add` 要求写 `--scene`？**
A：各 Agent 的当前场景不同。写 `--scene <名>`，或用 `--agent` 只作用于一个 Agent。

**Q：某个 Agent 的模型没有切换？**
A：看输出里的 `tier-unmapped`：该 Agent 的档位预设没有这个档位。`skills config set tiers.<预设>.<档位> <模型名>`，或 `skills config set tier-preset <预设> --agent <名>`。

**Q：`doctor` 报“投影被外部改动”？**
A：有人直接改了目标文件里受管的 MCP 或模型。重新 `skills use <场景>` 会按定义覆盖；想保留手改的内容，就写回 MCP 定义库或场景。

**Q：`uninstall` 或 `update --apply` 报“目录被占用”？**
A：Windows 上有程序打开了该技能目录里的文件。命令已中止，注册表不变；关闭占用的程序后重试。

**Q：备份越来越多？**
A：每个目标只保留最近 20 份。`skills restore` 列出现有的全部备份。

---

## 13. 当前不支持 / 已知限制

- 场景的指令文件、知识库、环境变量配置面在模型中预留（`scene show` 标“未实现”），由后续变更实现；快捷指令、权限与安全策略暂不做；
- Codex、Gemini 的档位预设暂未填写模型名（官方名称待查证），使用前用 `config set tiers.<预设>.<档位>` 设置；Gemini、Trae 的 MCP 与模型投影位置未确证，不投影；
- 不能让 Agent 完全看不到全局视图；
- 不自动补全技能的 `depends_on`；
- 桌面端不显示指令文件、知识库、环境变量这三个尚未实现的配置面，也不提供它们的占位；它们随后续变更（`scene-facets`）一起进入界面。

---

## 14. 多 Agent

内置 `workbuddy`、`codebuddy`、`claude-code`、`codex`、`gemini`、`copilot`、`trae`，可在 `~/.config/skills/agents.toml` 自定义。

- **场景定义共享**：场景、MCP 定义库、档位预设都在 `~/.config/skills/workbench.toml`，所有 Agent 共用。
- **每个 Agent 自己的部分**：当前场景、设置（mode、link、share_registry、tier_preset）、对某个场景的差异化覆盖（技能、MCP、模型），写在该 Agent 的 `config.toml`。
- **作用对象**：不指定 Agent 时，`use`、`sync`、`add`、`remove` 作用于全部检测到的 Agent（含从未配置过的）；`--agent <名>` 或 `SKILLS_AGENT=<名>` 只作用于它。其他命令（`list` 的“当前 Agent”、`config`、`doctor` 等）按默认 Agent：显式指定 > 第一个检测到的 > `workbuddy`。
- **检测**：Agent 的视图目录的上级存在即视为检测到（例如 `~/.claude`）。

### 14.1 路径约定

| 资源 | workbuddy | 其他 Agent（以 codebuddy 为例） |
|---|---|---|
| 共享场景文件 | `~/.config/skills/workbench.toml` | 同左 |
| 注册表（默认共享） | `~/.skills-registry` | 同左（`share_registry = false` 时用 Agent 自己的） |
| 全局视图 | `~/.workbuddy/skills` | `~/.codebuddy/skills` |
| Agent 配置 | `~/.config/skills/config.toml` | `~/.config/skills-codebuddy/config.toml` |

各 Agent 的 MCP 文件、模型文件与格式用 `skills agent list` 查看；路径不对时用 `skills agent set-path <Agent> <skills|mcp|model> <路径>` 修改。

### 14.2 视图接管后的实测提醒

视图目录被接管为链接或副本后，需在对应 Agent 的界面实测确认技能能正常加载；若不可用，用 `skills restore` 回到接管前的视图备份。

---

## 15. MCP 与模型档位

### 15.1 MCP 定义库

```bash
skills mcp add search --type stdio --command npx --args -y,mcp-search --env API_KEY=xxx --env REGION=cn
skills mcp add db --type remote --url https://mcp.example.com/db
skills mcp edit search --args -y,mcp-search@2      # 只改给出的字段
skills mcp list
skills mcp remove search          # 被场景引用时拒绝并列出引用；--force 连同引用一起删除
```

- 定义库所有 Agent 共用，格式通用，`use` 时按各 Agent 的格式投影（JSON；Codex 写 `~/.codex/config.toml` 的 `[mcp_servers.<名>]`）。
- `--env` 可重复，每个一个 `K=V`。`--server-name` 指定投影到 Agent 配置里的名字（默认与定义名相同）。

### 15.2 模型档位与预设

场景只记档位（`lite`、`standard`、`pro`、`fast`、`max`），由每个 Agent 选用的预设把档位解析成模型名：

| 预设 | 内容 | 缺省用于 |
|---|---|---|
| `claude` | lite=haiku、standard=sonnet、pro=opus、fast=haiku、max=fable（别名） | claude-code |
| `openai` | 暂未填写 | codex |
| `gemini` | 暂未填写 | - |
| `custom` | 空，自己填 | 其余 Agent |

```bash
skills config set tiers.custom.pro my-model          # 改预设（写 workbench.toml 的 [tiers.presets.custom]）
skills config set tier-preset claude --agent codebuddy
skills --agent codex scene set-model work --tier pro --override   # 某 Agent 对某场景单独设
```

某档位在某 Agent 的预设里没有映射时跳过模型投影并标明，不自动取近似；只能在界面里选模型的 Agent（如 Copilot）输出提示。

### 15.3 投影目标与边界

| Agent | MCP（项目有 `.skills.toml` 时写项目级） | 模型 |
|---|---|---|
| workbuddy / codebuddy | `<proj>/.mcp.json`；`~/.<agent>/.mcp.json` | `models.json`（`availableModels` 收窄到当前模型） |
| claude-code | `<proj>/.mcp.json`；`~/.claude.json` 的 `mcpServers` | `settings.json` 的 `model` |
| codex | `~/.codex/config.toml` 的 `[mcp_servers.<名>]` | 同一文件的顶层 `model` |
| copilot | `<proj>/.mcp.json`；`~/.agents/mcp.json` | 界面提示（不写入） |
| gemini / trae | 未配置 | 未配置 |

- 同一个目标文件在一次 `use` 里只读改写一次、备份一次；投影记录（`harness.lock`，schema 2）按目标文件分条记录受管的 server、模型与备份。
- 手写的 server 与模型设置受保护；切换场景只移除上一次由本工具写入的 server。
- 恢复：`skills restore` 或 `skills harness restore <场景>`。

### 15.4 harness（已过期）

harness 已并入场景：旧的 `[harness.x]` 迁移为同名场景（内容 = 所引用场景的技能 + 该 harness 的 MCP 与模型）。`harness` 命令保留为过期别名，每次输出一行提示，行为改为对场景的操作：

| 旧命令 | 现在 | 建议改用 |
|---|---|---|
| `harness list` | 每个场景列为一个 harness | `scene list` |
| `harness use <名>` | 激活同名场景（不收窄，只在场景有 MCP 或模型时投影） | `use <场景>` |
| `harness add <名> [--scene <s>]` | 新建同名场景，`--scene` 忽略并提示 | `scene add` |
| `harness set <名> --scene <s>` | 不再支持（返回“已过期”） | - |
| `harness set-model` / `add-mcp` / `remove-mcp` | 改同名场景（模型写成当前 Agent 的覆盖） | `scene set-model` / `scene add-mcp` / `scene remove-mcp` |
| `harness restore <名>` | 恢复该场景的投影备份 | `restore` |

---

## 16. 桌面应用（GUI）

不想敲命令时，可启动一个 Electron 桌面面板，复用同一套底层逻辑（配置读写、场景解析、视图物化、harness 投影），提供可视化操作。

启动：

```bash
npm run app      # 先 tsc 编译，再启动桌面窗口（首次需先 npm install electron）
```

界面分区：左侧导航六页，顶部是范围条，主区是当前页。

| 页面 | 做什么 |
|---|---|
| 工作台 | 当前场景、每个 Agent 一行（检测状态、当前场景、技能链接统计、各配置面是否支持）；切换场景时对**所有检测到的 Agent** 先预览再确认，结果逐 Agent 显示；首次使用引导（创建配置与 `general`、可选导入已有技能）；有旧配置时的迁移提示（预览、确认、备份位置） |
| 场景 | 场景列表；四种创建方式（空场景、复制已有、抓取某个 Agent 当前状态、导入场景文件）；按面编辑技能、MCP、模型档位；改名与删除（`general` 不能删，使用中的场景拒绝）；固定到项目与取消固定；导出（遮盖疑似密钥并列出被遮盖项）与导入（先预览，缺失的技能给安装提示） |
| 技能库 | 注册表里的版本、来源、所在场景、各 Agent 视图状态；谁订阅了它；安装（仓库、ZIP、本地目录，先预览，带脚本的技能单独提醒）、检查更新与更新、卸载（点名版本，被订阅时先显示订阅它的场景）；孤立版本只读清单，没有删除入口 |
| MCP | 共享 MCP 定义库的新增、编辑、删除；环境变量与请求头逐行填写；被场景启用时拒绝删除并列出这些场景，强制删除要二次确认并同时摘掉引用 |
| Agent 与设置 | 每个 Agent 的检测状态、技能目录、MCP 文件与格式、模型、各配置面支持情况；覆盖路径（绝对路径，所在目录必须已存在）；模式、同步方式、共享注册表、档位预设 |
| 健康与备份 | 按 Agent 显示健康检查；一键修复（只重建悬空链接、刷新过期副本，先备份视图，修复后复查）；备份列表与恢复（先预览将被替换的内容） |

使用须知：

- **范围条**：默认是“全局”。下拉框里是已登记的项目（登记在共享的 `workbench.toml` 里）；“添加项目”用系统的目录选择框，由 SDK 校验后登记；“移除项目”只取消登记，不删除项目里的任何文件。选了项目后，场景页可以把某个场景固定到该项目。桌面端不会自动扫描磁盘找项目。
- **多 Agent**：切换场景作用于所有检测到的 Agent，没有“切换 Agent 并重启”。健康与备份、设置按页面上选择的 Agent 作用。
- **预览与确认**：所有会写文件的操作先显示将做的事，确认后才执行；预览与实际结果来自同一次计算，预览不会写任何文件。出错时页面顶部显示原因，不会静默失败。
- 后端是 `src/electron/api.ts`：按页面分组的 IPC 薄封装，只取 SDK 对象、调用、把业务失败转成 `{ ok: false, error }`，不含业务流程。主进程 `src/electron/main.ts`，预加载 `src/electron/preload.cts`，前端是 `public/ui.html`、`public/ui.css` 与 ES 模块 `public/core.js`、`public/ui.js`、`public/pages/*.js`（无内联脚本与内联样式）。未引入额外运行时依赖，仅开发依赖 `electron`。
- 桌面端与命令行走同一套逻辑，同样遵循合并重建、dry-run 零副作用、投影记录回滚等安全边界；旧配置在界面里确认迁移后才改写。

---

## 17. 机器可读输出（`--json`）与 SDK

### 17.1 `--json`

所有命令都接受全局选项 `--json`（与 `--agent` 一样可放在任意位置），输出一个 JSON 对象而不是文字：

```bash
skills --json list
skills --agent claude-code --json sync --dry-run
```

- 成功：`{ "ok": true, "agent": { "name", "source" }, "command", "data" }`，`data` 与 SDK 对应方法的返回值相同。
- 业务上的失败（技能不存在、重名、参数用法错误等）也在 `data` 里（例如 `"status": "usage"`），退出码为 0。
- 未处理的异常（如配置文件无法解析）：`{ "ok": false, "error": { "code", "message" } }`，退出码 1。`code` 取值：`CONFIG_PARSE`、`PROJECT_CONFIG_PARSE`、`LOCK_CORRUPT`、`REGISTRY_INDEX_CORRUPT`、`PATH_UNSAFE`、`INTERNAL`。
- 动作条目形如 `{ "code", "message" }`：`message` 是与文字模式相同的句子，程序请以 `code` 为准（如 `link.symlink`、`link.junction`、`link.copy-fallback`、`prune.removed`）。

### 17.2 SDK

包入口（`exports`）是一个进程内的 TypeScript SDK，命令行与桌面端都经它调用：

```ts
import { createClient, resolveDefaultAgent } from 'skill-registry-cli';

const agent = resolveDefaultAgent().name; // 与命令行相同的默认 Agent 规则
const client = createClient({ agent, projectRoot: '/path/to/project' });

client.sync.run({ prune: false, dryRun: true }); // { actions: [{ code, message }], summary, ... }
client.links.status(); // 每个技能：link / dangling / copy / copy-stale / foreign / missing
client.settings.get();
```

- `createClient({ agent, home?, env?, platform?, projectRoot? })` 不读取当前目录；项目根需要显式给出（可用 `findProjectRoot(cwd)`）。
- 稳定分组：`agent`、`sync`、`links`、`settings`，以及 `createClient`、`detectAgents`、`resolveDefaultAgent`。
- 实验性分组（`@experimental`，后续变更可能重写）：`scene`、`registry`、`mcp`、`doctor`、`projects`、`config`、`migrate`，以及 `createWorkbench`（多 Agent 的 `use`、`sync`、`add`、`remove`）。
- `harness` 分组已过期（`@deprecated`），改用 `scene`。
- `settings.get`、`settings.set` 读写 Agent 配置，不触发迁移；其余会改动场景的方法在需要时先自动迁移（`SKILLS_NO_MIGRATE=1` 时返回 `{ status: 'migration-required' }`）。
- 方法同步执行、返回结构化结果，不向终端输出文字。
