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
| 2.1 | `npx vitest run scenes-toml` | 23 passed | 先对空导出的桩运行，22 条失败（其余 1 条为桩也满足的约束）后实现 |
| 2.2 | `npx vitest run config`；`npm run build` 后 `capture.sh`、`capture-agents.sh` 与 `out/`、`out-agents/` 做 `diff -r` | 6 passed；两份基线无差异 | 新增 3 条中 2 条（含 `\` 与 `"` 的名字读回）改前失败；“普通名字输出逐字节相同”是约束型测试，改前即通过，未见失败 |
| 2.3 | `npx vitest run registry resolver` | 14 passed | `getSkill` 的 1.9.0/1.10.0 测试改前失败。`pickBest` 早已用 `cmpVer`，对应测试改前即通过，未见失败，`src/resolver.ts` 未改 |
| 2.4 | `npx vitest run scenes-store`；`npx vitest run registry-sources` | 13 passed；13 passed | 测试与实现同时写成，未先见失败（违反先写测试的顺序，如实记录）。写锁抽为 `src/fslock.ts`，来源索引改用它，错误码与提示不变 |
| 2.5 | `npx vitest run scenes-load config` | 15 passed | 测试与实现同时写成，未先见失败。读取放在只读的 `agent-config.ts`、写入在 `load.ts`（见 2.6 备注）；`config.ts` 增加可选的 `tier_preset`，未设置时不写出，旧输出不变 |
| 2.6 | `npx vitest run`；`npm run build` 后两份基线 `diff -r`；`walkthrough.mjs` | 首次 1 条失败、741 passed、2 skipped；基线无差异；走查 10 步通过 | 失败的是静态守卫“`store orphans` 的调用链不含删除或改名”：统一入口与写锁、写入同在一个模块，导入链带进了 `renameSync`。按读写拆分为 `scenes/workbench.ts`、`scenes/agent-config.ts`（只读）与 `store.ts`、`load.ts`（写入）后守卫通过。`health`、`orphans`、`inventory`、`lifecycle` 经 `context.readConfig` 读取，已随之改经入口，无需逐个改；`settings` 改用只改设置项的写入；schema 2 文件上的旧形状写入被拒绝（C3 起由场景命令负责） |
| 2.7 | `npx vitest run harness-lock-v2 harness-lock-merge harness harness-digest api-harness-characterization lock backups` | 22 passed（harness-lock-v2 与 harness-digest）；其余全部通过 | 测试在实现之后写成，未先见失败。`harness-digest` 一条断言按新模型改：原“schema 仍为 1”是 registry-foundation 的约束，现为 `2`，摘要按目标记录读取。旧读取方经 `legacyHarnessLock` 得到同样的字段；保留清理改为保护全部目标记录的备份；备份扫描读取全部目标 |
| 2.8 | `npx vitest run scenes-effective resolver` | 19 passed | 测试与实现同时写成，未先见失败。`src/resolver.ts` 无需改：新路径在 `scenes/effective.ts` 中以 `emptyMeansAll: false` 调用 `resolveSubscriptions`，旧路径不变 |
| C1 检查点 | `npx tsc --noEmit`；`npm run build`；`npx vitest run`；两份基线 `diff -r`；`walkthrough.mjs` | 类型检查与构建通过；首次 1 条失败、762 passed、2 skipped，修正后 67 个文件 763 passed、2 skipped；基线无差异；走查 10 步通过 | 失败的是 `health-check` 中按行读取 `harness.lock` 顶层 `mcp_file`、`model_file` 的测试辅助函数（2.7 的 Verify 未包含该文件）。格式改为按目标分条是本组的预期变化，辅助函数改用 `readHarnessLock`，断言不变，并在测试中注明原因 |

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
