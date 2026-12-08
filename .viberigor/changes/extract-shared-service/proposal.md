# Proposal

## Why

`src/index.ts`（CLI）与 `src/electron/api.ts`（桌面端）各自拼装了同步、场景切换、订阅增删和 harness 投影等流程，两处的改动容易不一致，新增功能要写两遍。

## Classification

- **Type**: refactor
- **Level**: L3。复杂度 C3：跨两个入口、涉及视图重建、锁写入和配置写入等核心链路。风险 R2：不改变对外契约（命令、输出、文件格式、IPC 方法名），回退可用 git 完成，但改动面大，写错会影响真实的 Agent 视图。取较高者 L3。

## What Changes

- 把两个入口里重复的业务流程抽成一个共享服务层（模块名与边界在 design.md 中确定），两个入口只负责参数解析、输出和 IPC 分派。
- 覆盖的流程：视图同步（sync、use）、订阅增删（add、remove）、harness 的切换、投影与恢复、MCP 定义的增删。
- 不改变任何命令的参数、输出文本、退出码，也不改变桌面端的 IPC 方法名和返回结构。
- 不修复 `saveConfig` 与 `saveProjectConfig` 的 TOML 转义问题；那是独立的范围外问题，记入 `.viberigor/issues.md`。

## Existing Behavior To Preserve

- `sync` 默认不 prune；`--prune` 才收窄视图；非技能文件（隐藏文件、`*.bak`、`*.json`）永不删除。依据：`src/materialize.ts` 的 `isSkillEntry`，README 第 7、9 节。
- 非 dry-run 的视图重建前先备份视图（`backupView`）。依据：`src/index.ts` 与 `src/electron/api.ts`。
- `--dry-run` 不写文件、不写锁、不备份。依据：`src/harness.ts` 的 dry-run 分支。
- harness 投影只移除 `harness.lock` 记录的受管 MCP，保留手写条目；`harness.lock` 损坏时在改动文件前报错。依据：`src/harness.ts`、`src/lock.ts`，提交 `d38c84a`。
- CLI 业务错误仍输出到标准错误且进程退出码为 0。依据：`src/index.ts` 中没有 `process.exit`。
- 桌面端 IPC 方法名与返回结构 `{ ok, data }` 不变。依据：`src/electron/api.ts` 的 `dispatch`。
- 配置、锁和视图的文件格式不变。依据：architecture.md 的文件格式表。

## Acceptance Criteria

1. `npm run build` 通过，无新增类型错误。
2. `npm test` 的结果与阶段 3 测试基线一致（基线记录在 `.viberigor/artifacts/project/context/baseline.md`），不新增失败，跳过数不增加。
3. 对基线中记录的 CLI 命令（至少 `list`、`sync --dry-run`、`use <scene>`（在临时 HOME 中执行，因为它没有 `--dry-run`）、`harness use <name> --dry-run`、`harness restore`），重构前后的标准输出与退出码逐字节一致。
4. `src/index.ts` 与 `src/electron/api.ts` 的业务流程不再直接调用 `materialize`、`writeLock`、`writeHarnessLock`、`backupView`、`restoreView`、`readHarnessLock`，改为调用共享服务层。可用 `grep` 核对。
5. 桌面端 `npm run app:dev` 启动后，场景切换、订阅增删和 harness 切换各走一遍，结果与重构前一致（手工验证，记入 verification.md）。

## Capabilities

### New Capabilities
None。本次不改变任何行为，`skip_specs: true`。

### Modified Capabilities
None。

## Impact

- 修改：`src/index.ts`、`src/electron/api.ts`。
- 新增：共享服务层模块（位置在 design.md 中确定）。
- 依赖：`src/materialize.ts`、`src/lock.ts`、`src/harness.ts`、`src/resolver.ts`、`src/config.ts` 的接口保持不变或只做兼容扩展。
- 依赖顺序：本任务要求阶段 3 的测试基线先完成，用于验收条件 2 和 3。
- 不影响：`.skills.lock`、`harness.lock`、`config.toml` 的格式，以及 Agent 侧的文件。
