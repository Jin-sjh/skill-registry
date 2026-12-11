# skill-registry 使用手册（完整版）

> 一份内容真源（registry）+ 全局/项目两层视图（view）+ 一个统一场景（scene）。
> 参考 pnpm 的 store + 解析视图范式：正文只存一份，视图用 symlink 重建。

本手册覆盖全部指令与所有边界行为。若只想快速上手，可直接跳到第 8 节「一个完整场景示例」。

---

## 1. 三个概念如何分工

本工具并不把「全局、项目、场景」设计成三个并列目录，而是划分为两层视图 + 一个上下文：

- **全局 / 项目**：技能的作用域与视图范围，即视图存放在哪里、扫描范围如何界定。
- **场景（scene）**：当前工作上下文，决定两层视图分别暴露哪些技能（即订阅什么）。

```text
全局 registry（唯一真源，所有正文只存一份）
  └── 全局场景 work 订阅 ──► 全局视图 ~/.workbuddy/skills
  └── 全局场景 research 订阅 ─► 全局视图 ~/.workbuddy/skills（同一目录，按 active_scene 重建）

项目侧复用同一份正文（无独立 registry）
  └── 项目场景 work 订阅 ──► 项目视图 <project>/.workbuddy/skills
```

执行 `skills use work` 后，**两层视图同时按 `work` 场景重建**。
项目目录里的技能目录只放 symlink，真实内容统一在全局 registry。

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

~/.config/skills/config.toml         # 全局场景与 active_scene（核心配置，含 harness/MCP 定义）
~/.config/skills/.skills.lock        # 全局解析锁（记录已物化的技能+hash+场景）
~/.config/skills/harness.lock        # harness 投影锁（记录 MCP/模型投影目标与备份，供 restore）
<project>/.skills.lock               # 项目解析锁
<project>/.mcp.json                  # harness 投影的项目级 MCP 配置（按 agent 约定路径）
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

### 5.1 全局配置：`~/.config/skills/config.toml`

```toml
active_scene = "work"
mode = "lenient"
link = "symlink"

[scenes.work]
global = ["frontend-dev", "code-review"]

[scenes.research]
global = ["web-to-wiki-ingest", "learning-material-builder"]

[scenes.knowledge]
global = ["docx-to-wiki-ingest", "web-to-wiki-ingest", "llm-wiki-init", "markdown-formatter"]
```

| 字段 | 说明 |
|---|---|
| `active_scene` | 当前统一场景；全局和当前项目都读它决定暴露哪些技能 |
| `mode` | `lenient` 或 `strict` |
| `link` | `symlink`（默认，省空间）、`copy`（跨文件系统/Windows 兜底）或 `auto`（可选，见下） |
| `scenes.<name>.global` | 该全局场景的技能订阅列表（技能名，可带版本如 `foo@1.0.0`） |

`link = "auto"` 按各 Agent 描述里的顺序依次尝试：Windows 上为 symlink → junction → 复制（`codex` 不使用 junction），其他平台为 symlink → 复制。junction 不需要管理员权限。实际采用的方式会写在 `sync` 的输出里（如 `junction …`、`copy(symlink、junction 不可用，已复制) …`）。默认仍是 `symlink`：要把默认改为 `auto`，需要先在自己的机器上确认对应 Agent 能识别 junction 方式放置的技能。

整目录复制先写到点开头的临时目录，成功后再替换旧条目；中途失败时旧条目保留，其余技能照常处理。视图里有链接时，自动备份只记录“条目 → 目标”（备份目录内的 `.skills-links.json`），不复制目标内容，`sync --restore` 会重建这些链接。

**lenient 模式的关键规则**：全局场景订阅为**空**时，解析结果 = **全部技能**（安全兜底）。一旦订阅非空，则只解析这些种子及其 `depends_on` 闭包（现有技能普遍未声明 `depends_on`，即闭包通常为空）。

旧版字段 `active` 和 `scenes.<name>.enabled` 仍可读取，会自动映射为 `active_scene` 和 `global`。

### 5.2 项目配置：`<project>/.skills.toml`

```toml
name = "flowai-studio"
inherit_global = true

[scenes.work]
project = ["vue-debug-helper", "flowai-analysis"]

[scenes.test]
project = ["test-fixture-helper"]
```

- 项目**不单独维护 `active_scene`**。当全局 `active_scene = "work"` 时，项目读取自己的 `[scenes.work]`。
- `inherit_global` 只影响项目解析是否把全局技能作为项目侧输入；它**无法阻止** WorkBuddy 扫描全局视图目录。加载器的实际效果是「全局 view + 项目 view 的并集」。

---

## 6. 指令全集（核心）

带 `--apply` 的命令默认只预览，不改任何文件。

| 指令 | 作用 | 改视图？ | 改 registry？ | 备注 |
|---|---|---|---|---|
| `init` | 首次引导：创建全局配置，列出检测到的 Agent | 否 | 否 | **BREAKING**：不再吸入技能，见第 4 节 |
| `import [--project] [--apply]` | 把视图里已有的技能导入 registry | 否 | 是（apply） | 原 `init` 的行为 |
| `install <来源> [--skill <名>]... [--all] [--apply]` | 从本地目录、ZIP 或 GitHub 安装 | 否 | 是（apply） | 见 4.4 |
| `update [<名>] [--apply]` | 检查有来源记录的技能是否有更新；`--apply` 须点名 | 否 | 是（apply） | 同版本替换前先备份 |
| `uninstall <名>[@版本] [--force] [--apply]` | 从 registry 卸载一个版本 | 是（删除指向它的链接，先备份视图） | 是（apply，先备份） | 仍被订阅时需 `--force` |
| `use <scene>` | 建场景(若不存在)+切 active_scene + sync | 是（但**默认不 prune**，见第 7 节） | 否 | 切场景主入口 |
| `sync [--global\|--project] [--prune] [--dry-run] [--restore <path>]` | 按当前配置重建视图 | 是 | 否 | 收窄必须加 `--prune` |
| `add <name> [--project] [--scene <s>]` | 把技能加入某场景订阅并 sync | 是（只增，不 prune） | 否 | 可指定场景 |
| `remove <name> [--project] [--scene <s>]` | 从场景订阅移除技能并 sync | 是（只改订阅，不 prune） | 否 | 不删正文 |
| `list [--scene <名>] [--orphans] [--effective]` | registry 里的每个版本：来源、场景、在各 Agent 的状态 | 否 | 否 | **BREAKING**：旧输出改用 `--effective` |
| `why <name>` | 版本与来源、订阅它的场景、各 Agent 的状态、依赖关系 | 否 | 否 | **BREAKING**：输出重做 |
| `restore [<序号或 ID>] [--apply]` | 列出与恢复备份 | 视备份类型 | 视备份类型 | 恢复前先备份当前内容 |
| `doctor [--fix]` | 健康检查 | `--fix` 时（先备份） | 否 | 默认只报告 |
| `store orphans` | 列出不被任何场景选中的版本 | 否 | 否 | 只读；`store prune` 为旧名 |
| `harness ...` | 环境预设切换（`harness list` 查看子命令） | 是（use 重建视图） | 是（use 投影 MCP/模型） | 见第 15 节 |
| `mcp ...` | MCP 定义库管理（`mcp list` 查看子命令） | 否 | 是 | 定义库增删 |

下面逐个详细说明。

### 6.1 `skills init`、`import`、`install`

见第 4 节。

### 6.2 `skills use <scene>` —— 切换统一场景

```bash
skills use work
skills use research
skills use knowledge
```

执行顺序：

1. 若 `scenes.<scene>` 不存在，则创建一个**空订阅**的场景；
2. 写入 `active_scene = <scene>`；
3. 解析全局同名场景 + 当前项目同名场景；
4. 备份并重建两层 view（**prune=false**，见第 7 节）；
5. 写入全局 / 项目 lock。

⚠️ **重要**：`use` 重建视图时**默认不删除**未订阅技能。也就是说，单纯执行 `use` 之后，视图仍保留之前所有可见技能，只是「追加」了新场景订阅的技能。要真正收窄，必须随后执行 `skills sync --prune`（见第 7、8 节）。

### 6.3 `skills sync` —— 手动重建视图

```bash
skills sync                       # 同时同步全局 + 当前项目
skills sync --global              # 只同步全局视图
skills sync --project             # 只同步当前项目视图
skills sync --dry-run             # 只预览，不改任何文件
skills sync --global --dry-run
skills sync --prune               # 重建并【删除】未订阅技能（真正收窄）
skills sync --global --prune
skills sync --restore <path>      # 从备份恢复视图（也可以用 skills restore，见 6.10）
skills sync --project --restore <path>
```

- `--prune`：删除视图中「不在当前解析集」的受管技能 symlink（非技能文件/目录受保护）。
- `--dry-run`：打印将要执行的动作，**不写文件、不备份**。
- `--restore <path>`：用指定备份目录覆盖当前视图（全局或项目）。

### 6.4 `skills add <name>` —— 添加技能到场景订阅

```bash
skills add frontend-dev                         # 加入当前 active 场景（全局）
skills add vue-debug-helper --project           # 加入当前项目当前场景
skills add tencent-docx --scene writing         # 加入指定全局场景
skills add test-fixture-helper --project --scene test
```

行为：把技能名追加进对应场景的订阅列表 → 保存配置 → 立即 sync（**prune=false**，只增不减）。

### 6.5 `skills remove <name>` —— 从场景订阅移除

```bash
skills remove frontend-dev
skills remove vue-debug-helper --project
```

行为：只改订阅配置，**不会删除 registry 正文**，也不会自动从视图删 symlink（需 `sync --prune` 才移除；不 prune 时该技能仍留在视图）。

### 6.6 `skills list` —— 注册表里有哪些技能

```bash
skills list                       # 注册表里的每个版本
skills list --scene work          # 只列 work 场景选中的版本
skills --agent claude list        # 只看一个 Agent 的状态（别名与大小写都可以）
skills list --orphans             # 同 store orphans
skills list --effective           # 旧的输出：当前 Agent 的 global / project / effective 三组
```

每行一个版本：

```text
  demo@1.0.0  来源: GitHub owner/repo/skills/demo  场景: general, work  当前场景: 是  Agent: claude-code(link), codex(copy-stale)
```

- **来源**：本变更之前入库的版本没有记录，显示“未知”。
- **场景**：当前 Agent 的全局场景与当前项目里选中这个版本的场景。
- **Agent**：检测到、且与当前 Agent 共用注册表的 Agent 的视图状态（`link`、`copy`、`copy-stale`、`dangling` 等）；项目视图标“项目:”。

> **BREAKING**：`list` 的输出与 `--json` 数据都变了。需要旧输出的脚本改用 `list --effective`，文字与 `--json` 都与原来相同。

### 6.7 `skills why <name>` —— 一个技能从哪来、到哪去

```bash
skills why vue-debug-helper
```

输出：

- 注册表里的各版本、来源、路径与 `depends_on`；
- 依赖它的技能；
- 订阅它的场景：共用注册表的全部 Agent 的全局场景，以及当前项目，每条给出选中它的配置文件的真实路径；
- 各 Agent 视图里的状态；
- 是否在当前 Agent 生效；未生效时说明原因：注册表没有、没有任何场景订阅、订阅了但不在当前 Agent 的激活场景里、或已订阅但视图中是悬空链接等（给出实际状态）。

### 6.8 `skills doctor` —— 健康检查

```bash
skills doctor          # 只报告，不改任何文件
skills doctor --fix    # 安全修复
```

逐项输出 `✓`、`⚠️`、`❌`，末行合计。检查：

- 全局配置、项目配置、来源索引、`harness.lock` 能否解析（某一项损坏不影响其余检查）；
- Agent 目录是否存在；注册表里版本目录名与 `SKILL.md` 的版本是否一致；
- 已订阅技能的悬空链接、过期副本；视图里其他条目（链接目标不存在、指向注册表之外、含 `SKILL.md` 却不在订阅里）；
- harness 投影的 MCP 与模型是否被外部改动（旧的 `harness.lock` 没有摘要时报告“无法判断”，重新 `harness use` 一次即可）；
- 原有的依赖扫描：正文提到、却没有在 `depends_on` 声明的技能（best-effort，需人工 review）。

`--fix` 只处理订阅解析结果里、且注册表版本存在的条目：悬空链接按当前链接策略重建，过期副本用注册表内容重新复制。动手之前先备份该视图；过期副本可能是你直接改过的内容，结果里写明它在备份中的位置。`--fix` 不删除任何条目，不改配置、注册表、来源索引与两个锁文件；完成后复查并输出结果。

### 6.9 `skills store orphans` —— 不被任何场景选中的版本

```bash
skills store orphans
skills list --orphans     # 相同
skills store prune        # 旧名，输出相同，多一行改名提示
```

判断范围是共用同一注册表的全部 Agent 的全部场景，以及当前项目的 `.skills.toml`；其他项目的 `.skills.toml` 无法检查。每行给出 `名@版本`、占用空间与目录。**只列出，从不删除**；要移除某个版本，用 `skills uninstall <名>@<版本>`。

> **BREAKING**：`store prune` 已改名为 `store orphans`。旧名仍可用，带任何参数都不会删除。

### 6.10 `skills restore` —— 列出与恢复备份

```bash
skills restore                       # 列出全部备份，带序号与 ID
skills restore 3                     # 预览第 3 份（序号会随新备份变化，预览里总会显示 ID）
skills restore view:claude-code:2026-12-11T10-15-00-000Z --apply
```

能列出与恢复的备份：

| 类型 | 位置 | 恢复时 |
|---|---|---|
| `view` | 视图目录旁的 `<视图目录>.bak.<时间戳>`（含本工具早期版本留下的） | 按“备份与恢复保留链接”的规则恢复视图 |
| `mcp`、`model` | 投影文件旁的 `<文件>.bak.<时间戳>` | 把备份内容写回目标文件 |
| `uninstall` | `<registry>/.backups/uninstall/<名>@<版本>.<时间戳>/` | 版本目录移回原位置并恢复来源记录；原位置已有同一版本时拒绝 |
| `update` | `<registry>/.backups/update/<名>@<版本>.<时间戳>/` | 当前版本先移入一份新的更新备份，再换入备份的内容 |

视图、MCP、模型在恢复之前都会先给当前内容做一份备份，所以恢复本身也能撤销。`sync --restore <路径>` 与 `harness restore <名>` 继续可用。

**保留上限**：每个目标（同一视图目录、同一投影文件、同一技能名的卸载或更新备份）只保留时间戳最新的 20 份，在每个命令的全部写入完成之后清理。不会删除本次命令读取或创建的备份，也不会删除 `harness.lock` 记录的备份。清理只删完全符合上述命名、时间戳可解析的条目；视图备份里的链接与 junction 只删链接本身，不会进入注册表。

### 6.11 `skills update` 与 `skills uninstall`

```bash
skills update                     # 检查全部有来源记录的技能（只读）
skills update demo --apply        # 只更新 demo
skills uninstall demo             # 预览：版本、谁在订阅、哪些视图链接或复制了它
skills uninstall demo@1.0.0 --apply
skills uninstall demo --apply --force   # 仍被订阅时
```

- `update` 重新取来源，比较内容哈希：来源是新版本时作为新版本入库（旧版本保留）；同版本内容变了时，先把旧内容移入更新备份再换入。ZIP 来源、导入的技能与没有来源记录的技能不检查，提示重新 `install`。
- `uninstall` 检查共用注册表的全部 Agent 与当前项目的订阅；仍被订阅时需要 `--force`。注意：lenient 模式下订阅列表为空表示选中全部技能，所以默认配置下卸载总是需要 `--force`。
- 卸载把版本目录移入卸载备份（连同来源记录），再删除视图里指向它的链接（之前先备份视图）。复制到视图里的副本不删，只在预览里列出。
- 两者遇到目录被占用（Windows 上有程序打开了其中的文件）时中止，注册表不变；关闭占用的程序后重试。

---

## 7. ⚠️ 关于 prune 必须知道的事（最容易踩的坑）

这是本工具最反直觉、也最关键的一点，请务必读完。

**结论：`use` / `add` / `remove` 默认都带 `prune=false`。这意味着：**

- 切换场景（`use`）**不会**自动把视图收窄到新场景的技能；
- 添加/移除技能（`add`/`remove`）**只改订阅列表**，视图中的旧技能依然保留；
- 视图目录是「**只增不减**」的，直到你显式执行 `sync --prune`。

为什么这么设计？`--prune` 默认关闭是为了安全——避免误删仍在使用的技能。但副作用是：**场景切换在文件系统层面「看不出效果」，除非 prune**。

### 正确收窄视图的标准流程

```bash
skills use knowledge        # 1. 切到目标场景（此时视图仍未变）
skills add ... --scene knowledge   # 2. 订阅技能（可选，若场景已建好可跳过）
skills sync --prune         # 3. 关键：真正把视图收窄到场景订阅的技能
```

只要第 3 步未执行，视图就仍停留在旧状态（全量或上一场景）。

### prune 到底删什么、不删什么

- **删**：视图中属于「受管技能」（含 `SKILL.md` 的目录）但**不在当前解析集**的 symlink。
- **不删**：`.DS_Store`、JSON 元数据文件（`agent-created-skills.json`、`_bm_skillid_migration.json` 等）、`.bak` 目录——这些被 `isSkillEntry` 过滤，永远受保护。
- **不删 registry 正文**：删视图 symlink 不影响真源，随时可重建。

### 撤销 prune（回滚）

两种方式，任选其一：

```bash
# 方式一：切回全量场景并 prune（general 为 lenient 空订阅=全量）
skills use general && skills sync --prune

# 方式二：从自动备份恢复
skills sync --restore ~/.workbuddy/skills.bak.2026-08-12T03-01-33-879Z
```

---

## 8. 一个完整场景示例（knowledge）

以下是实际走过的端到端流程，可直接照抄。

目标：建一个「知识沉淀」场景，只暴露 4 个相关技能，并把全局视图收窄到它们。

```bash
# 1. 建空场景并切过去（此时 lenient 空订阅=全量，视图不变）
skills use knowledge

# 2. 逐个订阅技能（每次 add 都会 sync，但 prune=false，视图仍是全量）
skills add docx-to-wiki-ingest --scene knowledge
skills add web-to-wiki-ingest --scene knowledge
skills add llm-wiki-init     --scene knowledge
skills add markdown-formatter --scene knowledge

# 3. 验证解析结果（应显示 effective = 4）
skills list

# 4. 【关键】真正收窄视图：移除 55 个未订阅 symlink，只留 4 个
skills sync --prune

# 5. 验证视图：只剩 4 个技能 + 受保护的元数据/备份目录
ls ~/.workbuddy/skills
```

执行后 `~/.workbuddy/skills` 内容如下：

```text
docx-to-wiki-ingest/        # 场景技能 ✓
web-to-wiki-ingest/         # 场景技能 ✓
llm-wiki-init/              # 场景技能 ✓
markdown-formatter/         # 场景技能 ✓
_bm_skillid_migration.json  # 受保护元数据（不 prune）
agent-created-skills.json   # 受保护元数据（不 prune）
llm-wiki-init.bak.*         # 受保护备份目录（不 prune）
```

> 注：`knowledge-sedimentation` 不在 registry 中（从未吸入），所以本例未纳入。要加它，先 `skills import --apply`（或 `skills install <来源> --apply`）把它放进 registry，再 `add`。

如需切回全量视图：

```bash
skills use general && skills sync --prune
```

---

## 9. 安全与回滚

- 每次**非 dry-run** 的 `sync` 前，自动备份对应 view 到 `~/.workbuddy/skills.bak.<时间戳>/`（全局）或项目内备份（项目）。
- 全局和项目 view **分别备份、分别恢复**。
- `--prune` 默认关闭（见第 7 节）。
- 只有「含 `SKILL.md` 的目录」视为受管技能；非技能文件永远不会被 prune。
- 删除 view 中的 symlink **不会删除 registry 内容**。
- lock 用临时文件写入后 rename，避免半写状态。
- 真实迁移前，建议先 `skills import`（不带 `--apply` 即预览）和 `skills sync --dry-run` 预览。

恢复示例：

```bash
skills sync --restore ~/.workbuddy/skills.bak.2026-08-12T03-01-33-879Z
skills sync --project --restore /path/to/project/.workbuddy/skills.bak.2026-08-12T03-01-33-879Z
```

---

## 10. lenient 与 strict

首次接入建议保持 `mode = "lenient"`：

- 全局场景订阅为空时保持全量兼容（不会因空场景而「什么都没有」）；
- 缺少 `depends_on` 时只**警告**，不报错；
- 项目空订阅不会误展开项目全量。

依赖补齐后再改 `mode = "strict"`：strict 只物化场景订阅及其 `depends_on` 闭包。由于现有技能普遍未声明 `depends_on`，**迁移后不能立刻切 strict**，否则会因缺少依赖声明而出现技能缺失。

推荐路径：

```text
import --apply
→ lenient 运行
→ doctor 检查依赖
→ 人工补全 depends_on
→ 配置场景订阅
→ strict
```

> lenient 与 strict 对「**非空订阅**」的解析结果一致（都是种子 + 依赖闭包）；差异只在「空订阅」的兜底行为。

---

## 11. 场景切换的真实边界

项目视图是**叠加**，不是隔离替换：

```text
WorkBuddy 实际可见技能 = ~/.workbuddy/skills + <project>/.workbuddy/skills
```

因此能做到：

- 项目技能不污染全局 registry 之外的正文目录；
- 项目只在当前项目视图暴露自己的技能；
- 多个项目共享同一份 registry 内容；
- 切换场景时同时改变两层 view。

但**当前 CLI 不能做到**：进入项目后让 WorkBuddy 完全看不到全局 view。若需完全隔离，应另做 agent 启动 wrapper，不属于本工具「真源 / 视图 / 场景」管理核心。

---

## 12. 常见问题 / 排错

**Q：`use` 之后技能没变少？**
A：正常。`use` 默认不 prune，视图只增不减。要收窄，跑 `skills sync --prune`。

**Q：`list --effective` 显示 4 个，但 `~/.workbuddy/skills` 里还有 60 个？**
A：同上。`list --effective` 是「逻辑解析结果」，`sync --prune` 才会让「物理视图」与之对齐。`skills list` 的“Agent”一栏能直接看到每个版本在视图里的实际状态。

**Q：误 prune 了怎么办？**
A：① `skills use general && skills sync --prune` 恢复全量；或 ② `skills restore` 找到 prune 之前的视图备份，`skills restore <ID> --apply`。

**Q：`add` 报「跳过缺失技能 X」？**
A：X 不在 registry 里。用 `skills import --apply`（视图里已有）或 `skills install <来源> --apply`（从目录、ZIP、GitHub）把它放进 registry。

**Q：以前的 `skills init --apply` 不灵了？**
A：`init` 现在只做首次引导。导入技能改用 `skills import --apply`，项目里用 `skills import --project --apply`。

**Q：脚本里解析 `skills list` 的输出坏了？**
A：`list` 改为以注册表为主的清单。旧输出（以及旧的 `--json` 数据）用 `skills list --effective`。

**Q：`skills store prune` 不再提示“待移除”了？**
A：它已改名为 `store orphans`，只列出不被任何场景选中的版本，从不删除。要移除一个版本用 `skills uninstall <名>@<版本> --apply`，卸载会先备份，可用 `skills restore` 取回。

**Q：卸载时提示仍被订阅，但我没有订阅它？**
A：lenient 模式下订阅列表为空表示选中全部技能，它算“被订阅”。确认后加 `--force`；或者先在其他 Agent、其他场景里检查 `skills why <名>` 的“订阅它的场景”。

**Q：`uninstall` 或 `update --apply` 报“目录被占用”？**
A：Windows 上有程序打开了该技能目录里的文件（编辑器、终端的当前目录等）。命令已中止，注册表没有变化；关闭占用的程序后重试。

**Q：备份越来越多？**
A：每个目标只保留最近 20 份，多出的在下一次产生备份的命令结束后自动删除最旧的。`skills restore` 列出现有的全部备份。

**Q：`doctor` 报“投影被外部改动”？**
A：harness 投影后，有人直接改了目标文件里受管的 MCP 条目或模型。重新 `skills harness use <名>` 会按定义覆盖它；想保留手改的内容，就把它写回 `mcp` 定义库或 harness 配置。

**Q：strict 模式技能变少了？**
A：strict 只物化订阅 + 依赖闭包，而当前技能普遍无 `depends_on`。先用 `doctor` 的依赖扫描补全声明，或退回 lenient。

**Q：项目技能怎么不影响别人？**
A：项目技能正文也在全局 registry，但只在 `<project>/.workbuddy/skills` 视图暴露；其他项目不订阅就看不到。

---

## 13. 当前不支持 / 已知限制

- Claude/Codex 等其他 agent 适配器尚未实现，当前内置支持 `workbuddy` 与 `codebuddy`（见第 14 节）；
- 当前不提供项目完全隔离全局 view；
- 不维护独立的 project `active_scene`；
- 不为 global/project 创建两份正文；
- 不自动补全所有技能的 `depends_on`；
- 不自动删除用户已有的技能、元数据或手工文件；
- `use` 暂不支持 `--prune`（需单独 `sync --prune` 收窄）——这是已知 UX 缺口，后续可考虑让 `use` 默认或可选 prune。

---

## 14. 多 Agent 支持（`--agent`）

工具通过统一的全局选项 `--agent` 支持多个 agent（内置 `workbuddy`、`codebuddy`、`claude-code`、`codex`、`gemini`、`copilot`、`trae`，可在 `~/.config/skills/agents.toml` 自定义）。每个 agent 拥有**完全独立**的 registry、视图与全局配置，互不干扰，可分别纳管各自的技能集合。

### 14.1 路径约定

| 资源 | workbuddy | codebuddy |
|---|---|---|
| 真源 registry | `~/.workbuddy/skills-registry` | `~/.codebuddy/skills-registry` |
| 全局视图 | `~/.workbuddy/skills` | `~/.codebuddy/skills` |
| 全局配置 | `~/.config/skills/config.toml` | `~/.config/skills-codebuddy/config.toml` |

> workbuddy 的全局配置目录保持 `~/.config/skills` 以向后兼容；其余 agent 使用 `~/.config/skills-<agent>`。

### 14.2 用法

所有命令都可以在最前面加 `--agent <name>`：

```bash
skills --agent codebuddy list
skills --agent codebuddy import --apply
skills --agent codebuddy use general
skills --agent codebuddy sync --prune
```

等价于设置环境变量 `SKILLS_AGENT=codebuddy`（之后所有不带 `--agent` 的调用都作用于该 agent）。

**不指定时按检测选择**：既没有 `--agent` 也没有 `SKILLS_AGENT` 时，按内置顺序（workbuddy、codebuddy、claude-code、codex、gemini、copilot、trae）选第一个在本机检测到的 Agent（依据是它的技能目录是否存在），一个都没检测到时用 `workbuddy`。已经有 `~/.workbuddy` 的机器上结果仍是 workbuddy。想固定目标时，用 `--agent` 或 `SKILLS_AGENT`。`--json` 输出里的 `agent.source` 会说明这次是怎么选的（`explicit`、`detected`、`default`）。

### 14.3 CodeBuddy 接入流程（示例）

```bash
# 1. 预览：把 CodeBuddy 现有技能吸入其独立 registry
skills --agent codebuddy import

# 2. 执行迁移（建立 ~/.codebuddy/skills-registry 真源）
skills --agent codebuddy import --apply

# 3. 接管视图：先 use general，把全部技能替换为指向 registry 的 symlink
skills --agent codebuddy use general

# 4.（可选）建知识场景并订阅技能
skills --agent codebuddy use knowledge
skills --agent codebuddy add knowledge-sedimentation --scene knowledge
```

### 14.4 视图接管后的实测提醒

视图目录（如 `~/.codebuddy/skills`）被接管为 symlink 后，**需在对应 agent 的桌面 UI 实测确认**技能列表仍正常加载、可正常调用：

- 文件系统级 symlink 跟随已通过验证（标准 Node `fs` 扫描会跟随 symlink）；
- 但应用层（agent 的技能加载器）是否跟随 symlink，需实际验证确认；
- 若不可用，用 `skills --agent codebuddy sync --restore <备份路径>` 回滚到自动备份（`~/.codebuddy/skills.bak.*`）。

---

## 15. harness 快速切换（环境预设）

scene 只管理「技能订阅」。但一次进入某个工作模式，还意味着启用哪套 MCP servers、当前会话用哪个 LLM 模型。**harness 是比 scene 更高一层的完整环境预设**：引用一个 scene（复用其技能订阅）+ 一组 MCP server 启用列表 + 一个 LLM 模型。`skills harness use <name>` 一键切换整套环境。

设计要点：

- **harness 引用 scene，不内嵌技能列表**：scene 职责不变，任意组合（同一技能集配不同 MCP/模型 = 多个 harness）。
- **MCP 定义与启用分离**：`skills mcp add` 注册定义（command/args/env），harness 只持启用名单——与「registry 存正文、场景订阅名字」同构。
- **投影是合并重建而非整体覆盖**：只移除「上次由 harness 管理的 server」（记录在 harness.lock），用户手写的 server 永远保留。
- **模型按 agent 能力分档**：CodeBuddy / Claude Code 直接写入配置文件；Cursor / Copilot 等只能 UI 选择模型的工具，输出提示清单（明示降级）。
- **`--dry-run` 全程可用**，投影前自动备份（`<file>.bak.<时间戳>`），`harness restore` 按 lock 回滚。

### 15.1 配置示例（config.toml）

```toml
active_scene = "work"
active_harness = "code"

[[mcp]]
name = "search"
type = "stdio"
command = "npx"
args = ["-y", "@modelcontextprotocol/server-search"]
env = { API_KEY = "${env:API_KEY}" }

[[mcp]]
name = "db"
type = "remote"
url = "https://mcp.example.com/db"

[harness.code]
scene = "work"              # 技能订阅来源
mcp = ["search", "db"]      # 启用的 MCP server 名
model = "gpt-5"             # 期望模型

[harness.nocode]
scene = "research"
mcp = ["search"]
model = "claude-sonnet-4"
```

### 15.2 常用命令

```bash
# 注册 MCP 定义（stdio / remote）
skills mcp add search --type stdio --command npx --args "-y,@modelcontextprotocol/server-search" --env "API_KEY=${env:API_KEY}"
skills mcp add db --type remote --url https://mcp.example.com/db
skills mcp list
skills mcp remove search

# 创建并配置 harness
skills harness add code --scene work
skills harness set-model code gpt-5
skills harness add-mcp code --mcp search
skills harness remove-mcp code --mcp db
skills harness list

# 一键切换环境（先 dry-run 预览，再执行）
skills harness use code --dry-run
skills harness use code

# 回滚投影配置
skills harness restore code
```

`harness use <name>` 执行三个动作：

1. 写 `active_scene = harness.scene` 并重建技能视图（沿用 `sync`，prune=false 语义不变）；
2. **MCP 投影**：把启用的 server 合并重建到目标 `.mcp.json`（项目根存在 `.skills.toml` 时写项目级，否则写用户级 `~/.<agent>/.mcp.json`）；
3. **模型投影**：CodeBuddy 写 `models.json`（`models` 数组保证模型存在 + `availableModels` 收窄到当前模型，约 1 秒热重载）；Claude Code 写 `settings.json` 的 `model` 字段；仅 UI 选模型的 agent 输出提示。

### 15.3 投影目标（按 agent）

| agent | MCP 项目级 | MCP 用户级 | 模型投影 |
|---|---|---|---|
| workbuddy / codebuddy | `<proj>/.mcp.json` | `~/.codebuddy/.mcp.json` | 写 `models.json`（file） |
| claude-code | `<proj>/.mcp.json` | `~/.claude.json`（mcpServers 字段） | 写 `settings.json` 的 `model`（file） |
| copilot | `<proj>/.mcp.json` | `~/.agents/mcp.json` | UI 提示（ui-only） |
| codex / gemini / trae | 未配置（官方路径未确证） | - | 未配置 |

### 15.4 安全与边界

- **手工 server 受保护**：`.mcp.json` 中非 harness 管理的 server 合并保留，绝不删除；切换 harness 只移除「上一个 harness 管理过」的 server。
- **备份与回滚**：每次真实投影前备份原文件；`harness restore <name>` 按 harness.lock 的备份路径恢复。
- **dry-run 零副作用**：`--dry-run` 不写配置、不写 lock、不备份。
- **缺失定义宽容**：harness 引用了未注册的 MCP 名时警告并跳过（对齐 lenient 语义）。
- **不替代 UI**：Cursor / Copilot 等仅 UI 选模型的工具，模型投影只输出「请选择模型 X」提示。

### 15.5 快速上手 SOP（四步，可直接照抄）

目标：搭一个 `code` 环境——复用 `work` 场景的技能订阅 + 启用 `search`/`db` 两个 MCP server + 模型 `gpt-5`，然后一键切换。

```bash
# 第一步：注册 MCP 定义（只做一次，可跨 harness 复用）
skills mcp add search --type stdio --command npx --args "-y,@modelcontextprotocol/server-search" --env "API_KEY=${env:API_KEY}"
skills mcp add db --type remote --url https://mcp.example.com/db
skills mcp list                                 # 确认已登记

# 第二步：创建 harness 并绑定 scene + 配置
skills harness add code --scene work
skills harness set-model code gpt-5
skills harness add-mcp code --mcp search
skills harness add-mcp code --mcp db
skills harness list                             # 查看全部 harness 及当前激活项

# 第三步：先预览，再切换
skills harness use code --dry-run               # 预览三个动作，零副作用
skills harness use code                         # 正式切换

# 第四步：回滚（随时可用，按 harness.lock 恢复切换前的配置）
skills harness restore code
```

执行说明：

- `harness use` 的三动作顺序为：**切 scene**（写 `active_scene` 并重建技能视图，沿用 `sync`，默认不 prune，要收窄视图再跑 `skills sync --prune`）→ **投影 MCP**（合并重建到目标 `.mcp.json`，项目根有 `.skills.toml` 时写项目级，否则写用户级 `~/.codebuddy/.mcp.json`）→ **投影模型**（CodeBuddy 写 `models.json`、Claude Code 写 `settings.json` 的 `model` 字段、Cursor/Copilot 仅输出提示）。
- MCP 是**合并重建**而非整体覆盖：你手写的 server 永远保留，切换只移除「上一个 harness 管理过的」server。
- `--dry-run` 全程不写配置、不写 lock、不备份；缺失的 MCP 名会警告并跳过（lenient 语义）。
- 项目级优先于用户级（与各工具既有优先级一致），同名 MCP server 项目级覆盖。

命令完整列表与按 agent 的投影目标表见 15.2、15.3；决策与设计细节见 `docs/RFC-harness-switching.md` 第 4 节。

---

## 16. 桌面应用（GUI）

不想敲命令时，可启动一个 Electron 桌面面板，复用同一套底层逻辑（配置读写、场景解析、视图物化、harness 投影），提供可视化操作。

启动：

```bash
npm run app      # 先 tsc 编译，再启动桌面窗口（首次需先 npm install electron）
```

界面分区：左侧导航（概览 / 初始化 / 技能 / Harness / MCP / 诊断），右侧为对应操作面板，覆盖全部 CLI 能力。

使用须知：

- **项目目录**：Electron 进程的当前目录是应用本身而非你的工程，因此在左侧「项目目录」输入框填写你的项目根路径（留空则自动向上探测 `.skills.toml` / `.git`）。所有涉及项目级视图与 harness 投影的操作都以此为准。
- 后端实现在 `src/electron/api.ts`（经 SDK client 调用，JSON 接口），主进程 `src/electron/main.ts`、预加载 `src/electron/preload.ts`，前端为 `public/ui.html`、`public/ui.css`、`public/ui.js`。未引入额外运行时依赖，仅开发依赖 `electron`。
- 桌面端的「切换场景 / 同步 / harness use」等操作与 CLI 行为完全一致，同样遵循合并重建、dry-run 零副作用、harness.lock 回滚等安全边界。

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
- 实验性分组（`@experimental`，后续变更可能重写）：`scene`、`registry`、`harness`、`mcp`、`doctor`。
- 方法同步执行、返回结构化结果，不向终端输出文字。
