---
name: harness-switching
overview: 在 skill-registry-cli 中实现 harness 快速切换：延续 scene 概念，新增 harness 环境预设（引用 scene + MCP server 启用列表 + LLM 模型）+ MCP 定义库 + 投影器（materialize 到各 agent 的 .mcp.json / models.json / settings.json），支持一键切换整套工作环境。
todos:
  - id: config-model
    content: 在 types.ts 与 config.ts 中新增 MCPDefinition/HarnessConfig 类型及 active_harness、[[mcp]]、[harness.*] 配置读写，补解析测试
    status: completed
  - id: profile-meta
    content: 扩展 profiles.ts 的 AgentProfile（mcpConfigPaths/modelConfig），补齐 codebuddy/claude-code/cursor/copilot 内置元数据并测试
    status: completed
  - id: harness-projector
    content: 新建 src/harness.ts 实现 MCP 投影（备份/合并重建/保留手工 server/dry-run）与模型分档投影，扩展 lock.ts 写 harness lock
    status: completed
    dependencies:
      - config-model
      - profile-meta
  - id: cli-commands
    content: 在 index.ts 接入 harness/mcp 子命令族（list/use/add/remove/set-model/set/add-mcp/remove-mcp）与 help 输出
    status: completed
    dependencies:
      - harness-projector
  - id: tests-docs
    content: 补 harness 投影测试（保留手工 server、dry-run 无副作用、回滚），README 新增 harness 章节，RFC 状态转 Decision
    status: completed
    dependencies:
      - cli-commands
---

## 用户需求

在 skill-registry-cli（真源 registry + 全局/项目两层 view + 统一 scene + agent profile）基础上，实现 harness 快速切换能力：延续现有 scene 概念，让用户能够预设 skills、MCP servers、IDE 使用的 LLM 模型等环境内容，并一键切换整套环境预设。

## 产品概述

harness 是比 scene 更高一层的完整环境预设：引用一个 scene（复用其技能订阅）+ 一组 MCP server 启用列表 + 一个 LLM 模型。执行 `skills harness use <name>` 一次完成三个动作：切换 active_scene（重建技能视图，沿用现有 sync，prune=false 语义不变）、投影 MCP 配置到目标 agent 的 `.mcp.json`、投影模型配置（按 agent 能力分档）。scene 现有行为与配置完全不变，存量用户零迁移。

## 核心功能

- 配置模型扩展：`active_harness`、`[harness.<name>]`（scene/mcp/model 字段）、`[[mcp]]` 定义库（集中存储 command/args/env，可跨 harness 复用）
- harness 子命令族：list / use / add / remove / set-model / set --scene / add-mcp / remove-mcp
- mcp 子命令族：add / list / remove（管理定义库）
- MCP 投影：按目标 agent 写入项目级或用户级 `.mcp.json`，先备份、合并重建、保留非 harness 手工 server，支持 `--dry-run`
- 模型投影分档：CodeBuddy（models.json + availableModels 收窄）与 Claude Code（settings.json model 字段）写配置文件；Cursor/Copilot 明示降级为 UI 提示
- 安全与回滚：投影前强制备份，harness lock 记录投影动作与备份路径，`--restore` 可回滚
- 向后兼容：现有 use/add/remove/sync/list 等命令行为完全不变

## 技术栈

沿用现有技术栈，不引入新依赖：TypeScript + ESM（`"type": "module"`）、smol-toml（配置解析）、vitest（测试）、tsx（运行）。MCP 配置文件为 JSON，用内置 `JSON.parse/stringify` 处理，不引入 jsonc 依赖。

## 实现思路

分层实现，与现有模块职责对齐：类型契约（types.ts）→ 配置读写（config.ts）→ profile 元数据（profiles.ts）→ 投影器（新建 harness.ts）→ CLI 入口（index.ts）→ 测试与文档。

### 关键决策

1. **harness 引用 scene，不内嵌技能列表**（RFC 决策 A）：scene 继续只负责技能订阅，harness 只存 scene 名引用，保证 scene 零破坏、任意组合。
2. **MCP 定义库与启用分离**：`[[mcp]]` 是注册表（含完整定义），`harness.<name>.mcp` 只是启用列表，与「registry 存正文、scene 订阅名字」的既有范式完全同构。
3. **`.mcp.json` 合并重建而非整体覆盖**：harness lock 记录「上次由 harness 投影管理的 server 名集合」，重建时先移除这些名字、再写入当前启用的 server、保留其余手工 server，防止误覆盖用户手写配置（对齐项目「非受管内容受保护」原则）。
4. **模型投影按 profile.modelConfig.kind 分档**：`file` 类型写配置文件（CodeBuddy models.json 的 models + availableModels、Claude Code settings.json 的 model 字段，合并保留其他字段）；`ui-only` 类型输出「请在 UI 中选择模型 X」的提示清单，明示降级。
5. **安全机制全程对齐现有 sync**：投影前备份（`.mcp.json.bak.<时间戳>`）、`--dry-run` 贯穿、lock 原子写（临时文件 + rename，复用 lock.ts 模式）、`--restore` 回滚。
6. **领域知识不写死**：投影器是通用渲染器，MCP 路径与模型配置格式差异全部下沉到 profile 元数据（mcpConfigPaths / modelConfig），新增 agent 只需补 profile 表。

### 架构与数据流

```mermaid
flowchart LR
  CLI["skills harness use code"] --> LOAD["loadConfig() 解析 active_harness + harnesses + mcp 定义库"]
  LOAD --> SCENE["写 active_scene = harness.scene（沿用现有 sync 重建技能视图）"]
  LOAD --> MCP["投影器: MCP 投影"]
  LOAD --> MODEL["投影器: 模型投影"]
  MCP --> LOCK1["备份 .mcp.json + 合并重建（移除上次 harness server，保留手工 server）"]
  MODEL --> LOCK2["按 profile.modelConfig.kind 写配置 或 输出 UI 提示"]
  LOCK1 --> LOCK["写 harness lock（记录 server 名 + 备份路径）"]
  LOCK2 --> LOCK
  LOCK --> DONE["输出生效提示（热重载 / 需重启会话）"]
```

### 模块职责

- **src/types.ts**：新增 `MCPDefinition`、`HarnessConfig`、`ModelProjectionKind` 等类型契约，供 config/harness/index 共享。
- **src/config.ts**：`SkillsConfig` 扩展 `active_harness`、`mcp`（解析 `[[mcp]]` 数组为 map）、`harnesses`（解析 `[harness.<name>]`）；`loadConfig/saveConfig` 同步支持读写（saveConfig 沿用手工拼 TOML 字符串模式）。
- **src/profiles.ts**：`AgentProfile` 新增可选 `mcpConfigPaths`（project/user 路径）与 `modelConfig`（kind/path/field）；内置 profile 补齐 codebuddy（`.mcp.json` / models.json）、claude-code（`.mcp.json` / settings.json model）、cursor（`.cursor/mcp.json` / ui-only）、copilot（`.mcp.json` / ui-only）等；`loadUserProfiles` 解析 agents.toml 时透传新字段并更新注释。
- **src/harness.ts**（新建）：核心投影器。`backupJson`（时间戳备份）、`projectMcp`（读→移除上次管理的 server→写入当前启用 server→保留手工 server→原子写→更新 lock）、`projectModel`（按 kind 分档）、`harnessUse`（编排：切 scene → MCP 投影 → 模型投影 → 写 lock，全程 dry-run 支持）、`harnessRestore`（按 lock 备份路径回滚）。
- **src/index.ts**：新增 `cmdHarness` 与 `cmdMcp` 两个子命令分发（`harness list/use/add/remove/set-model/set/add-mcp/remove-mcp`、`mcp add/list/remove`），沿用现有 `--agent` 剥离、`firstPositional`、flags 解析风格；help 输出同步扩展。
- **src/lock.ts**：新增 `writeHarnessLock`（或独立 harness lock 文件，记录 scene/server 名/备份路径），复用原子写模式。

### 实现注意

- **ESM 求值顺序**：harness.ts 只依赖 config/types/profiles，不引入循环依赖；config.ts 的 agent.ts → profiles.ts → config.ts 求值链保持不变。
- **性能**：投影是文件级小操作，无性能瓶颈；`harness use` 只调用一次 `loadConfig()`，避免重复解析 TOML。
- **容错**：目标 `.mcp.json` 不存在时按空对象处理；JSON 解析失败时告警并按空处理，不中断命令；MCP 定义缺失（harness 引用未注册的名字）时警告并跳过（对齐 resolver 的 lenient 语义）。
- **安全**：env 中引用 `${env:X}` 插值原样保留（Cursor 支持，CodeBuddy 由用户自行展开），投影器不做求值；备份文件不自动清理，回滚依赖其存在。

## 目录结构

```
project-root/
├── src/
│   ├── types.ts        # [MODIFY] 新增 MCPDefinition / HarnessConfig / ModelProjectionKind 类型
│   ├── config.ts       # [MODIFY] SkillsConfig 扩展 active_harness/mcp/harnesses，loadConfig/saveConfig 读写
│   ├── profiles.ts     # [MODIFY] AgentProfile 新增 mcpConfigPaths/modelConfig，内置 profile 补齐，agents.toml 解析透传
│   ├── harness.ts      # [NEW] 投影器：backupJson / projectMcp / projectModel / harnessUse / harnessRestore
│   ├── lock.ts         # [MODIFY] 新增 harness lock 写入（原子写，记录 server 名与备份路径）
│   └── index.ts        # [MODIFY] 新增 cmdHarness / cmdMcp 子命令族与 help 输出
├── test/
│   ├── config.test.ts  # [MODIFY] 补 harness/mcp 配置解析与保存回读测试
│   ├── profiles.test.ts# [MODIFY] 补内置 profile 的 mcpConfigPaths/modelConfig 元数据测试
│   └── harness.test.ts # [NEW] 补 MCP 投影合并（保留手工 server、移除旧 harness server、dry-run 无副作用、备份生成）
├── README.md           # [MODIFY] 新增「harness 快速切换」章节（配置示例 + 命令 + 边界）
└── docs/
    └── RFC-harness-switching.md  # [MODIFY] 状态 Proposal → Decision，补决策记录
```

## 关键代码结构

多模块共享的核心契约（实现时必须与此一致）：

```ts
// src/types.ts 新增
export interface MCPDefinition {
  name: string;
  type: 'stdio' | 'remote';
  command?: string;          // stdio 必填
  args?: string[];
  env?: Record<string, string>;
  url?: string;              // remote 必填
  headers?: Record<string, string>;
  description?: string;
}

export interface HarnessConfig {
  scene: string;             // 引用的场景名（技能订阅来源）
  mcp: string[];             // 启用的 MCP server 名（引用定义库）
  model?: string;            // 期望模型
}

// src/profiles.ts AgentProfile 新增（均为可选，向后兼容）
mcpConfigPaths?: { project: string; user: string };  // 如 { project: '.mcp.json', user: '~/.codebuddy/.mcp.json' }
modelConfig?: {
  kind: 'file' | 'ui-only';
  path?: string;             // 相对项目根路径或绝对路径模板
  field?: string;            // 配置文件中模型字段名
};
```

## Agent Extensions

### Skill

- **global-project-scene-skill-registry**
- Purpose：实现时遵循该 skill 的「真源 + 订阅 + 场景/视图物化」既有范式，确保 harness 的 MCP 投影与现有 registry/scene 语义一致、不引入偏离项目约定的新模式。
- Expected outcome：harness 投影器（备份/合并重建/prune/dry-run/restore）与现有 sync 心智对齐，新增代码通过该项目既有的技能管理规范校验。