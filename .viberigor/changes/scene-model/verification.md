# 验证记录：scene-model

任务起点提交：`8f4a285`

## 任务验证

每个任务完成时追加一行。只有这里有通过记录的任务才能在 `tasks.md` 里打勾。

| 任务 | 运行的命令或检查 | 结果 | 备注 |
|---|---|---|---|
| 1.1 | `npx vitest run scene-legacy-fixtures` | 14 passed | 夹具改为用代码构造（`test/fixtures/scene-legacy/build.ts`）：`harness.lock` 与投影文件记录绝对路径，不能存成静态文件。旧配置用改动前的 `saveConfig` 写出，投影经命令行 `harness use` 产生。12 个夹具，覆盖规则见同目录 README.md |
| 1.2 | `npx vitest run scene-legacy-snapshot` | 12 passed，写入 12 份快照 | 快照路径中的沙箱主目录已替换为 `<HOME>`（核对快照中没有 `sl-`、`Temp`）。发现一处现有行为不一致，见下方“C0 观察” |
| 1.3 | `npx vitest run legacy-output` | 37 passed | 补入 `out/` 13 条（02、03、04、07、12–16、18、20、21、28）与三 Agent 各 4 条（02、03、06、07）；每组注明由哪个检查点改变。三 Agent 的 08（`init`）没有补入：`legacy()` 把 `init` 映射为 `import`，08 需要的是原始 `init`，它的输出不受本变更影响 |
| 1.4 | 对照 `test/api-harness-characterization.test.ts` 与 `test/api-characterization.test.ts` 逐条核对 | 清单见下方 | 只写记录 |
| C0 检查点 | `npm run build`；`npx vitest run` | 构建通过；62 个文件、692 passed、2 skipped（推断为 `materialize.test.ts` 中两条按 `CAN_SYMLINK` 跳过的符号链接用例，本机无创建符号链接权限；与本组无关） | 本组未改 `src/`，按项目规则不跑 `capture.sh`、`capture-agents.sh` 与 walkthrough |

### C0 观察

- `active-missing` 夹具：`active_scene` 指向不存在的场景时，旧解析的全局生效集合是全部技能（空订阅、宽松模式），但 `store orphans` 把 demo-beta、demo-gamma 列为孤立版本（`findOrphans` 只看存在的场景）。迁移按 D3 第 2 步以该名新建场景并展开后，生效集合不变，但这两个版本将不再是孤立版本。任务 3.2 的核对以生效集合与投影为准；任务 7.1 对比孤立版本结论时，这一夹具的差异属于修正旧的不一致，届时在此写明。

### 1.4 桌面端特征测试中将按新模型修改的断言

`test/api-harness-characterization.test.ts`（以下为推断，实际改动在任务 7.4 按实现结果逐条确认）：

| 行 | 断言 | 原因 |
|---|---|---|
| 103–107 | `harnessSetScene` 成功，`harnessList` 中 dev 的 `scene` 为 `work` | harness 并入场景后没有“绑定的场景”：`setScene` 返回 `deprecated`，`list` 的 `scene` 字段为场景自身（D12） |
| 124 | dry-run 第一步为“将切换到场景 work” | `harness use dev` 激活的是场景 dev，文案中的场景名变为 dev |
| 134 | 实际运行第一步为“已切换到场景 work（harness dev）” | 同上 |
| 157–165 | harness orphan 引用不存在的场景时只记 `active_harness`、当前场景不变，文案为“已切换到场景 no-such-scene（harness orphan）” | `harnessAdd orphan` 新建场景 orphan，`harnessUse orphan` 激活它：当前场景变为 orphan，`activeHarness` 由当前场景导出（D12） |

可能受影响、预期不改的断言：84–86（重复添加的错误文案，IPC 封装可保留原文）、114–115、140–154（恢复文案）、169–171。

`test/api-characterization.test.ts`：全部断言不在清单内，验收 11 要求不修改即通过。需关注：第 140 行 `listSkills` 的“已订阅”标记、第 148 行 `storePrune`，二者在旧代码中受“宽松模式空订阅 = 全部”影响；若任务 7.4 中无法不改通过，按停止条件停下确认。

## 规格一致性

## 回归验证

| 类别 | 命令 | 结果 | 新增失败 | 历史遗留 |
|---|---|---|---|---|

## 审查

| 意见 | 来源 | 处理 |
|---|---|---|

## QA

## 验收条件

| 验收条件 | 证据（测试名、命令输出或可观察结果） | 结论 |
|---|---|---|

## 未覆盖的范围

## 交付

| 步骤 | 状态 | 链接或说明 |
|---|---|---|
| 正式规格已同步 | | |
| PR | | |
| 合并 | | |
