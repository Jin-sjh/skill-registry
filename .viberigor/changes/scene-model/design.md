# Design

v2（2026-12-13）。v1 经独立工程评审（20 条：必须解决 13、建议 6、存疑 1）后修订，处理对照见文末“Review Resolution”；用户确认的取舍见“用户确认的取舍”。依据：`proposal.md`（阶段 1 复核版）、现有代码、`agent-adapter-sdk` 的三份调研（`archive/2026-12-11-agent-adapter-sdk/source/`）与对齐草稿 `alignment-draft-v1.md`。

## Context

**现状（读代码确认）**

- 每个 Agent 有自己的 `config.toml`（workbuddy 是 `~/.config/skills/config.toml`，其余是 `~/.config/skills-<agent>/config.toml`）：`active_scene`、`mode`、`link`、`share_registry`、`[scenes.<名>] global = [...]`、`[[mcp]]` 定义库、`[harness.<名>]`（`scene`、`mcp`、`model`）与 `active_harness`。没有 `config.toml` 的 Agent 按 `defaultConfig()` 解析：宽松模式、空 `general`，即全部技能。
- 项目 `.skills.toml` 的 `[scenes.<名>] project = [...]` 以该 Agent 的 `active_scene` 为键（`context.ts` 的 `activeProjectEnabled(projectCfg, cfg.active_scene)`）；项目视图只物化项目订阅（`projectSkills`），README 第 11 节写明“项目只在当前项目视图暴露自己的技能”。
- 解析：宽松模式下全局订阅为空时选中全部技能（`emptyMeansAll`）；`active_scene` 指向不存在的场景时订阅为 `[]`，宽松模式下同样是全部技能。
- `use`、`add`、`remove`、桌面端 `setScene` 会隐式新建场景；`use` 同步时 `prune=false`。`setActiveScene` 不清 `active_harness`；`harness use` 在引用的场景不存在时只记 `active_harness`、不切场景。
- `materialize` 的 prune 删除视图里任何含标记文件的目录（不区分是不是本工具建的）。
- harness 投影：只有 `harness use` 投影，且仅当 harness 有 MCP 或模型时；MCP 只写 JSON；模型有 `codebuddy-models`、`claude-settings` 两种形状；每个 Agent 一份 `harness.lock`，MCP 一侧只记一个目标文件与受管名单；有 `.skills.toml` 时写项目级文件，否则写用户级。
- Codex：适配描述 MCP `format: 'toml'`、`writer: 'none'`，模型 `kind: 'none'`；`load.ts` 只在 `writer === 'json'` 时生成 `mcpConfigPaths`，所以备份扫描列不出 Codex 的投影备份。
- I-002（配置写入未转义）、I-009（`getSkill` 按字符串比较版本）。
- 命令行基线 `capture.sh` 固定 `SKILLS_AGENT=workbuddy`，第 01 条起依赖“空 general = 全部”，第 03 条起依赖隐式建场景，第 29 条删除被 harness 引用的 MCP。
- 桌面端特征测试 `api-characterization` 依赖 `setScene` 隐式建场景；`api-harness-characterization` 依赖 harness 绑定另一个场景、引用不存在的场景。

**相关经验**（`archive/*/knowledge.md`）

- agent-adapter-sdk：基线与特征测试先行（C0），每个检查点 `diff -r`；模拟文件系统要模拟效果；含反斜杠的内容用编辑工具写。本设计 C0 先固定旧行为，迁移夹具覆盖多 Agent、harness、空订阅、悬空引用。
- registry-foundation：预览零写入与“命令开始时做 X”要提前对照；design 的实现补充要同步回规格；Windows 占用测试用 PowerShell 持有文件。本设计把“哪些命令触发迁移、先校验后落盘”写成表（D3），迁移写入用提交点保证崩溃可恢复。

## Goals / Non-Goals

**Goals:**

- 场景定义跨 Agent 共享；harness 并入场景；场景含技能、MCP、模型档位三个面，并为指令、知识库、环境变量、快捷指令、权限预留位置。
- 一次性、可增量、崩溃可恢复、可回退的自动迁移：每个 Agent（含检测到但未配置的）迁移前后的生效技能集合、投影到目标文件的 MCP 条目与模型相同。
- `use` 作用于全部检测到的 Agent、可选范围、项目可固定场景、默认收窄（只删本工具建的条目）；`add` 校验。
- MCP 定义库共享，能投影到 JSON 与 TOML（Codex）；投影记录按目标文件分条；模型档位预设。
- 场景的复制、抓取、导入导出；`config`、`agent`、`migrate` 命令。
- 修复 I-002、I-009。

**Non-Goals:**

- 指令文件、知识库、环境变量的写入（`scene-facets`）；快捷指令、权限策略。
- 桌面端页面与 IPC 改名（`desktop-ui-v2`）。
- 动态获取可用模型；内置 OpenAI、Gemini 的具体模型名（未查证，留空，D7）。
- 新增运行时依赖（Codex 的 TOML 写入自己实现，D8）。
- 防止旧版本程序改写新结构的配置（只能在 README 写明，见 Risks）。

## Impact Analysis

- **Direct changes**:
  - 新增 `src/scenes/`：统一加载入口（`load.ts`，同时读 schema 1 与 schema 2，C1 起所有读取经它）、共享存储读写与写锁（`store.ts`）、迁移、提交点与回退（`migrate.ts`）、每个 Agent 的生效场景（`effective.ts`）、模型档位预设（`tiers.ts`）、导入导出（`portable.ts`）、抓取（`capture.ts`）、TOML 输出与转义（`toml.ts`）。
  - 新增 `src/projection/`：按目标文件的一次读改写（`target.ts`）、JSON 写入（沿用 `harness.ts` 的逻辑）、Codex 的 TOML 区段编辑器（`codex-toml.ts`）；`harness.ts` 保留为兼容入口。
  - 修改：`config.ts`（新结构读写、统一转义）、`resolver.ts`（去掉空订阅等于全部）、`registry.ts`（`getSkill` 语义版本）、`lock.ts`（`harness.lock` schema 2：按目标文件分条）、`materialize.ts`（`use` 的收窄只移除锁里记录的条目）、`service/` 中读写配置与订阅的全部模块、`backups/scan.ts` 与 `retention.ts`（按目标文件的投影记录、Codex 的投影文件）、`adapters/`（面支持、Codex 的 TOML MCP 与模型、档位预设）、`sdk/client.ts`、`cli/entry.ts` 与 `cli/render/`、`electron/api.ts`（只做适配）。
- **Upstream / downstream and interfaces**:
  - 命令行：新增 `scene`、`config`、`agent`、`migrate`；`use`、`sync`、`add`、`remove`、`mcp add`、`mcp remove`、`import` 的行为改变（见 Compatibility）；`harness` 成为过期别名。
  - SDK：实验分组 `scene` 重写、`harness` 改为封装；新增实验分组 `projects`、`config`，以及多 Agent 入口 `createWorkbench`；稳定分组 `agent`、`sync`、`links`、`settings` 的签名不变。
  - 桌面端 IPC：名称与 `{ ok, data }` 结构不变（D12）。
  - 外部文件：新增 `~/.config/skills/workbench.toml`；各 Agent `config.toml` 改为 schema 2；`harness.lock` 改为 schema 2；Codex 的 `~/.codex/config.toml`（及项目 `.codex/config.toml`）首次被写入；项目 `.skills.toml` 增加可选的 `scene`。
- **Existing data and state**: 迁移改写全部已知 Agent 的 `config.toml` 与 `harness.lock`（先备份），并为检测到但未配置的 Agent 新建 `config.toml`。

## Decisions

### D1 存储：共享的 `workbench.toml` 加每个 Agent 的 `config.toml`

- **共享文件** `~/.config/skills/workbench.toml`：

  ```toml
  schema = "1"
  migrated_from = ["workbuddy", "claude-code"]   # 已迁移的 Agent；增量迁移据此判断（D3）

  [scenes.general]
  skills = ["demo-alpha", "demo-beta@^1"]
  mcp = ["search"]
  model = { tier = "pro" }
  # 预留面：instructions、knowledge、env、commands、permissions（原样保留，见 D2）

  [[mcp]]
  name = "search"            # 定义库里的名字（唯一）
  server_name = "search"     # 投影到 Agent 文件里的键；缺省等于 name（D8）
  type = "stdio"
  command = "npx"
  args = ["-y", "mcp-search"]

  [tiers.presets.my-claude]
  lite = "haiku"

  [harness_aliases]          # 迁移时 harness 改名的记录，供 `harness` 别名查找（D3）
  dev = "dev-harness"

  [[projects]]
  path = "D:/work/app"
  ```

- **每个 Agent 的 `config.toml`**（schema 2）：`active_scene`、`mode`、`link`、`share_registry`、`tier_preset`，以及覆盖 `[overrides."<场景>"]`：

  ```toml
  schema = "2"
  active_scene = "general"
  mode = "lenient"
  link = "symlink"
  share_registry = true
  tier_preset = "claude"

  [overrides.general]
  skills = ["demo-alpha"]
  model = { name = "claude-sonnet-4-5" }
  ```

- **覆盖按面整体替换**：出现在覆盖里的面，该 Agent 用覆盖的值。迁移时直接写入该 Agent 原来的完整列表，保证生效结果不变。
- `mode`、`link`、`share_registry` 留在每个 Agent（`settings` 是稳定分组）。
- 写入：临时文件加改名；全部字符串、键名经 `toml.ts` 转义，表名中的场景名一律加引号（I-002，D11）。
- **并发**：`workbench.lock`（`O_EXCL`，规则同 ADR-0009 的写锁：10 分钟视为残留可接管，最多等 5 秒）。持锁范围：迁移的“判断触发、计算、写入”全过程（拿到锁后重新判断触发条件），以及对 `workbench.toml` 的任何读改写。每个 Agent 的 `config.toml` 读改写也在同一把锁内（避免桌面端与命令行交错覆盖）。
- 备选：一个共享文件放全部状态。否决：`settings` 按 Agent 读写，合并后并发面更大。
- 备选：用 workbuddy 的 `config.toml` 当共享文件。否决：旧版本会把共享内容当作 workbuddy 的配置。

### D2 场景模型与配置面

- 场景 = 名字 + 面。本变更实现 `skills`（`名` 或 `名@范围`）、`mcp`（定义库名字）、`model`（共享定义用 `{ tier }`，覆盖可用 `{ name }`）。
- 预留面（`instructions`、`knowledge`、`env`、`commands`、`permissions`）：解析时原样保留、写回不丢；本变更不读取、不投影，`scene show` 标为“未实现”。
- 适配描述的面支持由现有 `mcp.writer`、`model.kind` 推导，不重复声明；`agent list` 显示。
- `general`：始终存在、不可删除、不可改名；内容可编辑。
- 删除某个 Agent 的当前场景或某个项目固定的场景（已登记项目中能读到的）：拒绝并列出引用方，避免 Agent 落到不存在的场景上（阶段 3 写规格时补充）。`scene rename` 同时改写各 Agent 的覆盖键与当前场景，以及已登记项目 `.skills.toml` 的 `scene` 与 `[scenes.<名>]` 键（未登记项目无法检查，结果中提示）。
- 场景名：非空、不含控制字符与 `/`、`\`，不超过 64 个字符，允许中文。

### D3 迁移：先校验后落盘、提交点、增量、可回退（L4 的迁移方案）

**触发**：任一已知 Agent 的 `config.toml` 存在且不是 schema 2，或检测到的 Agent 没有 `config.toml` 且不在 `migrated_from` 里，或存在 `workbench.toml.pending`（崩溃恢复，见下）。已有 `workbench.toml` 时按增量迁移：新出现的 Agent 合并进现有共享定义（共享定义优先，不同则写该 Agent 的覆盖）。

**哪些命令触发迁移**

| 类别 | 命令 | 行为 |
|---|---|---|
| 读 | `list`、`why`、`scene list/show`、`store orphans`、`doctor`（不带 `--fix`）、`agent list`、`config get`、全部 `--dry-run` 与预览（不带 `--apply` 的 install/update/uninstall/import/restore/migrate/capture/import） | 在内存里计算迁移结果并使用，不写文件；“配置尚未迁移”提示写到标准错误（`--json` 时进 `warnings`），标准输出正文不变 |
| 改场景模型 | `use`、`sync`、`add`、`remove`、`scene *`（带写入）、`mcp add/edit/remove`、`config set`（共享键）、`import --apply`、`init` | 先在内存迁移结果上完成参数与存在性校验；校验失败直接报错，**不迁移、不写任何文件**；校验通过后持锁执行迁移，再执行本命令 |
| 不碰场景模型 | `doctor --fix`、`restore --apply`、`install/update/uninstall --apply`、`settings.set`（`config set mode/link/share-registry/tier-preset`）、`harness restore` | 不触发迁移；按文件现有的 schema 读写（统一加载入口两种都能读，`settings` 在 schema 1 文件里只改那几个键） |

- SDK 与桌面端：写入类方法遇到需要迁移时照上表执行，迁移报告放在返回结果的可选字段 `migration` 里（IPC 的 `data` 结构只增加可选字段）；`MIGRATION_BLOCKED` 以 `SdkError` 抛出。
- 应急开关：环境变量 `SKILLS_NO_MIGRATE=1` 时不迁移，“改场景模型”类命令返回 `migration-required`，其余照常（推断：L4 发布后若发现迁移问题，用户可先停用而不必降级）。
- 新用户（没有任何旧配置、也没有检测到 Agent）：首次写入时直接写出只有 `general` 的 `workbench.toml`。

**计算（纯函数）**：输入是全部已知 Agent（内置 + `agents.toml`）的旧配置（不存在的按 `defaultConfig()`，仅对检测到的 Agent 计入）、各自注册表的技能清单、各自的 `harness.lock`。

1. 任一个 `config.toml` 解析失败、或有不合法的场景名：**停止**（`MIGRATION_BLOCKED`，列出文件与原因），不写任何文件。可用 `migrate --skip-agent <名>` 跳过某个 Agent（它的配置保持 schema 1，不参与共享，之后的多 Agent 命令跳过它并提示），或 `migrate --rename <旧名>=<新名>` 修正不合法的场景名后再迁移。`agents.toml` 解析失败时同样停止（不再像 `loadUserAdapters` 那样静默跳过）。
2. 空订阅展开：宽松模式下 `global` 为空的场景，展开为该 Agent 当时注册表里的全部技能名（排序、去重）。`active_scene` 指向不存在的场景时，按同样规则以该名字新建场景（宽松模式展开、严格模式为空），使生效结果不变。检测到但没有 `config.toml` 的 Agent：为它新建 `config.toml`，`[overrides.general] skills` = 展开结果。
3. **`active_scene` 一律保留原值**，不按 `active_harness` 改写；`active_harness` 不再使用（迁移报告列出它的值）。
4. 场景合并：按名合并；共享定义取内置顺序中第一个拥有该场景的 Agent 的内容；其他 Agent 内容不同的写成覆盖。**已有场景从不改名**（项目 `.skills.toml` 以场景名为键，改名会让项目订阅失效）。
5. harness → 场景：`[harness.x]` 在没有同名场景时成为场景 `x`（技能 = 它引用的场景的展开列表；引用的场景不存在时，技能 = 该 Agent `active_scene` 的列表，即旧 `harness use` 实际的效果；MCP = harness 的列表；模型写成该 Agent 的覆盖 `model = { name }`）。已有同名场景时，harness 改名 `x-harness`（再冲突加序号），记入 `[harness_aliases]`，并把各 Agent `harness.lock` 里的 `harness = "x"` 改写为新名（先备份，纳入回退范围），使 `harness restore x` 与“同一场景连续投影保留最早备份”（`backup-restore`）继续成立。
6. MCP 定义库合并：同名同内容保留一份；同名不同内容时，后出现的在库里改名 `<名>@<agent>`，但 `server_name` 保留原名（投影到 Agent 文件里的键不变）；改写该 Agent 的场景与覆盖里的引用。
7. 项目 `.skills.toml` 不改写（场景名不变，见第 4 步）。
8. **核对**：对每个参与的 Agent，比较迁移前（旧解析）与迁移后（新解析）的：全局生效技能集合；当前项目的项目生效集合；按当前 `harness.lock` 与场景计算出的、写到目标文件里的 MCP 条目（`server_name` → 条目内容）与模型值。任一不同即停止并报告。其他项目无法枚举，但第 4、7 步保证它们的键不变。

**写入（提交点）**

1. 持 `workbench.lock`。
2. 写迁移日志 `workbench.migration.json`（本次将改写的文件、各自的备份路径），并把每个将被改写的文件复制为 `<文件>.pre-scene-model.<时间戳>`（`config.toml`、`harness.lock`）。这些备份不进入 20 份保留清理。
3. 写 `workbench.toml.pending`。
4. 逐个写各 Agent 的 `config.toml`（schema 2）与改写后的 `harness.lock`。
5. **提交**：把 `workbench.toml.pending` 改名为 `workbench.toml`（增量迁移时先把旧的 `workbench.toml` 备份），删除迁移日志。
6. 第 3–5 步任一步抛错：按日志用备份复原已改写的文件，删除 `.pending`，报 `MIGRATION_FAILED`；文件逐字节回到迁移前。
7. 进程在第 3–5 步之间被杀：下次任何命令启动时发现 `.pending` 或迁移日志，先按日志复原，再按正常流程重新判断是否迁移。

**回退**：`skills migrate --rollback [--apply]`：按最近一次迁移的备份复原各文件，`workbench.toml` 改名为 `workbench.toml.rolled-back.<时间戳>`（不删除），删除迁移时新建的 `config.toml`。迁移之后在新模型下的修改不会带回，预览里写明。视图与投影文件不受影响，需要时用 `restore`。

- 备选：在 `loadConfig` 里自动迁移并写回。否决：读命令和 `--dry-run` 会写文件。
- 备选：新旧结构并存（保留旧键作镜像）。否决：两份数据会漂移。

### D4 解析：每个 Agent 的生效场景

- `effectiveScene(agent, 名)` = 共享定义逐面套用该 Agent 的覆盖。
- 技能：取消空订阅等于全部，`general` 与其他场景一样按列表解析；依赖仍递归解析。
- 全局视图：Agent 的 `active_scene`。
- 项目（用户确认）：
  - **未固定**：与现状相同。项目视图只放 `.skills.toml` 里 `[scenes.<该 Agent 的 active_scene>] project` 的追加。
  - **固定**（`.skills.toml` 有 `scene = "<名>"`）：项目视图 = 固定场景的技能 + `[scenes.<固定场景>] project` 的追加，同名项目优先。全局切换场景不改变项目视图。Agent 在项目里实际可见的是“全局视图 ∪ 项目视图”，本工具不能减去全局视图里的技能（提案已写“不做排除”）。
  - 未固定的已登记项目：全局 `use` 之后不自动重新同步它们（项目视图内容本来就随场景名的追加变化，现状也是进入项目后 `sync`）；`use` 的结果里提示“已登记的 N 个项目跟随全局，进入项目后运行 skills sync”。
- `getSkill` 与 `pickBest` 统一按语义版本取最高（I-009）。

### D5 `use`、`sync`、`add`、`remove`

- **作用对象**：显式指定 Agent（`--agent` 或 `SKILLS_AGENT`，由 `agents/resolve.ts` 的 `explicitAgent` 判断）时只作用于它；否则作用于全部检测到的 Agent（判据沿用 `desktop-agent-selection`：视图目录的上级存在），包括未配置过的（迁移时已为它建配置）。逐 Agent 执行，一个失败不影响其余。
  - 结果按 Agent 分组；文字输出逐 Agent 一段。任一 Agent 失败时：业务失败退出码仍为 0（README 17.1 的约定），`--json` 的 `ok` 为 `true`、每个 Agent 带自己的 `status`；只有异常才退出码 1。
  - 基线固定 `SKILLS_AGENT`，因此仍是单 Agent 行为。
- **`use <场景> [--scope global|project] [--keep] [--unpin] [--dry-run]`**：
  1. 场景不存在：报错 `scene-missing`，提示 `skills scene add`，不迁移、不写任何文件。
  2. 对每个目标 Agent：写 `active_scene`（`--scope project` 时改写项目固定，D6）→ 同步视图 → 投影 MCP 与模型（D8）。
  3. **默认收窄**：只移除该视图 `.skills.lock` 里记录过、且不在新解析结果里的条目（`readLockedNames`）；用户手放、从没被本工具物化过的技能目录不删（用户确认）。收窄前照旧备份视图。`--keep` 不收窄。
  4. 投影目标：`--scope global`（缺省）写用户级文件，`--scope project` 写项目级文件。
  5. 空的面（用户确认）：场景的 MCP 为空时，移除该目标文件上本工具受管的 server（MCP 跟随场景收窄）；场景没有模型时，不改模型字段，锁里该目标的模型记录保持不变。
- **`sync`**：作用对象同 `use`；默认 `prune=false`，`--prune` 的语义不变（删除任何不在解析结果里的受管技能目录，与现状相同）；`sync` 不投影 MCP 与模型（与现状相同）。
- **`add <技能> [--scene <名>] [--project] [--override]`**：校验：技能在注册表存在；`名@范围` 的范围能解析且有版本满足；场景存在。任一不满足报错，不迁移、配置逐字节不变。`--scene` 缺省：显式 Agent 时为它的当前场景；多 Agent 时若各自当前场景相同则用它，否则报错要求指定。改共享定义；`--override` 才改（显式 Agent 的）覆盖。结果按 Agent 列出：有 `skills` 覆盖的 Agent 标“该 Agent 有覆盖，此次修改对它不生效”。
- **`remove`**：未订阅时提示“<技能> 不在场景 <名> 的订阅里”，不写配置；其余同 `add`。

### D6 范围与项目固定

- `use <场景> --scope project`：在当前项目的 `.skills.toml` 写 `scene = "<名>"`（没有 `.skills.toml` 时创建，`inherit_global = true`），把项目登记到 `[[projects]]`；同步项目视图，并投影到项目级 MCP、模型文件。
- `use --scope project --unpin`：删除 `scene`，项目跟随全局；同步项目视图（回到只有追加）。
- 项目登记表：SDK 实验分组 `projects`：`list()`、`add(path)`、`remove(path)`；路径不存在的条目标出，不自动删除。

### D7 模型档位与预设

- 档位：`lite`、`standard`、`pro`、`fast`、`max`。
- 内置预设：`claude`（lite `haiku`、standard `sonnet`、pro `opus`、fast `haiku`、max `fable`；Claude Code 官方别名）；`openai`、`gemini`、`custom` 全部留空（调研只有搜索摘要，模型名变化快）。
- 默认预设：`claude-code` → `claude`；`codex` → `openai`；`codebuddy`、`workbuddy` → `custom`（CodeBuddy 的 models.json 是否接受别名未确认）。用户可改。
- 投影：覆盖里的 `model.name` 优先；否则按预设取档位对应的名字；没有映射时跳过并标 `tier-unmapped`，不取近似。
- 写入字段：Claude Code `settings.json` 的 `model`（documented）；CodeBuddy `models.json` 的 `models[]` 与 `availableModels`（现有行为）；Codex `config.toml` 顶层 `model`（source 级）。检测到 Codex 配置里有顶层 `profile` 时告警：所选 profile 的 `model` 可能覆盖顶层值（推断，未验证优先级）。

### D8 投影：按目标文件、MCP 定义库、Codex 的 TOML

**投影记录：`harness.lock` schema 2，按目标文件分条**

```toml
schema = "2"
scene = "work"                 # 最近一次投影的场景（字段名沿用 harness，见下）
harness = "work"
[[targets]]
file = "C:/Users/u/.claude.json"
kind = "mcp"                   # mcp | model | mcp+model（Codex 同一文件）
managed = ["search"]           # 受管的 server_name
backup = "C:/Users/u/.claude.json.bak.2026-..."
digest = "sha256:..."
scene = "work"                 # 该目标最近一次投影的场景（I-003 的“同一场景”判断按目标）
model = "opus"
```

- 读 schema 1 时转为一到两条 `targets`。`harness` 字段保留并与 `scene` 同值，旧读取方不受影响。
- 每个目标文件独立：删除受管条目只按**该文件**的 `managed`；备份链（I-003 方案 A）按目标：同一场景、同一文件连续投影保留最早的备份。`backup-restore` 的“锁引用的备份不清理”与 `health-check` 的摘要都按条处理（这两份规格列为修改）。
- **同一文件一次读改写**：同一 Agent、同一范围下 MCP 与模型落在同一个文件时（Codex），合并为一次读、改、写，只做一次备份，一条 `targets`（`kind = "mcp+model"`）。`restore` 因此回到投影前；保留清理只多一份。
- 备份扫描：投影文件取自适配描述（含 TOML 写入的 Codex）与锁里全部 `targets`；同一路径只列一次（`kind` 记为该文件承载的面）。`health-check` 的模型摘要增加 `codex-toml` 形状。

**MCP 定义库**

- 移到 `workbench.toml`。`server_name` 是投影键（缺省等于 `name`）。
- `mcp add` 的 `--env` 可重复，`K=V` 按第一个 `=` 切分，值可含逗号。兼容旧写法：只有一个 `--env` 时**不切分**，按单个 `K=V` 保存；若值里出现 `,<标识符>=` 的模式，提示“如要多个变量，请重复 --env”（不再猜测，避免把 `URL=http://x?a=1,b=2` 切坏）。
- 新增 `mcp edit <名> [...]`。
- `mcp remove`：被任何场景（含覆盖）引用时拒绝并列出场景，`--force` 才删并从引用里移除。

**不接管手写条目**

- 投影时，目标文件里已有、且不在该文件 `managed` 里的同名 server：**跳过并告警**，不覆盖、不记为受管；`use --adopt` 才接管（接管前该条目已在备份里）。
- `scene capture` 收进定义库的 server 来自 Agent 文件，回到同一 Agent 投影时按上一条跳过（仍是手写条目，不会在切换场景时被删除）；投影到其他 Agent 时才成为受管条目。

**Codex 的 TOML 区段编辑器（不新增依赖）**

- 只操作受管内容：表 `[mcp_servers.<server_name>]` 及其子表 `[mcp_servers.<server_name>.*]`（受管名单来自该文件的 `targets.managed`），以及顶层 `model = ...` 一行。
- 词法：逐字符扫描，跟踪基本字符串、字面字符串、多行字符串（`"""`、`'''`）、数组与内联表的嵌套、行尾注释；只在“不在字符串与数组内”的行首识别表头。识别 `[...]` 与 `[[...]]` 表头，表头里的键按 TOML 规则解析（空格、带引号的键、点号）。
- 区段：受管表从表头行开始，到下一个表头之前为止；**区段末尾紧贴下一个表头的注释与空行不属于该区段**。
- 写入：删除受管区段，在文件末尾追加新生成的表（本工具输出的内容不带注释）；顶层 `model` 在第一个表头之前替换或插入。沿用原文件的换行符（CRLF 或 LF）与 BOM。
- 校验（两层，任一失败就不写入，报 `projection-unsafe`）：
  1. 文本级：新文本去掉本次追加的块与 `model` 行后，必须**逐字节等于**旧文本去掉受管区段与旧 `model` 行的结果。
  2. 语义级：新文本用 `smol-toml` 解析成功，非受管键值与旧文本解析结果相同。
- 拒绝处理的写法：`[mcp_servers]` 表下用 `x = { ... }` 或 `x.command = ...` 定义了受管名，或顶层用点号键 `mcp_servers.x...`；`[[mcp_servers...]]` 数组表。报 `projection-unsafe` 并提示改成标准表写法。
- Codex 字段映射：stdio → `command`、`args`、`env`；remote → `url`、`http_headers`；`description` 不写。含 `@` 等字符的 `server_name` 一律加引号写表名。
- 夹具（C4）覆盖：多行字符串内以 `[` 开头的行、跨行数组、数组表、带引号与空格的表头、行尾注释、受管表前后的用户注释、CRLF、BOM、内联表与点号键定义的同名条目、顶层 `profile`。

**适配描述**：`codex.mcp.writer` 改为 `'toml'`，`codex.model` 改为 `{ kind: 'file', shape: 'codex-toml', user: '~/.codex/config.toml', project: '.codex/config.toml', field: 'model' }`。项目级 `.codex/config.toml` 只在受信任项目生效，投影照写并在结果里提示。

### D9 创建方式：复制、抓取、导入导出

- `scene add <名> [--from <场景>]`：空白或复制共享定义（不复制覆盖）。
- `scene capture <名> --from-agent <agent> [--model-tier <档位> | --keep-model] [--apply]`：读该 Agent 全局视图里 `.skills.lock` 记录的技能（`名@版本`；不在注册表里的列为“未入库”，提示 `import`）、MCP 文件里的全部 server（不在库里的加入定义库，同名不同内容按 D3 第 6 步改库名、保留 `server_name`）、当前模型。模型按预设反推档位；反推不出时返回 `needs-model-choice`，要求 `--model-tier` 或 `--keep-model`（写成该 Agent 的覆盖 `model.name`）。默认预览。
- `scene export <名> [--out <文件>]`（TOML，`format = "skills-scene/1"`）：技能写 `名@版本` 加来源记录（没有记录的标 `source = "unknown"`）；MCP 定义写出，但 `env`、`headers` 的值一律清空只留键名；`args` 中形如 `--*key*=`、`--*token*=`、`--*secret*=`、`--*password*=` 的参数与 `url` 的查询串检测到疑似密钥时，导出前告警并要求 `--allow-secrets` 或手工去除（默认不导出这些值，替换为 `<redacted>`）；模型只写档位；不导出覆盖与项目信息。
- `scene import <文件> [--as <名>] [--apply]`：校验格式；同名场景要求 `--as`；缺失技能列出并提示 `skills install <来源> --skill <名>`（不自动安装）；MCP 同名同内容复用，不同则库名改为 `<名>@import`、保留 `server_name`；被清空或 `<redacted>` 的值提示补填。默认预览。

### D10 `config`、`agent`、`migrate` 命令

- `config get [<键>]`、`config set <键> <值>`：`mode`、`link`、`share-registry`、`tier-preset`（按目标 Agent，不触发迁移）；`tiers.<预设>.<档位>`（共享，触发迁移）。
- `agent list`：每个 Agent 一行：是否检测到、是否已配置、视图目录、MCP 文件与格式、模型写入方式、面支持、档位预设、是否被 `--skip-agent` 排除。
- `agent set-path <agent> <面> <路径>`：写 `agents.toml` 中该 Agent 的覆盖；证据等级记为 `unverified`，`note` 写“用户声明”（不改变证据规则：未验证的取值不驱动默认行为，但用户显式写入的路径本来就作为用户描述生效，与现有 `agents.toml` 机制一致）。只支持 `skills`、`mcp`、`model` 的路径。
- `migrate [--apply] [--rollback] [--skip-agent <名>]... [--rename <旧>=<新>]...`：见 D3。

### D11 I-002：统一转义

- 全部 TOML 输出经 `toml.ts`：字符串值、数组、内联表与表名中的键都转义或加引号；`.skills.toml` 的 `name` 与项目订阅同样处理。复现用例：场景名、技能名、harness 名、项目名含 `\` 与 `"`。

### D12 SDK 与桌面端 IPC

- SDK 实验分组 `scene`：`list`、`show`、`add`、`remove`、`rename`、`setModel`、`addMcp`、`removeMcp`、`capture`、`export`、`import`，原有的订阅 `add`/`remove`、`effective`、`why` 保留方法名；`use` 为单 Agent（client 的 Agent）。多 Agent 入口 `createWorkbench({ home, env, platform, projectRoot })`（实验）：`use`（含 `scope: 'project'` 与取消固定）、`sync`、`agents()`。项目固定与取消固定经多 Agent 入口，单 Agent 的 `scene.pin/unpin` 暂未提供（阶段 5 规格一致性 W2，已知偏离）。
- `harness` 分组（实验，过期）保留方法名，改为封装：`list` 把每个场景列为 harness（`scene` 字段为场景自身）；`use(name)` 先经 `harness_aliases` 查找，再执行单 Agent 的场景激活：`prune=false`，投影目标沿用旧规则（有 `.skills.toml` 写项目级，否则用户级），只在场景有 MCP 或模型时投影（旧行为）；`restore(name)` 同样经别名查找；`setScene` 返回 `deprecated`；`add(name)` 新建场景（`scene` 参数忽略并告警）。
- 桌面端 IPC（用户确认）：名称与结构不变；`setScene`、`addSkill` 等在 `desktop-ui-v2` 之前**保留隐式建场景**（仅 IPC 路径，命令行不再隐式建）。`api-harness-characterization` 中依赖“harness 绑定另一个场景”与“引用不存在的场景”的断言按新模型修改，逐条写明原因（验收 11 同步修改）；`api-characterization` 不改即通过。
- `client.settings` 不变（不触发迁移）。`stateOverview` 的 `harnesses` 由场景生成，`activeHarness` 为当前场景（该场景有 MCP 或模型时），否则 `null`。

### D13 已有命令改读新模型

- `sceneSubscriptions(home)`：对每个参与共享且共用同一注册表的 Agent，给出全部场景（共享定义套覆盖）的技能列表。`uninstall` 的订阅检查、`why`、`list`、`store orphans` 改用它；宽松模式空订阅的特例删除（`skill-lifecycle` 修改）。
- `import --apply` 把导入的技能名加入 `general`；`init` 写出新结构；`install --apply` 不自动订阅，结果提示 `skills add <名>`。
- `doctor`：检查 `workbench.toml`、迁移日志或 `.pending` 残留、未迁移的旧配置、被 `--skip-agent` 排除的 Agent；投影摘要按 `targets` 逐条检查。
- `restore`：投影备份按 D8 列出；迁移备份 `*.pre-scene-model.*` 不列出（由 `migrate --rollback` 处理）。

## Compatibility

- **BREAKING（命令行）**：
  - `use` 不再隐式新建场景；默认收窄（只删本工具物化过的条目）；投影 MCP 与模型，场景没有 MCP 时移除受管 server；未显式指定 Agent 时作用于全部检测到的 Agent。
  - `sync` 未显式指定 Agent 时作用于全部检测到的 Agent（`--prune` 不变）。
  - `add` 不再隐式新建场景，并校验技能与版本。
  - 宽松模式下空订阅不再表示全部技能（迁移时展开）。
  - `mcp remove` 对被引用的定义默认拒绝；`mcp add` 单个 `--env` 不再按逗号切分。
  - `import --apply` 会把导入的技能加入 `general`。
  - `harness` 命令输出多一行过期提示。
- **配置与记录文件**：`config.toml`、`harness.lock` 改为 schema 2；新增 `workbench.toml`。旧版本读到 schema 2 的 `config.toml` 会当作没有场景（宽松模式显示全部技能），读到 schema 2 的 `harness.lock` 只能看到 `harness` 字段；所以降级前要先 `migrate --rollback --apply`（README 写明）。
- **不变**：`.skills.toml` 现有字段、`.skills.lock`、`.skills-sources.toml`；`settings` 等稳定 SDK 分组；桌面端 IPC 名称与结构（只增加可选字段）；`install`、`update`、`uninstall`、`restore`、`doctor`、`store orphans` 的参数与输出格式；`sync --prune` 的删除范围。
- **兼容窗口**：`harness` 命令与 SDK `harness` 分组、IPC 的隐式建场景至少保留到 `desktop-ui-v2` 完成；`mcp add` 单个 `--env` 的提示保留一个版本。

## Regression Scope

- **基线**：
  - C0 把现有 30 条与 21 个三 Agent 基线保留为“旧行为”；`legacy-output` 特征测试按条目固定将要改变的输出。变化从第 01 条就开始（`list` 与 `store prune` 依赖空 `general` 等于全部），第 03 条起依赖隐式建场景，第 29 条会被引用保护拒绝。
  - 新增 `capture-v2.sh`：在旧命令序列中加入 `scene add work`，`mcp remove` 前先移除引用；**在 C6 之后冻结**（C4 的投影、C6 的别名与输出完成之后）。与旧基线逐条对照，差异只能来自 BREAKING 清单。
- **中间检查点保持全绿**：C1 起所有配置读取经统一加载入口（同时读 schema 1 与 2），因此 C2 之后磁盘上是 schema 2 时，`shared-agents`、`backups/retention.ts`、`health.ts` 等仍能工作。
- **自动迁移在 C6 打开**（2026-12-13 用户确认，C3 开始时发现）：旧路径的 `harness`、`mcp add`、桌面端建场景要到 C4、C6 才能写 schema 2，若 C3 起写入命令就自动迁移，迁移后这些命令会失败。因此 C3–C5 只在共享场景文件已存在（运行过 `migrate --apply`）时走新模型，此时新检测到的 Agent 仍增量自动纳入；没有共享文件时旧命令照旧，新命令的写入返回 `migration-required`。C6 与 harness 别名、桌面端适配一起去掉这个分支（任务 7.8）。
- 多 Agent：`real-links.windows`、`real-rename.windows` 照跑；新增三 Agent 同时检测到的沙箱测试（视图、JSON 与 TOML 的 MCP、三种模型形状）。
- 正式规格涉及的已有行为：`backup-restore`（按目标的备份链与保留）、`health-check`（按目标的摘要、`codex-toml`）、`skill-inventory`、`skill-lifecycle`、`view-linking`（备份与链接；`sync --prune` 不变）、`desktop-agent-selection`（检测判据）。
- 桌面端：`api-characterization` 不改即通过；`api-harness-characterization` 的改动逐条写明原因。

## Rollback

- 运行期：`skills migrate --rollback --apply` 复原迁移前的 `config.toml` 与 `harness.lock`，删除迁移时新建的 `config.toml`，`workbench.toml` 改名保留。崩溃时按迁移日志自动复原（D3）。
- 代码回退：回退合并提交前，先用新版本执行 `migrate --rollback --apply`；已经回退了代码的，手工把 `*.pre-scene-model.<时间戳>` 改回原名。README 与变更说明写明。
- 投影文件：投影前的备份照旧，`restore` 可恢复；Codex 的 `config.toml` 第一次被写入前同样备份。
- 验证（C2）：“迁移 → 在新模型下改动 → 回退”“迁移中途抛错”“迁移进程在提交前被杀（用测试钩子在第 4 步后中止，再启动）”三条路径，断言文件逐字节回到迁移前。

## Checkpoints

| 检查点 | 内容 | 停下核对 |
|---|---|---|
| C0 | 特征测试与夹具：多 Agent 旧配置（harness、空订阅、同名不同内容场景、MCP 冲突、严格模式、`share_registry=false`、`active_harness` 悬空、harness 引用不存在的场景、`active_scene` 指向已删场景、检测到但未配置的 Agent、基线沙箱的最终状态）、旧解析与投影结果快照；`legacy-output` 固定将改变的输出 | 旧代码上全部通过 |
| C1 | `toml.ts` 与转义（I-002）、统一加载入口（schema 1 与 2）、`workbench.toml` 读写与写锁、新 `config.toml` 读写、`harness.lock` schema 2 的读写、`getSkill` 语义版本（I-009）、去掉空订阅等于全部（只在 schema 2 路径） | 现有基线与测试不变 |
| C2 | 迁移：计算、核对、提交点、崩溃恢复、增量、`migrate`/`--rollback`/`--skip-agent`/`--rename`、触发表、先校验后落盘、`SKILLS_NO_MIGRATE` | 全部 C0 夹具迁移前后核对一致；三条回退路径逐字节复原 |
| C3 | 场景命令与激活：`scene` 命令族、`use`/`sync` 多 Agent、按锁收窄与 `--keep`、`add` 校验与覆盖提示、范围与固定、项目登记表 | 多 Agent 沙箱测试 |
| C4 | 投影：按目标文件的锁与一次读改写、MCP 定义库与 `server_name`、`mcp edit`、引用保护、`--env`、不接管手写条目、Codex TOML 编辑器与夹具、模型档位与三种写入形状、备份扫描与摘要 | Codex 夹具上非受管内容逐字节保留 |
| C5 | 抓取、导出、导入 | 往返测试；导出不含 env、headers 值与疑似密钥 |
| C6 | 已有命令改读新模型、`config`/`agent` 命令、SDK 与 IPC、`harness` 别名、README；冻结 `capture-v2.sh` | `api-characterization` 不改即通过；`capture-v2` 冻结 |
| 集成 | 沙箱走查（Windows、四个用户目录变量、清空三个 Agent 配置变量）：迁移、切换、项目固定、抓取、导入导出、回退、崩溃恢复 | 真实目录监视未变 |

**实施期的停止条件**：

- 任何 C0 夹具在核对中证明迁移前后不等价，而又不能在不改变规格的前提下修正：停下，回到用户确认（可能要改迁移规则或提案）。
- Codex 夹具中出现编辑器无法安全处理、又不能拒绝的常见写法：停下，评估是否改为“只新建、不编辑已有 Codex 配置”。
- 任一检查点的回归测试无法保持全绿而需要放宽已有规格：停下确认。

## Risks / Trade-offs

- [迁移改写全部 Agent 的配置，旧版本不兼容] → 先校验后落盘、运行时核对、提交点与崩溃恢复、`migrate --rollback`、`SKILLS_NO_MIGRATE`；README 写明降级步骤。
- [新旧版本混用（例如旧版桌面端与新版命令行）：旧版 `saveConfig` 会丢掉 schema 2 的键] → 无法在旧代码里防住；README 与变更说明写明“桌面端与命令行需同时升级”；`doctor` 检出 schema 2 文件缺少 `schema` 键时报告。
- [不显式指定 Agent 时作用于全部检测到的 Agent] → 输出逐 Agent 列出；`--dry-run`；显式 `--agent` 仍是单 Agent；收窄只删本工具物化过的条目。
- [自写 TOML 编辑器误改 Codex 配置] → 只动受管内容；文本级逐字节校验加语义校验；先备份；不支持的写法拒绝；停止条件兜底。
- [`use` 默认收窄让用户一时看不到技能] → 收窄前备份视图，`restore` 可恢复；输出列出被移除的条目；`--keep`。
- [MCP 跟随场景收窄：切到没有 MCP 的场景会移除受管 server] → 只动受管条目，手写条目不动；投影前备份。
- [取消空订阅等于全部后，新装技能默认不可见] → `install` 结果提示 `skills add`；`import` 自动加入 `general`。
- [JSONC 的 MCP 文件（CodeBuddy）含注释时现有投影按空对象重建] → 现状问题，阶段 4 复现后记为范围外问题。
- [OpenAI、Gemini 预设为空] → `tier-unmapped` 加 `config set` 提示；`--keep-model`。

## Open Questions

- Codex 项目级 `.codex/config.toml` 只在受信任项目生效：是否在 `agent list` 中显示信任状态。不影响规格。

## Review Resolution

| # | 级别 | 意见 | 处理 |
|---|---|---|---|
| 1 | 必须 | 按 `active_harness` 改写 `active_scene` 会改变生效集合；悬空引用会让迁移永久停住 | 核实属实（`setActiveScene` 不清 `active_harness`；harness 引用不存在的场景时不切场景）。D3 第 3 步改为一律保留 `active_scene`；第 2、5 步给出悬空场景与悬空 harness 的规则；C0 夹具覆盖 |
| 2 | 必须 | 项目 `.skills.toml` 以场景名为键，改名会让项目订阅失效 | D3 第 4 步：已有场景从不改名，只给 harness 改名 |
| 3 | 必须 | MCP 改名改变投影键 | 新增 `server_name`，库名可改、投影键不变；第 8 步按目标文件条目核对 |
| 4 | 必须 | 崩溃会留下半迁移状态 | D3 写入改为迁移日志 + `.pending` + 提交点，启动时自动复原；触发条件改为按文件判断，支持增量 |
| 5 | 必须 | 未配置的已检测 Agent 未纳入核对，`use` 收窄会删用户手放的技能 | 用户确认：纳入（迁移时建配置，生效结果不变）；收窄只删 `.skills.lock` 记录过的条目（D5） |
| 6 | 必须 | 写命令先迁移再报错，与验收 2、4 冲突 | D3：先在内存迁移结果上校验，失败不迁移不写 |
| 7 | 必须 | 未定义哪些命令触发迁移；SDK、`--json`、桌面端的报告去向；读命令提示改变输出 | D3 增加触发表；`doctor --fix`、`restore`、生命周期 `--apply`、`settings.set` 不触发；报告进可选字段 `migration`；提示写标准错误 |
| 8 | 必须 | 并发锁范围不够 | D1：锁覆盖迁移全过程与 `workbench.toml`、`config.toml` 的读改写；旧版本混用写入 Risks |
| 9 | 必须 | `harness.lock` 一份记录配合 `--scope` 会误删、遗留 | D8：`harness.lock` schema 2 按目标文件分条；`backup-restore`、`health-check` 按条处理 |
| 10 | 必须 | Codex 同一文件两次备份、恢复不到投影前、备份扫描列不出 | D8：同一文件一次读改写、一次备份；扫描与摘要覆盖 Codex |
| 11 | 必须 | 空面语义未定义；投影目标规则改变与 harness 别名矛盾 | 用户确认：MCP 跟随场景收窄、模型不动（D5）；`harness` 别名保留旧目标规则与“有 MCP 或模型才投影”（D12） |
| 12 | 必须 | 抓取与投影会接管手写 server | D8：同名非受管条目跳过并告警，`--adopt` 才接管；抓取回到同一 Agent 不接管 |
| 13 | 必须 | TOML 编辑器校验不足 | D8：词法扫描、区段不吞注释、文本级逐字节校验 + 语义校验、换行符与 BOM、拒绝的写法、`profile` 告警、夹具清单 |
| 14 | 必须 | 项目视图内容改变未经确认 | 用户确认：未固定照旧，固定才含场景技能（D4） |
| 15 | 必须 | 桌面端特征测试做不到不改 | 用户确认：IPC 保留隐式建场景，`api-harness-characterization` 按新模型改并写明原因，验收 11 同步修改 |
| 16 | 必须 | 改名后 `harness restore` 与锁对不上 | D3 第 5 步改写各 Agent `harness.lock` 的名字并记 `harness_aliases`；别名层查找 |
| 17 | 建议 | `add` 对有覆盖的 Agent 静默不生效；部分失败的退出码 | D5：结果标出有覆盖的 Agent；退出码与 `--json` 结构写明 |
| 18 | 建议 | 基线影响从第 01 条开始；冻结过早；中间检查点不全绿 | Regression Scope 改正；`capture-v2` 在 C6 后冻结；C1 起统一加载入口 |
| 19 | 建议 | 缺实施期停止条件、坏文件锁死、应急开关 | Checkpoints 增加停止条件；`--skip-agent`、`--rename`、`SKILLS_NO_MIGRATE` |
| 20 | 存疑 | 导出密钥、`--env` 兼容歧义、`set-path` 证据等级 | D9 检测 `args`、`url` 中的疑似密钥；D8 单个 `--env` 不再切分；D10 记 `unverified` 加“用户声明” |

## 用户确认的取舍（2026-12-13）

1. 项目视图：未固定照旧（只有项目追加），固定了场景才包含场景技能。
2. `use` 切到没有 MCP 或模型的场景：MCP 跟随场景收窄（移除受管 server），模型不动。
3. 检测到但未配置的 Agent：纳入多 Agent 的 `use`，迁移时为它建配置；默认收窄只删 `.skills.lock` 记录过的条目。
4. 桌面端：IPC 在 `desktop-ui-v2` 之前保留隐式建场景；`api-harness-characterization` 按新模型修改并写明原因，验收 11 同步修改。

## 提案修订（随设计确认一并生效）

- 验收 5：“固定后在该项目内切换全局场景不改变**项目视图**的内容；未固定的项目视图与现在一样只含项目追加；取消固定后跟随全局。”
- 验收 2：补充“默认收窄只移除本工具物化过的条目（`.skills.lock` 记录）”。
- 验收 11：“`api-characterization` 不修改即通过；`api-harness-characterization` 中与 harness 绑定场景相关的断言按新模型修改并逐条写明原因。”
- What Changes：未显式指定 Agent 时 `sync` 同样作用于全部检测到的 Agent；`use` 投影 MCP 与模型，场景没有 MCP 时移除受管 server；新增 `skills migrate [--apply] [--rollback] [--skip-agent] [--rename]`；`import --apply` 把导入的技能加入 `general`；`harness.lock` 改为按目标文件分条（schema 2）。
- 验收 1：补充“检测到但未配置的 Agent 迁移前后生效结果相同；迁移进程在提交前被杀后，下次启动自动复原”。

## 实现备注（阶段 5 同步）

- 测试专用的旧写入开关：环境变量 `SKILLS_LEGACY_WRITES=1`，仅在没有共享工作台时生效，供尚未改写的旧夹具测试使用，不对用户开放；用户的逃生口是 `SKILLS_NO_MIGRATE=1`。`autoMigrate` 选项仍保留在内部入口，去留留作后续清理（W4）。
- 迁移日志提交后改名为 `workbench.migration.<时间戳>.json` 保留为迁移记录，而非删除。
- 迁移写入拿锁后会重新采集输入并与计划所用的输入比较，不同则重新计划（`StaleMigrationInput`）；备份先写 `.part` 再改名，崩溃恢复只使用完整备份。
- Codex 区段编辑器遇到受管 server 内有本工具不生成的键或子表时拒绝改写（`projection-unsafe`）。
- 导出脱敏为启发式，覆盖 `KEY=值`、分开写的敏感开关、Bearer 头、令牌前缀、URL userinfo 与路径令牌。
