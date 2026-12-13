# Proposal

## Why

“场景”是本项目区别于同类工具的核心：切换场景就改变 Agent 能感知的范围。但现状里场景只管技能订阅，MCP 与模型归另一个概念 harness，二者命令和配置各一套；场景存在每个 Agent 各自的 `config.toml` 里，无法一套配置同时作用于多个 Agent；项目级没有独立的当前场景；`use` 隐式新建场景且不收窄视图，`add` 不校验；harness 一词还和业界“Agent 工具”的含义冲突。需要把场景重新定义为“工作台”，跨 Agent 统一管理。

## Classification

- **Type**: feature + migration
- **Level**: L4。复杂度 C4：重定义核心领域模型（场景、harness、范围），改配置结构，并写入多个 Agent 的 MCP 与模型配置。风险 R4：自动迁移用户已有配置；`use` 的默认行为变为收窄，可能让用户一时看不到技能。取较高者 L4，design.md 须写明迁移顺序、兼容窗口、停止条件与回退路径。
- **拆分**（用户 2026-12-12 确认）：指令文件（受管区块）、知识库（wiki）、环境变量三个配置面拆为后续变更 `scene-facets`，本变更只在场景模型中预留它们的位置。

## What Changes

- **场景 = 工作台（统一 harness）**：场景由若干“配置面”组成。本变更实现技能订阅、MCP 启用、模型档位（Lite / Standard / Pro / Fast / Max）三个面；指令文件、知识库、环境变量由 `scene-facets` 实现，快捷指令、权限与安全策略暂不做，模型中都预留位置。每个 Agent 的适配描述声明支持哪些面。`general` 为通用场景，始终存在、不可删除。
- **取消“空订阅 = 全部技能”（BREAKING）**：宽松模式下订阅为空的场景不再选中全部技能。迁移时把这类场景展开为迁移当时注册表里的全部技能名，生效结果不变；之后新装的技能需要显式加入（用户 2026-12-12 确认）。
- **跨 Agent**：场景定义存放在共享位置，不再属于单个 Agent；未显式指定 Agent（`--agent` 或 `SKILLS_AGENT`）时，`use` 与 `sync` 作用于本机检测到的全部适配 Agent（含从未配置过的），逐 Agent 返回结果；显式指定时只作用于该 Agent。每个 Agent 另记“当前场景”与差异化覆盖。迁移时，各 Agent `config.toml` 里同名场景内容相同则合并；不同时以一份为共享定义，其他 Agent 的差异写成它们各自的覆盖，各 Agent 的生效结果不变（用户 2026-12-12 确认）。
- **范围（全局 / 项目）**：每次切换可选范围；项目可“固定”自己的场景，覆盖全局，未固定则跟随全局。未固定的项目视图与现在一样只含项目追加；固定后项目视图 = 固定场景的技能 + 项目追加（用户 2026-12-13 确认）。项目内容只做追加与同名覆盖，不做排除。项目登记表（已登记项目列表）作为 SDK 能力提供。
- **命令（BREAKING）**：
  - 新增 `scene list / show / add / remove / rename / set-model / add-mcp / remove-mcp`，`scene add --from <场景>` 复制。
  - `use <场景> [--scope global|project] [--keep]` 一次完成技能、MCP、模型：场景没有 MCP 时移除本工具受管的 server，没有模型时不改模型（用户 2026-12-13 确认）。`use` 不再隐式新建场景（不存在则报错并提示 `scene add`）。
  - **只有 `use` 默认收窄视图**（先备份，`--keep` 保留旧技能；只移除本工具物化过的条目，用户手放的技能目录不删，用户 2026-12-13 确认）；`sync`、`add`、`remove` 仍然默认不 prune，`--prune` 才收窄（用户 2026-12-12 确认）。
  - `add` 先校验技能存在、版本可解析、场景存在；`remove` 对未订阅项明确提示。
  - 新增 `migrate [--apply] [--rollback] [--skip-agent <名>] [--rename <旧>=<新>]`：预览、执行与回退迁移。
- **创建方式**：空白新建、复制已有、抓取某个 Agent 当前的技能、MCP 与模型（模型反推不出档位时需用户确认）、导入/导出可移植文件（按“名称@版本 + 安装来源”引用技能，不含密钥）。
- **模型档位预设**：提供多套预设映射（Claude 家族、OpenAI 家族、Gemini 家族、自定义），每个 Agent 选一套，用户可复制后改；Claude Code 默认用别名；Codex、CodeBuddy 的默认模型名待查证后填写，查不到则留空；某档位在某 Agent 无映射时跳过并标明，不自动取近似。
- **MCP 定义库**：保留 `mcp add/list/remove`，新增 `mcp edit`；`--env` 改为可重复的 `K=V`；删除被场景引用的定义默认拒绝，`--force` 才删；定义为通用格式，按各 Agent 适配描述转换并投影。目前只有 JSON 投影；Codex 的 TOML 投影器在本变更实现（适配描述已声明位置与格式，agent-adapter-sdk 只声明、不写入）。
- **harness 并入与迁移**：旧 `[harness.x]` 首次运行自动迁移为同名新场景（内容 = 所引用场景的技能订阅 + 该 harness 的 MCP 与模型），迁移前备份全部受影响的 `config.toml` 并如实输出迁移内容；`harness` 命令保留为过期别名并提示改用 `scene`；`harness.lock` 改为按目标文件分条记录（schema 2），旧锁仍可读。新模型文档不再使用 harness 一词。
- **设置与 Agent 命令**：新增 `config get/set`（同步方式、模式 lenient/strict、共享注册表、档位预设）、`agent list`（检测状态、目录、MCP 文件与格式、各面是否支持）、`agent set-path`。
- **顺带修复**：I-002（配置写入未转义；统一转义并补测试）；I-009（`getSkill` 按字符串比较版本，`1.10.0` 排在 `1.9.0` 之前；随解析重写改为按语义版本比较）。
- **已有命令随新模型改读场景**：`uninstall` 的订阅检查、`why`、`list`、`store orphans` 的“被哪些场景选中”、`doctor` 的投影检查，改为读取共享场景与各 Agent 的覆盖，输出语义不变。`import --apply` 把导入的技能加入 `general`（取消“空 = 全部”后，否则导入的技能对用户不可见）；`install --apply` 不自动订阅，结果提示 `skills add`。
- 不包含：指令文件、知识库、环境变量（`scene-facets`）；桌面端页面（`desktop-ui-v2`）。

## Existing Behavior To Preserve

- 老用户的技能订阅、模式、同步方式、共享注册表设置迁移后含义不变：每个 Agent 迁移前后的生效技能集合、MCP 与模型投影结果相同。迁移失败或进程中途被杀时不留半写入状态，可从备份回退。
- 手写的 MCP server、模型设置永不被删除；只移除投影记录里的受管项。依据：README 第 15.4 节、`harness.lock` 的 `managed_mcp` 机制、正式规格 `backup-restore`。
- `sync`、`add`、`remove` 默认不 prune，`--prune` 才收窄；非技能文件永不删除。依据：architecture.md 的兼容约束、`materialize.ts` 的 `isSkillEntry`。
- `--dry-run` 零副作用；非 dry-run 写入视图与配置前先备份；带 `--apply` 的生命周期命令默认预览。
- 项目 `.skills.toml` 现有项目订阅继续生效（作为项目范围的追加项）；同名技能“项目优先”的合并规则不变。
- `restore`、`sync --restore`、`harness restore`（作为别名）继续可用；正式规格 `backup-restore` 的保留与恢复规则不变。
- 桌面端 IPC 方法名与 `{ ok, data }` 返回结构不变（只增加可选字段），内部改调新接口；`setScene` 等 IPC 在 `desktop-ui-v2` 之前保留隐式建场景（用户 2026-12-13 确认）；IPC 的改名留给 `desktop-ui-v2`。
- 项目视图在未固定场景时只含项目追加（README 第 11 节）。
- 未列为 BREAKING 的命令（`install`、`update`、`uninstall`、`import`、`restore`、`doctor`、`store orphans`、`mcp list` 等）的参数与输出不变；命令行基线中受影响的条目重新冻结并写明原因。

## Acceptance Criteria

1. 旧配置自动迁移：`[harness.x]` 生成同名场景；空订阅场景展开为显式列表；多个 Agent 的同名场景按“相同合并、不同记覆盖”处理。用迁移前后同一夹具对比，每个 Agent 的生效技能集合、MCP 与模型投影结果相同；全部受影响的 `config.toml` 已备份；检测到但未配置的 Agent 迁移前后生效结果同样相同；二次运行不重复迁移；迁移中途失败时配置逐字节回到迁移前；迁移进程在提交前被杀后，下次启动自动复原。
2. `use <场景>` 对不存在的场景报错且不写任何文件；对存在的场景默认收窄且先备份，收窄只移除本工具物化过的条目（`.skills.lock` 记录），`--keep` 不删除；全部检测到的 Agent 均被处理，逐 Agent 返回结果，一个失败不影响其余。
3. `sync`、`add`、`remove` 不带 `--prune` 时不删除任何视图条目（回归测试）。
4. `add` 对不存在的技能、不可解析的版本、不存在的场景均报错且配置文件逐字节不变；`remove` 对未订阅项输出明确提示。
5. 项目可固定场景；固定后在该项目内切换全局场景不改变**项目视图**的内容；未固定的项目视图与现在一样只含项目追加；取消固定后跟随全局。
6. 创建场景的四种方式均有测试：空白、复制、抓取当前状态（含模型反推不出档位的确认路径）、导入/导出往返（导出文件不含密钥，导入时缺失技能给出安装提示）。
7. 模型档位：同一场景在三个首版 Agent（claude-code、codex、codebuddy）上写出各自正确的模型字段（Claude Code 用别名；Codex、CodeBuddy 以已验证的字段为准）；无映射的档位被跳过并在结果中标明。
8. MCP：`mcp remove` 对被引用的定义拒绝并列出引用场景，`--force` 才删；`mcp add` 的多个 `--env` 与含逗号的值正确保存；同一定义投影到 JSON（claude-code、codebuddy）与 TOML（codex）后，手写条目逐字节保留。
9. I-002 复现用例（名字含反斜杠或双引号）不再损坏配置；I-009 复现用例按语义版本选出 `1.10.0`。
10. `uninstall`、`why`、`list`、`store orphans`、`doctor` 在新模型下给出与迁移前相同的结论（同一夹具对比）。
11. 命令行基线：未受影响的条目逐字节一致；受影响条目重新冻结并在测试中写明原因；`api-characterization` 不修改即通过；`api-harness-characterization` 中与 harness 绑定场景相关的断言按新模型修改并逐条写明原因。
12. 沙箱走查（Windows，USERPROFILE、HOME、APPDATA、LOCALAPPDATA 全覆盖，清空三个 Agent 配置目录变量）：迁移、切换、项目固定、抓取、导入导出各走一遍，证据写入 verification.md；不触碰真实 Agent 目录。

## Capabilities

### New Capabilities
- `scene-management`: 场景的定义与配置面模型、创建方式（空白、复制、抓取、导入导出）、`scene` 命令族、旧 harness 与旧配置的迁移。
- `scene-activation`: `use` 的作用对象（全部检测到的 Agent）、范围（全局 / 项目）、项目固定场景、`use` 默认收窄、`add`/`remove` 校验。
- `model-tiers`: 模型档位与预设映射、按 Agent 写出模型字段。
- `mcp-library`: 通用 MCP 定义库的校验、引用保护与按 Agent 转换投影（JSON、TOML）。

### Modified Capabilities
- `skill-inventory`: `list`、`why`、孤立版本的“被哪些场景选中”改读共享场景与覆盖。
- `skill-lifecycle`: `uninstall` 的订阅检查改读新模型；`init`、`import` 创建的配置改为新结构，`import --apply` 把导入的技能加入 `general`，`install --apply` 提示订阅。
- `backup-restore`: `harness restore` 改为别名；“harness 恢复回到投影前的配置”改为按目标文件的投影记录表述；锁引用的备份按目标文件保留；迁移备份不进入保留清理。
- `health-check`: 投影被外部改动的检查改为按目标文件逐条检查（含 Codex 的 TOML）；新增迁移状态检查。
- `sdk-client`: 实验分组 `scene`、`harness` 重写（`harness` 并入 `scene`）；“现有命令行输出不变”增加本变更的例外。
- `agent-adapters`: 适配描述声明支持的配置面与档位预设；“位置信息只声明、不写入”改为 TOML 格式的 MCP 位置可写入（`codex` 不再“未配置，跳过”），指令文件与环境变量仍只声明（留给 `scene-facets`）。

`view-linking`、`desktop-agent-selection` 不受影响。

## Impact

- 修改：`src/config.ts`、`src/harness.ts`、`src/lock.ts`、`src/resolver.ts`、`src/registry.ts`（`getSkill` 版本比较）、`src/service/`（`subscriptions.ts`、`sync.ts`、`harness.ts`、`harness-admin.ts`、`mcp.ts`、`settings.ts`、`shared-agents.ts`、`inventory.ts`、`lifecycle.ts`、`health.ts`、`backups.ts`）、`src/adapters/`（配置面与档位声明）、`src/sdk/client.ts`、`src/cli/entry.ts` 与 `src/cli/render/`、`src/electron/api.ts`（只做适配，IPC 不变）。
- 新增：共享场景存储与迁移模块、模型档位预设、Codex 的 TOML MCP 投影、导入/导出格式、项目登记表。
- 依赖：`agent-adapter-sdk`、`registry-foundation` 均已合并；`uninstall` 的订阅检查与共用注册表的 Agent 汇总（`shared-agents.ts`）已有，本变更改为读新模型。
- 后续变更：`scene-facets`（指令文件、知识库、环境变量）依赖本变更；`desktop-ui-v2` 依赖本变更。
- 文档：README 第 6 至 15 节整体改写；`domain-model.md` 新增“配置面”“范围”“工作台”“覆盖”，harness 条目改为“已并入场景”；ADR-0003（harness 引用 scene）将被取代。
- 开放事项（已在 design.md v2 解决）：共享场景的存储位置与文件格式；Agent 差异化覆盖的表达；迁移的顺序、兼容窗口与回退；投影记录与 `harness.lock` 的关系；Codex、CodeBuddy 的模型字段与默认模型名（需查证）；“已检测到的 Agent”的判据是否沿用“视图目录的上级存在”。
