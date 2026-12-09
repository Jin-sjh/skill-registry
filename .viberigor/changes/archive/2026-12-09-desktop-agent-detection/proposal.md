# Proposal

## Why

桌面端的“当前 Agent”只取自 `--agent` 或 `SKILLS_AGENT`，都没有时固定为 `workbuddy`；界面不识别机器上装了哪些 Agent，也不能切换。装的是 Claude Code 的用户打开桌面端，看到的是 workbuddy 的空数据，其他 Agent 都没有被识别（走查中发现，记为 I-005）。

## Classification

- **Type**: feature
- **Level**: L3。复杂度 C3：要改动桌面端启动链（`main.ts` 需要在加载 `api.js` 之前确定 Agent）、IPC、界面和一个新的检测模块，并新增持久化的选择。风险 R2：只新增接口，但默认 Agent 的取值会变，选错 Agent 会让后续的同步与 harness 投影写到另一个 Agent 的目录，备份可以恢复。取较高者 L3。

## What Changes

- 新增“已安装 Agent”检测：对每个已知 profile（内置与 `agents.toml` 自定义），判断它的全局视图目录的上级目录是否存在（例如 `~/.claude`），只读，不创建任何目录。
- 桌面端的 `getAgents` 在原有字段之外新增每个 Agent 是否已安装、是否为当前 Agent。
- 概览页显示当前 Agent 与全部已知 Agent，并标明是否已安装；可以选择另一个 Agent，确认后应用以该 Agent 重启，重启后显示该 Agent 自己的场景、订阅与 harness 数据。
- 桌面端启动时的 Agent 取值顺序：`--agent` 或 `SKILLS_AGENT` 显式指定 > 上次在界面中选择并记住的 Agent > 已安装的 Agent 中按内置顺序的第一个 > `workbuddy`。
- 记住选择：写入一个只属于桌面端的小文件，位置在 `design.md` 中确定，不写入任何 Agent 的配置目录。
- 不改变 CLI：CLI 的 `--agent`、`SKILLS_AGENT` 与默认值保持现状。

## Existing Behavior To Preserve

- 显式指定优先：设置了 `--agent` 或 `SKILLS_AGENT` 时，桌面端用它，不被记住的选择或检测结果覆盖。依据：`src/agent.ts`。
- CLI 的 Agent 解析、默认值 `workbuddy`、`--agent` 全局标志不变；基线 CLI 输出逐字节一致。依据：`src/agent.ts`、`.viberigor/artifacts/project/context/baseline-cli/out/`。
- 每个 Agent 的数据相互独立：`configDir`、注册表、视图目录各自分开（`src/profiles.ts` 的 `b()`）。切换 Agent 不迁移、不合并数据。
- `getAgents` 现有字段 `current` 与 `profiles` 保持不变，只新增字段。依据：`src/electron/api.ts`，桌面端 IPC 契约（`.viberigor/rules/project.md` 的架构约束）。
- 其他 IPC 方法的返回结构不变；`preload` 只暴露 `api.call`。
- 检测与选择不写任何 Agent 的视图、配置或锁；对技能视图的写入仍先备份。依据：架构约束“写视图前先备份”。
- 在沙箱用户目录（只改 `USERPROFILE`/`HOME`/`APPDATA`/`LOCALAPPDATA`）里，应用的所有读写仍落在该目录内，不碰真实目录。

## Acceptance Criteria

1. 检测函数在临时 HOME 中，已创建 `.claude` 与 `.codex` 目录时，把 `claude-code` 与 `codex` 判为已安装，其余判为未安装；运行前后临时 HOME 的文件列表不变（单元测试）。
2. `getAgents` 的返回仍含 `current` 与 `profiles`，并新增每个 Agent 的 `name`、`installed`、`current`（IPC 特征测试，沙箱中调用 `dispatch`）。
3. 启动时 Agent 的取值顺序按“显式指定 > 记住的选择 > 第一个已安装 > workbuddy”生效；记住的选择指向一个不存在的 Agent 名时，回退到下一级而不是报错（单元测试，覆盖各级与回退）。
4. 在界面中选择另一个 Agent 并确认后，应用重启，概览页显示新的 Agent 及其独立的数据；再次启动时沿用该选择（沙箱中手工验证，记入 `verification.md`）。
5. 选择 Agent 只写入“记住的选择”这一个文件；沙箱中其余文件的内容哈希前后一致（测试或脚本比对）。
6. `npm run build` 通过，`npm test` 不新增失败，跳过数不增加；`capture.sh` 的 29 条 CLI 基线输出与 `baseline-cli/out/` 逐文件无差异；已有的 `api-characterization` 与 `api-harness-characterization` 测试不改断言仍然通过。

## Capabilities

### New Capabilities
- `desktop-agent-selection`: 桌面端识别已安装的 Agent、确定启动时的 Agent、在界面中选择并记住 Agent。

### Modified Capabilities
None。`.viberigor/specs/` 下还没有正式规格。

## Impact

- 修改：`src/electron/main.ts`（启动时确定 Agent；选择后重启）、`src/electron/api.ts`（`getAgents` 新增字段；新增设置 Agent 的方法）、`public/ui.js`（概览页的 Agent 列表与选择）。
- 新增：Agent 检测与“记住的选择”模块（位置在 `design.md` 中确定）；对应测试。
- 不改：`src/agent.ts`、CLI 入口、`profiles.ts` 的 profile 内容、共享服务层。

## Assumptions

提案中的这些取值没有来自用户的明确说法，按最可能的理解写下，请确认或修改：

- 范围只含桌面端；CLI 已有 `--agent`，不动。
- “已安装”的判断是 profile 全局视图目录的上级目录存在。它只表示这个 Agent 的目录在，不保证程序可运行。
- 切换 Agent 通过重启应用实现，因为路径常量在模块加载时就确定（见 `src/agent.ts` 开头的注释），不做运行时热切换。
- 多个 Agent 都已安装且没有记住的选择时，取内置顺序（`workbuddy`、`codebuddy`、`claude-code`、`codex`、`gemini`、`copilot`、`trae`）中的第一个。
