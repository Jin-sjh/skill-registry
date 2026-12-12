# Proposal

## Why

注册表目前只能通过 `init --apply` 从已有视图“吸入”技能，没有安装、更新、卸载，`list` 看不到注册表里有什么，`doctor` 只做依赖扫描，`store prune` 名不副实，备份恢复分散且有缺陷。要让“多个 Agent 共用一套技能”真正可用，需要一层与场景无关的通用底座（参照 cc-switch 的做法，但保留本项目的“真源 + 视图”结构与多版本并存）。

## Classification

- **Type**: feature
- **Level**: L3。复杂度 C3：涉及注册表、视图、备份和锁，跨多个模块。风险 R3：包含删除注册表内容（卸载）、覆盖视图（恢复、修复）的操作，错误会丢失用户技能；以“点名删除 + 先备份 + 先预览”控制。取较高者 L3。

## What Changes

- **技能入库与生命周期**：新增 `install <来源>`（GitHub 仓库、ZIP、本地路径）、`update`（检查更新用内容哈希比对，手动确认后更新，不自动更新；支持 GitHub 与本地路径来源，重新读取原来源后比对；ZIP 来源只记录来源与哈希，`update` 时提示重新 `install`）、`uninstall <名>[@版本]`（必须点名；注册表里该技能只有一个版本时可只写名字，有多个版本时必须写 `@版本`，否则列出版本、不执行；删前自动备份，被场景订阅时先提示）。
- **`init` 拆分（BREAKING）**：`init` 只做首次引导（建配置、建 `general`、检测 Agent）；吸入已有技能改为 `import`（默认预览，`--apply` 执行，原视图不动）。
- **`list` 重做（BREAKING）**：以注册表为主，显示版本、来源、是否在当前场景、在哪些 Agent 生效、链接状态；支持 `--scene`、`--agent`、`--orphans`；原先“全局/项目/有效”三组移到 `list --effective`。
- **`why` 重做**：回答注册表有无、来源、被哪些场景订阅、在哪些 Agent 视图、依赖与被依赖；找不到时区分“注册表没有”“没订阅”“订阅了但视图没生效”。
- **`doctor` 升级为健康检查**：配置可解析、视图条目链接/副本/悬空、副本哈希是否与注册表一致、Agent 目录是否存在、投影文件是否被外部改动、依赖扫描；默认只报告；`--fix` 仅重建悬空链接与刷新过期副本，不删除任何东西、不改配置。
- **`store prune` 改为只读（BREAKING）**：改名 `store orphans`（或 `list --orphans`），只列出孤立版本及占用空间，**不提供删除**（旧版本以后可能还要用）；技能删除只走 `uninstall`。
- **备份与恢复统一**：`restore` 无参数列出所有备份（视图、MCP、模型投影、卸载前的技能备份；备份索引留出类型扩展位，指令区块的备份由 `scene-model` 接入），`restore <编号>` 恢复；备份保留最近 20 份；恢复前预览将被覆盖的内容。新实现与旧的 `harness restore`、`sync --restore` 都修复 I-001（输出下标，位于命令行渲染器 `src/cli/render/`）与 I-003（`harness.ts` 合并锁时保留旧值；同一 harness 连续投影时保留最早的备份，目标文件不存在时清空，切换 harness 时重新开始），并补回归测试。
- **I-008**：重做后的 `why` 显示来源配置的真实路径，一并解决。
- 不包含：场景模型、MCP 定义库的改动、桌面端页面。

## Existing Behavior To Preserve

- 注册表目录结构 `<name>/<version>/` 与多版本并存不变；共享注册表默认开启。
- 视图重建、prune 语义、备份时机、`--dry-run` 零副作用不变（场景相关的默认值变化在 `scene-model`）。
- 旧版本不会被任何自动流程删除。
- `sync --restore <路径>` 在新 `restore` 上线后继续可用（兼容窗口见 design.md）。
- 项目 `.skills.toml` 与 `.skills.lock` 的文件格式不变；`harness.lock` 只增加可选字段 `mcp_digest`、`model_digest`（用于检出投影被外部改动），`schema` 不变。
- 桌面端 IPC 方法名与 `{ ok, data }` 返回结构不变（`init`、`storePrune`、`listSkills`、`why`、`doctor` 照常可用；`init` 的 IPC 内部改调 `import`）；IPC 的改名与新结构留给 `desktop-ui-v2`。依据：用户 2026-12-11 确认。
- 对现状的补记（规格里以 ADDED 写出、以现有代码与测试的实际行为为准）：`skill-lifecycle` 的“导入已有视图”（即旧 `init` 的预览与吸入行为）；`skill-inventory` 的“原有的解析结果列表”（旧 `list` 的输出）；`health-check` 的“依赖扫描保持不变”（旧 `doctor` 与 `doctor.run()`）；`backup-restore` 的“原有的恢复入口继续可用”（旧 `sync --restore` 与 `harness restore`，去掉 I-001 的多余输出）。
- 运行时依赖：新增 `fflate`（ZIP 解压，用户 2026-12-11 确认），项目规则的依赖条目同步修改；不再新增其他运行时依赖。

## Acceptance Criteria

1. `install` 能从本地路径、ZIP、GitHub 仓库（用本地夹具/镜像测试）装入技能，写入注册表并记录来源与内容哈希；失败时注册表不留半成品。
2. `update` 仅在远端哈希与本地不同时提示更新，确认后先备份再替换；未确认不改任何文件。
3. `uninstall` 未点名版本不执行；被场景订阅时先提示；删除前备份可由 `restore` 恢复，恢复后技能再现。
4. `import` 预览默认零写入；`--apply` 复制进注册表且不改原视图；`init` 不再吸入技能。
5. `list` 能显示注册表全部技能及“在哪些 Agent 生效”“链接状态”；`--orphans` 只列出，且命令集中不存在任何删除孤立版本的路径（测试与 `grep` 核对）。
6. `doctor` 能分别检出：悬空链接、副本哈希不一致、Agent 目录缺失、投影文件被外部改动；`--fix` 只重建链接/刷新副本，其前后注册表正文与配置文件逐字节不变。
7. `restore` 列出备份并可恢复视图与投影；I-001、I-003 的复现用例在新实现上均不再出现（回归测试）。
8. 保留的命令（`sync`、`use`、`harness`、`mcp` 等）的输出与 30 条命令行基线、21 个三 Agent 补充基线逐字节一致；以下例外由测试固定，对应基线条目重新冻结并写明原因（清单见 design.md 的 Regression Scope）：BREAKING 的命令（`init`、`store prune`、`list`、`why`、`doctor`）、无参帮助、修复 I-001 与 I-003 后的 `harness restore` 与 `sync --restore`。桌面端 IPC 特征测试不修改即通过。
9. 所有新命令支持 `--json`（沿用 `agent-adapter-sdk` 的约定）。
10. 沙箱走查：Windows 上覆盖 USERPROFILE、HOME、APPDATA、LOCALAPPDATA，不触碰真实 Agent 目录。

## Capabilities

### New Capabilities
- `skill-lifecycle`: 技能的安装、更新、卸载、导入与来源/哈希记录。
- `skill-inventory`: 以注册表为主的 `list`、`why` 与孤立版本只读查询。
- `health-check`: `doctor` 的检查项与安全修复范围。
- `backup-restore`: 备份保留策略、备份列表与统一恢复。

### Modified Capabilities
- `sdk-client`: “现有命令行输出不变”排除本变更的 BREAKING 命令、无参帮助与 I-001、I-003 修复后的恢复输出。

## Impact

- 修改：`src/cli/`（命令拆分、改名与渲染）、`src/sdk/client.ts`（`registry`、`doctor` 等实验分组，允许 BREAKING；`links` 稳定分组只复用不改）、`src/service/*`、`src/registry.ts`、`src/doctor.ts`、`src/linking/backup.ts` 与 `src/harness.ts`（备份索引）、`src/electron/api.ts`（保持 IPC 不变的适配）。
- 新增：安装来源解析与下载（GitHub/ZIP）、哈希比对、备份索引模块。
- 依赖：`agent-adapter-sdk`（client 上下文、链接状态、`--json`）。
- 对 `scene-model` 的约束：`uninstall` 的“被订阅时先提示”需要场景订阅的查询接口，由本变更先按现有 `config.toml` 的订阅读取，`scene-model` 之后改为读新模型。
- README 第 4、6、12 节需随命令变化更新。
- 开放事项（design.md 解决）：GitHub 安装的下载方式与来源信任策略；ZIP 解压的方式（新依赖、系统工具或自写）与路径穿越防护；来源与哈希记录在哪里（注册表目前没有元数据文件）；备份保留 20 份的计数口径；`list` 在多 Agent 下的性能。
- 已确认的取舍（2026-12-11）：桌面端 IPC 不变；`uninstall` 单版本可省略版本号；`restore` 先覆盖视图、MCP、模型与卸载备份；`update` 支持 GitHub 与本地路径来源。
