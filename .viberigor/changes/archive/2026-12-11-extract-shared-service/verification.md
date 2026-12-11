# 验证记录：extract-shared-service

状态：验收条件 1–4 已有证据；验收条件 5 待用户在本机完成桌面端走查（任务 5.2）。

## 验收条件

### 1. `npm run build` 通过，无新增类型错误

- 证据：`npm run build` 退出码 0（C5 执行）。
- `npx tsc --noEmit --noUnusedLocals -p .` 只报告 3 条既有告警，均不在本次改动的文件中：`src/config.ts`（`AGENT`）、`src/materialize.ts`（`copyFileSync`）、`src/registry.ts`（`REGISTRY_DIR`）。这些文件本次未改动。

### 2. `npm test` 与阶段 3 测试基线一致

- 证据：`npm test` 为 10 个测试文件，84 通过，2 跳过（86 条）。
- 基线（`.viberigor/artifacts/project/context/baseline.md`，C0 之后）为 84 通过、2 跳过。未新增失败，跳过数未增加。

### 3. 基线 CLI 命令的标准输出与退出码逐字节一致

- 证据：`bash .viberigor/artifacts/project/context/baseline-cli/capture.sh <临时目录>` 重新采集 29 条命令（每条记录输出与 `exit=`），与 `baseline-cli/out/` 逐文件比对，`diff -r` 无输出（0 行差异）。
- 覆盖：`list`（空与非空）、`sync --dry-run`、`use <scene>`（在临时 HOME 中执行）、`harness use <name> --dry-run`、`harness restore`（有备份、无备份、无投影记录）、`add --project`、`remove --project`、`mcp add/remove`，以及基线中的其他条目。
- 说明：采集在沙箱目录中进行，Windows 无 symlink 权限，输出中的 `copy(symlink 不可用，已复制)` 与基线一致。

### 4. 入口不再直接调用底层写入或读取函数

- 证据：`grep -n "materialize(\|writeLock(\|writeHarnessLock(\|backupView(\|restoreView(\|readHarnessLock(" src/index.ts src/electron/api.ts` 无结果（C5 执行）。
- 服务层不依赖入口：`grep -rn "from '\.\./index\|from '\.\./electron/api\|from '\./index" src/service/` 无结果。
- 辅助函数无重复：`lockEntries`、`hasProjectConfig`、`computeContext`、`harnessTargets` 只在 `src/service/` 中定义。

### 5. 桌面端走查

#### 5a. IPC 层脚本比对（已完成）

- 脚本：`evidence/walkthrough-ipc.mjs`。在临时 HOME 与临时项目中，按固定顺序调用 `dispatch`（29 步），覆盖：场景新建与切换、全局与项目订阅的增删、`sync`（dry-run 与实际运行）、`why`、`listSkills`、harness 新建与 MCP、模型设置、`harnessUse`（dry-run、实际运行、缺场景）、`harnessRestore`（有备份与无记录）、`mcpAdd`（含重复名）、`mcpRemove`（含不存在）、`harnessList`、`mcpList`。随后对临时目录做内容哈希快照（28 个文件）。
- 对比对象：重构前（提交 `ecac092`，在临时目录中构建）与当前构建。
- 结果：`evidence/walk-ecac092.json` 与 `evidence/walk-current.json` 逐字节一致（`diff` 退出码 0），包括每步返回值、配置与锁文件的内容哈希、视图备份目录。归一化：临时目录随机后缀、备份时间戳。
- 局限：这只覆盖 IPC 层（`dispatch`），不覆盖 Electron 渲染层与界面交互。

#### 5b. 界面走查（待用户在本机完成）

- 待执行：`npm run app:dev` 启动后，在界面上做场景切换、订阅增删、harness 切换（dry-run 与实际运行）、harness 恢复、`mcpAdd`、`mcpRemove`，确认界面结果与重构前一致。
- 结果：未通过，走查被阻塞。窗口能打开，但除“初始化”页外，各页面的 IPC 调用都失败，面板不更新。原因推断为桌面端 preload 以 ESM 编译，在沙箱中加载失败（见 `.viberigor/issues.md` 的 I-004）。该问题不在本次重构的范围内，与 IPC 层无关（5a 的脚本在真实用户目录中调用只读接口均返回 ok）。
- I-004 已修复（单独的改动，待提交）：探针脚本（使用应用的 preload 与页面打开窗口）确认 window.api 可用，getState 与 listSkills 返回 ok。修复前的 ESM 写法同样用探针复现，报错为 Cannot use import statement outside a module。
- I-004 已随提交 d9f6049 修复。修复后应用可以启动并显示概览。
- 沙箱走查：`evidence/launch-sandbox.mjs` 在临时用户目录（同时指定 USERPROFILE、HOME、APPDATA、LOCALAPPDATA）中启动应用，并准备 demo 技能与项目目录，不读写真实的 ~/.claude 等目录。
- 走查中发现 I-005：桌面端不识别已安装的 Agent，也不能切换，“当前 Agent”固定显示 workbuddy。重构前后行为一致，不属于本次重构。
- 状态：5b 暂停，尚未得到逐项结果。用户决定先做 Agent 识别（另立任务），之后再用沙箱完成 5b 并勾选 5.2、5.3。

## 变更范围

| 检查点 | 提交 | 内容 |
|---|---|---|
| C0 | 200ee42、d01d5da、ecac092 | 特征测试、CLI 基线补齐、基线文档 |
| C1 | 907038d | 视图同步：`src/service/sync.ts`、`src/service/context.ts` |
| C2 | 1ab6ffe | 订阅增删：`src/service/subscriptions.ts` |
| C3 | 4bd43e5 | harness 切换与恢复：`src/service/harness.ts` |
| C4 | c5983d7 | MCP 定义增删：`src/service/mcp.ts` |
| C5 | 未完成（任务关闭） | 清理检查（未发现需删除的业务代码），本验证记录 |

## 已知范围外问题（未修复，见 `.viberigor/issues.md`）

- I-001：恢复输出的 `forEach(log)` 形态会多输出下标与数组。本次保留并在 `src/index.ts` 标注。
- I-002：`saveConfig` 与 `saveProjectConfig` 的字符串值未做 TOML 转义。
- I-003：`harness.ts` 的 `mergeLock` 保留了过期的 MCP 备份路径。

## 未覆盖的范围

- 桌面端 UI（渲染层）未自动化测试，依赖任务 5.2 的手工走查。
- 两个依赖 symlink 权限的测试在当前 Windows 环境中跳过。

## 关闭（2026-12-11）

用户决定关闭本任务，不再完成 5.2、5.3。

- **原因**：本任务的目标“抽取 CLI 与桌面端重复的业务流程为共享服务层”已被 agent-adapter-sdk 完整覆盖并超出（PR Jin-sjh/skill-registry#2，已合并）。那个变更在本任务 C1 至 C4 的 `src/service/` 基础上让服务层改接 `AgentContext`、补齐其余流程，并让命令行与桌面端都只经 SDK client 调用（ADR-0006）。
- **已交付的部分**：C0 至 C4 的提交（`200ee42`、`d01d5da`、`907038d`、`1ab6ffe`、`4bd43e5`、`c5983d7`）早已在 `main` 上，是 agent-adapter-sdk 的起点；preload 修复 `d9f6049` 也已在 `main` 上。
- **未做的部分如何被覆盖**：
  - 5.2 桌面端走查要证明的“重构后 IPC 行为不变”，由 agent-adapter-sdk 的桌面端三组 IPC 特征测试（未修改即通过）与真实 Electron 启动探针（9/9）覆盖；之后桌面端界面重做又用沙箱走查脚本逐步比对过一次（`archive/2026-12-09-desktop-ui-redesign/`）。
  - 5.3 的验收证据：条件 1 至 4 已在本文前面各节写明；条件 5（桌面端走查）没有单独的记录，以上一条为替代证据。
- **范围外问题**：I-001 至 I-003 仍在 `.viberigor/issues.md`，按 agent-adapter-sdk 的提案由 `registry-foundation` 与 `scene-model` 处理。
