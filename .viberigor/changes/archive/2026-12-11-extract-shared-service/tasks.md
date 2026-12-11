# Tasks

本文件是唯一的计划与任务状态。每个检查点（C0–C5）结束后停下，给用户看改动文件、基线比对结果和测试结果，用户确认后再进入下一组。每个任务完成后单独提交（提交约定见 engineering.md）。

## 0. 特征测试与基线补齐（检查点 C0）

- [x] 0.1 补充桌面端特征测试：`harnessUse` 的 dry-run 与实际运行、缺场景；`harnessRestore` 的三种分支（有备份、无备份、无投影记录）；`mcpAdd` 重复名（固定 `{ ok: true, data: { error } }`）；`mcpRemove`；项目订阅的增删（需要 `.skills.toml`）；`sync` dry-run 的 summary 行为。
  - Files: `test/api-characterization.test.ts`（或同目录新增文件）
  - Steps: 针对当前代码写断言，逐个运行确认通过（先确认在现有代码上通过，再作为基线）。
  - Verify: `npx vitest run test/api-characterization.test.ts` 全部通过。
- [x] 0.2 补充 CLI 基线条目：`harness use` 缺场景、`harness restore` 无备份、`add --project`、`remove --project`、`mcp remove`。
  - Files: `.viberigor/artifacts/project/context/baseline-cli/capture.sh`，`baseline-cli/out/`
  - Steps: 增加条目；在同一台机器上重新采集两次，确认输出一致。
  - Verify: 两次采集结果 `diff -r` 无差异。
  - Depends on: 0.1
- [x] 0.3 更新 `baseline.md`：记录新增条目与采集结果。
  - Files: `.viberigor/artifacts/project/context/baseline.md`
  - Verify: `npm run build` 与 `npm test` 结果与之前一致（无新增失败）。
  - Depends on: 0.2

## 1. 视图同步服务（检查点 C1）

- [x] 1.1 新增 `src/service/sync.ts`：`syncScene(opts, ctx)`，按 design 的 D5–D8 实现（显式项目根、写入顺序、summary 数据）。同时把 `lockEntries`、`hasProjectConfig`、`computeContext` 移入 `src/service/`。
  - Files: `src/service/sync.ts`、`src/service/context.ts`
  - Steps: 先写服务函数，再改调用方（1.2）。服务层不得 import `src/index.ts` 或 `src/electron/api.ts`。
  - Verify: `npm run build` 通过。
- [x] 1.2 `src/index.ts` 的 `runSync` 与 `src/electron/api.ts` 的 `runSyncApi` 改为调用 `syncScene`，并由各自渲染输出（D6 的映射规则）。
  - Files: `src/index.ts`、`src/electron/api.ts`
  - Steps: 保持 `use`、`sync`、`harness use` 中同步部分的输出与顺序。
  - Verify: `npm run build`；`npm test`；基线 `capture.sh` 输出与 `out/` 逐个文件 `diff` 无差异。
  - Depends on: 1.1, 0.3

## 2. 订阅增删（检查点 C2）

- [x] 2.1 新增 `src/service/subscriptions.ts`：`setActiveScene`（只写配置）、`useScene`（写配置 + 同步）、`addGlobal`、`removeGlobal`、`addProject`、`removeProject`。
  - Files: `src/service/subscriptions.ts`
  - Verify: `npm run build` 通过。
  - Depends on: 1.2
- [x] 2.2 CLI 的 `cmdUse`、`cmdAdd`、`cmdRemove` 与桌面端的 `setScene`、`addSkillApi`、`removeSkillApi` 改为调用服务层。保持 D3 的差异（`setScene` 不同步）与 D7/第 8 条的输出顺序。
  - Files: `src/index.ts`、`src/electron/api.ts`
  - Verify: `npm test`；基线 `capture.sh` 与 `out/` 逐个文件比对无差异。
  - Depends on: 2.1

## 3. harness 切换与恢复（检查点 C3）

- [x] 3.1 新增 `src/service/harness.ts`：`useHarness(name, { dryRun, root })` 返回步骤结果（含 `sceneMissing`）；`restoreHarness(name)` 返回 `restoredFiles`、`restored`、`projectionFiles`。保持 D7 的顺序与锁损坏的报错时机。
  - Files: `src/service/harness.ts`
  - Verify: `npm run build` 通过。
  - Depends on: 2.2
- [x] 3.2 CLI 的 `cmdHarnessUse`、`cmdHarnessRestore` 与桌面端的 `harnessUseApi`、`harnessRestore` 改为调用服务层，按 D3 渲染（缺场景提示只在 CLI；恢复提示只在 CLI 且 `restored` 为假时；I-001 的 `0 [ … ]` 形式按 D4 显式复现并注释标明来源）。
  - Files: `src/index.ts`、`src/electron/api.ts`
  - Verify: `npm test`；基线 `capture.sh` 与 `out/` 逐个文件比对无差异；`grep -rn "I-001" src/` 能找到复现处。
  - Depends on: 3.1

## 4. MCP 定义增删（检查点 C4）

- [x] 4.1 新增 `src/service/mcp.ts`：`addDefinition(def)`、`removeDefinition(name)`。
  - Files: `src/service/mcp.ts`
  - Verify: `npm run build` 通过。
  - Depends on: 3.2
- [x] 4.2 CLI 的 `cmdMcpAdd`、`cmdMcpRemove` 与桌面端的 `mcpAddApi`、`mcpRemove` 改为调用服务层；`mcpAdd` 重复名保持 `{ ok: true, data: { error } }`。
  - Files: `src/index.ts`、`src/electron/api.ts`
  - Verify: `npm test`；基线 `capture.sh` 与 `out/` 逐个文件比对无差异。
  - Depends on: 4.1

## 5. 收口（检查点 C5）

- [x] 5.1 删除两个入口中已无用的业务代码与 helper；核对验收条件 4：在 `src/index.ts` 与 `src/electron/api.ts` 中 `grep -n "materialize(\|writeLock(\|writeHarnessLock(\|backupView(\|restoreView(\|readHarnessLock("` 应无结果（`src/service/` 内允许）。
  - Files: `src/index.ts`、`src/electron/api.ts`
  - Verify: 上述 grep 结果为空；`npm run build`；`npm test`。
  - Depends on: 4.2
- [ ] 5.2 （未完成，随任务关闭：见 verification.md 的“关闭”一节）桌面端手工走查（由用户在本机执行）：场景切换、订阅增删、`sync`、`harnessUse`（dry-run 与实际运行）、`harnessRestore`、`mcpAdd`、`mcpRemove`，结果与重构前一致。
  - Files: `.viberigor/changes/extract-shared-service/verification.md`
  - Verify: 用户确认结果，记入 verification.md。
  - Depends on: 5.1
- [ ] 5.3 （未完成，随任务关闭：见 verification.md 的“关闭”一节）写 `verification.md`：验收条件 1–5 逐条对应的证据（构建输出、测试结果、基线 diff、grep 结果、走查记录）。
  - Files: `.viberigor/changes/extract-shared-service/verification.md`
  - Verify: 五条验收条件都有证据，未覆盖的范围写明。
  - Depends on: 5.2
