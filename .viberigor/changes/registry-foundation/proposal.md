# Proposal

## Why

注册表目前只能通过 `init --apply` 从已有视图“吸入”技能，没有安装、更新、卸载，`list` 看不到注册表里有什么，`doctor` 只做依赖扫描，`store prune` 名不副实，备份恢复分散且有缺陷。要让“多个 Agent 共用一套技能”真正可用，需要一层与场景无关的通用底座（参照 cc-switch 的做法，但保留本项目的“真源 + 视图”结构与多版本并存）。

## Classification

- **Type**: feature
- **Level**: L3。复杂度 C3：涉及注册表、视图、备份和锁，跨多个模块。风险 R3：包含删除注册表内容（卸载）、覆盖视图（恢复、修复）的操作，错误会丢失用户技能；以“点名删除 + 先备份 + 先预览”控制。取较高者 L3。

## What Changes

- **技能入库与生命周期**：新增 `install <来源>`（GitHub 仓库、ZIP、本地路径）、`update`（检查更新用内容哈希比对，手动确认后更新，不自动更新）、`uninstall <名>[@版本]`（必须点名，删前自动备份，被场景订阅时先提示）。
- **`init` 拆分（BREAKING）**：`init` 只做首次引导（建配置、建 `general`、检测 Agent）；吸入已有技能改为 `import`（默认预览，`--apply` 执行，原视图不动）。
- **`list` 重做（BREAKING）**：以注册表为主，显示版本、来源、是否在当前场景、在哪些 Agent 生效、链接状态；支持 `--scene`、`--agent`、`--orphans`；原先“全局/项目/有效”三组移到 `list --effective`。
- **`why` 重做**：回答注册表有无、来源、被哪些场景订阅、在哪些 Agent 视图、依赖与被依赖；找不到时区分“注册表没有”“没订阅”“订阅了但视图没生效”。
- **`doctor` 升级为健康检查**：配置可解析、视图条目链接/副本/悬空、副本哈希是否与注册表一致、Agent 目录是否存在、投影文件是否被外部改动、依赖扫描；默认只报告；`--fix` 仅重建悬空链接与刷新过期副本，不删除任何东西、不改配置。
- **`store prune` 改为只读（BREAKING）**：改名 `store orphans`（或 `list --orphans`），只列出孤立版本及占用空间，**不提供删除**（旧版本以后可能还要用）；技能删除只走 `uninstall`。
- **备份与恢复统一**：`restore` 无参数列出所有备份（视图、MCP、模型投影、指令区块），`restore <编号>` 恢复；备份保留最近 20 份；恢复前预览将被覆盖的内容。新实现不沿用 I-001（输出下标）与 I-003（锁保留旧备份路径）的缺陷，并为之补回归测试。
- 不包含：场景模型、MCP 定义库的改动、桌面端页面。

## Existing Behavior To Preserve

- 注册表目录结构 `<name>/<version>/` 与多版本并存不变；共享注册表默认开启。
- 视图重建、prune 语义、备份时机、`--dry-run` 零副作用不变（场景相关的默认值变化在 `scene-model`）。
- 旧版本不会被任何自动流程删除。
- `sync --restore <路径>` 在新 `restore` 上线后继续可用（兼容窗口见 design.md）。
- 项目 `.skills.toml` 与 `.skills.lock` 的文件格式不变。

## Acceptance Criteria

1. `install` 能从本地路径、ZIP、GitHub 仓库（用本地夹具/镜像测试）装入技能，写入注册表并记录来源与内容哈希；失败时注册表不留半成品。
2. `update` 仅在远端哈希与本地不同时提示更新，确认后先备份再替换；未确认不改任何文件。
3. `uninstall` 未点名版本不执行；被场景订阅时先提示；删除前备份可由 `restore` 恢复，恢复后技能再现。
4. `import` 预览默认零写入；`--apply` 复制进注册表且不改原视图；`init` 不再吸入技能。
5. `list` 能显示注册表全部技能及“在哪些 Agent 生效”“链接状态”；`--orphans` 只列出，且命令集中不存在任何删除孤立版本的路径（测试与 `grep` 核对）。
6. `doctor` 能分别检出：悬空链接、副本哈希不一致、Agent 目录缺失、投影文件被外部改动；`--fix` 只重建链接/刷新副本，其前后注册表正文与配置文件逐字节不变。
7. `restore` 列出备份并可恢复视图与投影；I-001、I-003 的复现用例在新实现上均不再出现（回归测试）。
8. 保留的命令（`sync`、`use` 等）在本变更涉及范围外的输出与基线逐字节一致；被标为 BREAKING 的命令的新输出由测试固定。
9. 所有新命令支持 `--json`（沿用 `agent-adapter-sdk` 的约定）。
10. 沙箱走查：Windows 上覆盖 USERPROFILE、HOME、APPDATA、LOCALAPPDATA，不触碰真实 Agent 目录。

## Capabilities

### New Capabilities
- `skill-lifecycle`: 技能的安装、更新、卸载、导入与来源/哈希记录。
- `skill-inventory`: 以注册表为主的 `list`、`why` 与孤立版本只读查询。
- `health-check`: `doctor` 的检查项与安全修复范围。
- `backup-restore`: 备份保留策略、备份列表与统一恢复。

### Modified Capabilities
None。

## Impact

- 修改：`src/index.ts`（命令拆分与改名）、`src/registry.ts`、`src/doctor.ts`、`src/materialize.ts`（备份）、`src/harness.ts`（备份列表）、`src/service/*`。
- 新增：安装来源解析与下载（GitHub/ZIP）、哈希比对、备份索引模块。
- 依赖：`agent-adapter-sdk`（client 上下文、链接状态、`--json`）。
- 对 `scene-model` 的约束：`uninstall` 的“被订阅时先提示”需要场景订阅的查询接口，由本变更先按现有 `config.toml` 的订阅读取，`scene-model` 之后改为读新模型。
- README 第 4、6、12 节需随命令变化更新。
- 开放事项（design.md 解决）：GitHub 安装的下载方式与来源信任策略；ZIP 解压的路径穿越防护；`list` 在多 Agent 下的性能。
