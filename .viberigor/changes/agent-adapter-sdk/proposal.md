# Proposal

## Why

CLI 与桌面端目前各自拼装业务流程，Agent 在模块加载时就被固定为一个进程级常量，新增或同时管理多个 Agent 都很困难；Agent 的路径与格式也写死在代码里，无法声明式接入新 Agent。要让桌面端成为 CLI 的可视化、让一套场景同时作用于多个 Agent，必须先有“可按 Agent 实例化的 SDK”和“声明式的 Agent 适配层”。这是后面三个变更（`registry-foundation`、`scene-model`、`desktop-ui-v2`）的共同前提。

## Classification

- **Type**: feature + refactor
- **Level**: L4。复杂度 C4：改动贯穿配置、物化、投影、入口所有核心模块，并把进程级常量改为按实例传递的上下文。风险 R3：触及对外契约（SDK 导出、`--json`）和用户真实的 Agent 目录与配置文件，且包含 Windows 链接策略变更。取较高者 L4，design.md 须写明迁移顺序、兼容窗口、停止条件和回退路径。

## What Changes

- **SDK 形态（进程内库）**：新增对外导出的 TypeScript 库，核心入口为 `createClient({ agent, projectRoot?, home? })`；所有能力（sync、订阅、MCP、投影等）作为 client 方法，返回结构化结果，不输出文字；CLI 与桌面端都只调用它并各自渲染。`src/service/` 是起点，补齐尚未覆盖的流程。
- **去掉模块加载时的 Agent 常量**：`agent.ts` 的 `AGENT_NAME` / `AGENT_PROFILE`、`config.ts` 的 `CONFIG_PATH` / `VIEW_DIR` 等改为由上下文派生；一个进程可同时持有多个 Agent 的 client；`findProjectRoot()` 不再默认依赖 `process.cwd()`（入口显式传入）。
- **声明式 Agent 适配描述**：每个 Agent 声明：检测依据、全局/项目技能目录、链接风格、MCP 文件路径（全局/项目）与格式（JSON / TOML / YAML）及字段映射、模型投影位置或“仅提示”、指令文件位置、环境变量位置（后两项只声明、不写入；每个取值带证据等级）；档位映射预设推迟到 `scene-model`（档位是场景概念，适配描述只预留扩展位）；格式差异大的用代码适配器兜底；沿用并扩展现有 `agents.toml` 自定义机制。
- **首版内置适配**：`claude-code`、`codex`、`codebuddy`（用户实际使用，平台 Windows）。`workbuddy`、`gemini`、`copilot`、`trae` 现有条目保留但标为未验证；cc-switch 清单中的其他 Agent 不在本变更。适配细节中官方资料为“未确认”的项，先在本机验证再启用，未验证的面显示“待验证”，不写默认值。
- **视图链接策略**：新增可选的 `link = auto`，Windows 上按适配描述的顺序 symlink → junction（`mklink /J`）→ 复制；复制采用“点开头临时目录 + 改名”，避免半成品；含链接的视图备份与恢复保留链接；链接状态（链接/副本/悬空）可被查询。**默认行为不变**：配置默认值仍是 `symlink`，`claude-code`/`codex` 仍用 `contents` 风格；把默认改为 `auto`、改链接风格，是真机验证通过后的单独数据变更（见 design.md D6）。
- **默认 Agent**：不再硬编码 `workbuddy`；由“检测到的已安装 Agent”决定（沿用桌面端已有的检测规则），CLI 也适用。
- **`--json`**：所有 CLI 命令支持 `--json`，输出即 SDK 返回结构。
- 不包含：新的业务能力（技能安装/更新、场景模型、桌面端页面），它们在后续变更里。

## Existing Behavior To Preserve

- 现有 CLI 命令的参数、输出文本、退出码保持不变（`--json` 为新增选项）。依据：`.viberigor/artifacts/project/context/baseline-cli/out/` 的 29 条基线。
- `sync` 默认不 prune，非技能文件永不删除；非 dry-run 的视图重建前先备份；`--dry-run` 零副作用。依据：`src/materialize.ts`、`src/harness.ts`。
- 配置、锁、视图的文件格式不变。依据：architecture.md 的文件格式表。
- 桌面端现有 IPC 方法名与 `{ ok, data }` 返回结构在本变更内不变（桌面端重做在 `desktop-ui-v2`）。
- Agent 识别规则（`desktop-agent-selection` 主规格）在本变更内保持有效：显式指定 > 记住的选择 > 第一个已检测到 > 兜底。
- 不得在测试与走查中读写用户真实的 `~/.claude`、`~/.codex`、`~/.codebuddy`；沙箱须同时覆盖 USERPROFILE、HOME、APPDATA、LOCALAPPDATA。

## Acceptance Criteria

1. `npm run build` 通过，`npm test` 不新增失败、跳过数不增加。
2. CLI 基线 29 条命令在不带 `--json` 时与改动前逐字节一致（默认 Agent 在基线夹具中显式指定，避免检测变化影响比对）。
3. 在同一进程内为两个不同 Agent 创建 client，各自读写的配置、视图、锁路径互不串扰（单元测试覆盖）。
4. 为 `claude-code`、`codex`、`codebuddy` 各写一份适配描述，并有测试验证其路径、格式字段；新增一个仅靠描述文件（不改核心代码）接入的自定义 Agent 的测试。
5. 在 `link = auto` 下，Windows 上 symlink 无权限时回退到 junction，junction 也失败时回退到复制，动作日志如实标注；复制失败不留半成品；含 junction 的视图备份后体积不随目标增大、恢复后仍是链接；删除 junction 不会删除目标内容（沙箱内用真实 junction 实测，在 Node 与 Electron 内置运行时各跑一遍，证据记入 verification.md）。默认配置（`link = symlink`）下行为与改动前一致。
6. 所有 CLI 命令带 `--json` 时输出合法 JSON，字段与 SDK 返回值一致（测试覆盖）。
7. 不带任何指定、机器上只有 `.claude` 时，CLI 默认 Agent 为 `claude-code`，来源可查询。
8. 包含对外导出入口（`package.json` 的 `exports` 与类型声明），桌面端与 CLI 均通过它调用，入口文件中不再直接 import `materialize`、`lock`、`harness` 等底层模块（`grep` 核对）。

## Capabilities

### New Capabilities
- `agent-adapters`: Agent 适配描述与注册（检测、目录、MCP 文件与格式、模型投影、指令文件与环境变量位置的声明、证据等级）及首版三个内置适配。
- `sdk-client`: 按 Agent 与项目实例化的进程内 SDK、结构化返回值、默认 Agent 的共用解析与 `--json` 输出。
- `view-linking`: 视图条目的可选链接策略（`auto`：symlink → junction → 复制）、原子复制、链接感知的备份恢复与链接状态查询。

### Modified Capabilities
- None。`desktop-agent-selection` 的要求不变：CLI 共用同一套取值顺序，该顺序在 `sdk-client` 中以 CLI 视角重述，不修改桌面端规格（兜底改报错等变化见 design.md Open Questions 2，需另立变更）。

## Impact

- 修改：`src/agent.ts`、`src/config.ts`、`src/profiles.ts`、`src/materialize.ts`、`src/harness.ts`、`src/index.ts`、`src/electron/api.ts`、`src/service/*`、`package.json`。
- 新增：SDK 入口、适配描述与适配器模块、测试夹具。
- 依赖顺序：本变更先做；`registry-foundation`、`scene-model` 依赖它；`desktop-ui-v2` 依赖三者。
- 范围外问题 I-001（restore 输出多出下标）、I-002（TOML 转义）、I-003（harness 锁保留旧备份路径）不在此处理，分别由 `registry-foundation`（备份恢复）与 `scene-model`（投影）在重写相关代码时一并消除，并在各自提案中明示；I-002 随配置写入重写处理。
