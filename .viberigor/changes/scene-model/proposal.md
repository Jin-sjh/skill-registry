# Proposal

## Why

“场景”是本项目区别于同类工具的核心：切换场景就改变 Agent 能感知的范围。但现状里场景只管技能订阅，MCP 与模型归另一个概念 harness，二者命令和配置各一套；场景存在每个 Agent 各自的 `config.toml` 里，无法一套配置同时作用于多个 Agent；项目级没有独立的当前场景；`use` 隐式新建场景且不收窄视图，`add` 不校验；harness 一词还和业界“Agent 工具”的含义冲突。需要把场景重新定义为“工作台”，并统一管理。

## Classification

- **Type**: feature + migration
- **Level**: L4。复杂度 C4：重定义核心领域模型（场景、harness、范围），改配置结构，并写入多个 Agent 的 MCP、模型、指令文件。风险 R4：自动迁移用户已有配置，向用户的 Agent 配置文件写入内容（含指令文件的受管区块），默认行为变化（`use` 收窄）可能让用户丢失可见技能。取较高者 L4，design.md 须写明迁移顺序、兼容窗口、停止条件与回退路径。若 design 阶段评估后体量过大，可再拆（例如把指令/知识库/环境变量面拆出），以 `tasks.md` 的检查点为界。

## What Changes

- **场景 = 工作台（统一 harness）**：场景由若干“配置面”组成：技能订阅、MCP 启用、模型档位（Lite / Standard / Pro / Fast / Max）、指令文件（受管区块）、知识库（wiki）、环境变量（名与非敏感值，凭证只存引用）。配置面可扩展，每个 Agent 的适配描述声明支持哪些面；快捷指令、权限与安全策略两个面首版不做，但模型中预留位置。`general` 为通用场景，始终存在、不可删除；“空订阅 = 全量”的例外取消。
- **跨 Agent**：场景定义存放在共享位置，不再属于单个 Agent；作用于本机检测到的全部适配 Agent；每个 Agent 另记“当前场景”与差异化覆盖。
- **范围（全局 / 项目）**：每次切换可选范围；项目可“固定”自己的场景，覆盖全局，未固定则跟随全局；项目内容首版只做追加与同名覆盖，不做排除。项目登记表（已登记项目列表）作为 SDK 能力提供。
- **命令（BREAKING）**：新增 `scene list / show / add / remove / rename / set-model / add-mcp / remove-mcp`，`add --from <场景>` 复制；`use <场景> [--scope global|project]` 一次完成技能、MCP、模型、指令区块、知识库绑定、环境变量；`use` 不再隐式新建场景（不存在则报错并提示 `scene add`）；`use`/`sync`/`add`/`remove` 默认收窄视图（先备份），`--keep` 保留旧技能；`add` 先校验技能存在、版本可解析、场景存在；`remove` 对未订阅项明确提示。
- **创建方式**：空白新建、复制已有、抓取某个 Agent 的当前状态（模型反推不出档位时需用户确认）、模板或导入/导出文件（可移植格式，按“名称@版本 + 安装来源”引用技能，不含密钥）。
- **模型档位预设**：提供多套预设映射（Claude 家族、OpenAI 家族、Gemini 家族、自定义），每个 Agent 选一套，用户可复制后改；Claude Code 默认用别名（haiku / sonnet / opus / fable）；Codex、CodeBuddy 的默认模型名待查证后填写，查不到则留空；某档位在某 Agent 无映射时跳过并标明，不自动取近似。
- **指令文件与知识库**：指令文件用受管区块写入（只改标记区块，保留用户原文）；知识库为按场景隔离的 wiki 目录，全局场景放固定目录、项目场景放项目内，由 Agent 自己维护，工具首版只创建空 wiki（默认 `git init`）并把位置与入口页写进指令区块；记忆并入同一 wiki。
- **MCP 定义库**：保留 `mcp add/list/remove`，新增 `mcp edit`；`--env` 改为可重复的 `K=V`；删除被场景引用的定义默认拒绝，`--force` 才删；定义为通用格式，按各 Agent 适配描述转换并投影（JSON / TOML）。
- **harness 并入与迁移**：旧 `[harness.x]` 首次运行自动迁移为同名新场景（内容 = 所引用场景的技能订阅 + 该 harness 的 MCP 与模型），迁移前备份 `config.toml` 并如实输出迁移内容；`harness` 命令保留为过期别名并提示改用 `scene`；新模型文档不再使用 harness 一词。
- **设置与 Agent 命令**：新增 `config get/set`（同步方式、模式 lenient/strict、共享注册表、档位预设）、`agent list`（检测状态、目录、MCP 文件与格式、各面是否支持）、`agent set-path`。
- 顺带消除 I-002（配置写入未转义）：配置与项目配置的写入统一转义，补测试。
- 不包含：注册表的安装/更新/卸载（`registry-foundation`）、桌面端页面（`desktop-ui-v2`）。

## Existing Behavior To Preserve

- 老用户的技能订阅、模式、同步方式、共享注册表设置迁移后含义不变；迁移失败时不留半写入状态，可回退到备份。
- 手写的 MCP server、模型设置、指令文件原文永不被删除；只移除 `harness.lock` 记录的受管项和受管区块。依据：README 第 15.4 节、现有 `harness.lock` 机制。
- `--dry-run` 零副作用；非 dry-run 写入前先备份。
- 项目 `.skills.toml` 现有项目订阅继续生效（作为项目范围的追加项）。
- 同名技能“项目优先”的合并规则不变。

## Acceptance Criteria

1. 旧配置（含 `[harness.x]`）自动迁移：生成同名场景，内容与迁移前 `harness use` 的效果等价（用迁移前后同一夹具对比技能、MCP、模型投影结果）；原 `config.toml` 已备份；二次运行不重复迁移。
2. `use <场景>` 对不存在的场景报错且不写任何文件；对存在的场景，默认收窄且先备份，`--keep` 不删除；全部检测到的 Agent 均被处理，逐 Agent 返回结果，一个失败不影响其余。
3. `add` 对不存在的技能、不可解析的版本、不存在的场景均报错且配置文件逐字节不变；`remove` 对未订阅项输出明确提示。
4. 项目可固定场景；固定后在该项目内切换全局场景不改变项目生效集合；取消固定后跟随全局（测试覆盖）。
5. 创建场景的四种方式均有测试：空白、复制、抓取当前状态（含模型反推不出档位的确认路径）、导入/导出往返（导出文件不含密钥，导入时缺失技能给出安装提示）。
6. 模型档位：同一场景在三个首版 Agent 上写出各自正确的模型字段（Claude Code 别名；Codex、CodeBuddy 以已验证的字段为准）；无映射的档位被跳过并在结果中标明。
7. 指令区块：写入只改受管区块，用户在区块外的内容逐字节保留；移除场景/恢复时只移除受管区块（测试覆盖，含 CRLF 与 LF 两种换行）。
8. 知识库：创建 wiki 目录并 `git init`（可关闭）；区块中包含位置与入口页；全局与项目的放置位置符合约定。
9. `mcp remove` 对被引用的定义拒绝并列出引用场景；`--force` 才删；`mcp add` 的多个 `--env` 与含逗号的值正确保存。
10. I-002 复现用例（名字含反斜杠或双引号）不再损坏配置；回归测试通过。
11. 沙箱走查（Windows，四个环境变量全覆盖）：迁移、切换、项目固定、抓取、导入导出各走一遍，证据写入 verification.md；不触碰真实 Agent 目录。

## Capabilities

### New Capabilities
- `scene-management`: 场景的定义、配置面、创建方式（空白、复制、抓取、模板/导入导出）、命令族与旧 harness 迁移。
- `scene-activation`: `use`/`sync` 的作用对象（全部检测到的 Agent）、范围（全局/项目）、项目固定场景与默认收窄行为、`add`/`remove` 校验。
- `scene-facets`: 配置面的语义与投影：模型档位预设、指令区块、知识库 wiki、环境变量。
- `mcp-library`: 通用 MCP 定义库的校验、引用保护与按 Agent 转换投影。

### Modified Capabilities
None（当前主规格里只有 `desktop-agent-selection`，不受本变更要求影响）。

## Impact

- 修改：`src/config.ts`、`src/harness.ts`、`src/profiles.ts`、`src/resolver.ts`、`src/service/*`、`src/index.ts`、`src/electron/api.ts`（仅适配新 SDK，页面在 `desktop-ui-v2`）。
- 新增：场景存储与迁移模块、配置面适配器（模型、指令区块、wiki、环境变量）、导入/导出格式、项目登记表。
- 依赖：`agent-adapter-sdk`（适配描述、client、`--json`）；`registry-foundation`（技能存在性校验与“被订阅提示”的查询接口，可先读现有订阅）。
- 文档：README 第 6 至 15 节整体改写；`domain-model.md` 新增“配置面”“范围”“工作台”，harness 条目改为“已并入场景”。
- 开放事项（design.md 解决）：场景存储位置与文件格式；Agent 差异化覆盖的表达；指令文件在 Codex、CodeBuddy 的位置与受管区块写法（待调研）；环境变量在各 Agent 的落点；是否把后三个配置面拆为后续变更。
