# Design

## Context

- 业务流程的现状与行为细节以 `.viberigor/artifacts/project/architecture/architecture.md` 为准。本设计只补充两个入口之间的差异，这些差异是重构时最容易被破坏的地方。
- 两个入口的差异（均已由代码或特征测试确认）：
  1. **场景切换**：CLI `use <scene>` 切换后立即同步（`src/index.ts` 的 `cmdUse` → `runSync`）；桌面端 `setScene` 只写配置，不同步（`src/electron/api.ts` 的 `setScene`，由 `api-characterization.test.ts` 固定）。
  2. **harness 切换缺场景**：CLI 额外输出 `⚠️ harness X 引用的场景 Y 不存在`；桌面端没有这条提示，但行为相同（都设置 `active_harness`，技能视图保持现状）。
  3. **harness 切换的文字**：CLI 的 dry-run 文字为 `[dry-run] 将切换到场景 X（harness Y）`，桌面端为 `[dry-run] 将切换到场景 X`；CLI 成功后有 CodeBuddy / Claude Code 的生效提示，桌面端没有。
  4. **harness 恢复**：CLI 在“没有备份且目标文件存在”时给出两条不同的提示（`cmdHarnessRestore`），桌面端只给一条。
  5. **恢复输出**：CLI 用 `forEach(log)` 输出恢复结果，会多打印下标与数组（I-001）。基线中已固定为现状。
  6. **错误通道**：CLI 用 `err` 写标准错误，退出码仍为 0。桌面端的错误形态不统一：`sync`、`removeSkill` 等分支返回 `ok: true`，错误放在 `data` 里；`addSkill`、`harnessUse` 等分支返回 `ok: false`；`mcpAdd` 的重复名错误被包成 `{ ok: true, data: { error } }`（`api.ts` 的 `dispatch`）。这些现状都要保持。
  7. **dry-run 与恢复的 summary**：桌面端 `sync` 的 summary 在 dry-run 时带 `（dry-run）`；CLI 的 dry-run 不输出 summary 行。桌面端 `restore` 分支额外写 summary `已从 … 恢复视图`，CLI 没有。
  8. **项目操作的输出顺序**：CLI 的 `remove --project` 先输出 `已从项目场景 … 移除 …`，再同步；`add` 也是先输出再同步。顺序必须保持。
  9. **harness 切换的写入顺序**：先保存配置（切换 `active_scene`），再同步视图，再投影 MCP，最后投影模型。`harness.lock` 损坏只在投影时才报错，此时配置与视图已经改过。这些顺序与状态都要保持。
- 测试基线已就位：`baseline.md`、`baseline-cli/`（20 条命令）、`test/api-characterization.test.ts`（12 个用例）。

## Goals / Non-Goals

**Goals:**

- 把 proposal 列出的流程（视图同步、订阅增删、harness 切换与投影、harness 恢复、MCP 定义增删）的业务逻辑放进一处。
- 两个入口只负责参数解析、输出渲染与 IPC 分派。
- 保持 proposal 验收条件：构建与测试不新增失败；CLI 基线输出逐字节一致；两个入口不再直接调用 `materialize`、`writeLock`、`writeHarnessLock`。
- 每一批改动都是可单独回退的检查点。

**Non-Goals:**

- 不统一场景切换、harness 切换等入口之间的行为差异（上面 1–4 项）。这些差异在服务层以参数或返回字段保留，统一与否由用户另行决定。
- 不修复 I-001、I-002。
- 不改动 `init`（`cmdInit` 与 `initApi`）。它也有重复，但不在 proposal 的范围里，记为后续任务。
- 不改动 harness 的配置增删与场景增删（`harness add/remove/set/set-model/add-mcp/remove-mcp`、`addScene/removeScene`）。它们有重复，但只改配置文件，逻辑简单，本次不动。若决定纳入，需要修改 proposal 的范围。
- 不改动 `src/harness.ts`、`src/materialize.ts`、`src/lock.ts`、`src/resolver.ts` 的公开接口。

## Impact Analysis

- **Direct changes**
  - 新增 `src/service/`：视图同步、场景与订阅、harness、MCP 定义。
  - `src/index.ts`：删除 `runSync`、`syncView`、`cmdUse`、`cmdAdd`、`cmdRemove`、`cmdHarnessUse`、`cmdHarnessRestore`、`cmdMcpAdd`、`cmdMcpRemove` 中的业务逻辑，改为调用服务层并渲染输出。`cmdInit`、`cmdStorePrune`、`cmdList`、`cmdWhy`、`cmdDoctor` 不在范围内。
  - `src/electron/api.ts`：删除 `runSyncApi`、`syncViewApi`、`addSkillApi`、`removeSkillApi`、`harnessUseApi`、`mcpAddApi` 以及 `harnessRestore`、`mcpRemove` 分支中的业务逻辑，改为调用服务层，并映射回原有的返回结构。
- **Upstream / downstream and interfaces**
  - 上游：`src/materialize.ts`、`src/lock.ts`、`src/harness.ts`、`src/resolver.ts`、`src/config.ts`、`src/crypto.ts`，只调用，不改动。
  - 下游：`public/ui.js` 经 IPC 调用 `dispatch`，返回结构不变；CLI 的命令行接口不变。
- **Existing data and state**
  - 写入的文件与格式不变：`config.toml`、`.skills.lock`、`harness.lock`、视图目录、`.mcp.json`、`models.json`、`settings.json`。
  - 备份文件的命名与时机不变（非 dry-run 的视图重建前备份）。

## Decisions

### D1 服务层的形态：纯函数加结构化结果，不在服务层输出

服务层的每个函数执行业务动作（读写配置、物化视图、写锁、写 MCP/模型配置），返回描述结果的数据对象，不调用 `console`，也不抛出面向用户的文字。两个入口各自渲染。

- 理由：两个入口的输出文字不同（D2），而服务层不应该知道文字。返回数据后，CLI 和桌面端都能用同一份结果。
- 备选：服务层直接 `log`，桌面端捕获输出。否决：桌面端要解析控制台输出，而且 `console` 不是它的返回结构。
- 备选：类（`class SkillService`）。否决：状态只有配置与路径，用函数即可；类会引入不必要的生命周期。

### D2 输出文字留在入口，服务层只返回语义数据

每个结果对象携带的是事实（例如 `sceneMissing: true`、`dryRun: true`、`harnessName`），不是现成的句子。CLI 与桌面端分别决定怎么说。

- 理由：D3 中的文字差异只能靠入口自己保留。
- 备选：服务层返回已格式化的字符串，入口原样输出。否决：桌面端和 CLI 的字符串不同，服务层要为两者各写一套。

### D3 行为差异保留在入口，服务层通过字段暴露

- 场景切换：服务层提供 `setActiveScene(scene)`（只写配置）和 `useScene(scene)`（写配置 + 同步）。CLI 的 `use` 调用 `useScene`，桌面端的 `setScene` 调用 `setActiveScene`。
- harness 切换：结果中返回 `sceneMissing` 字段。CLI 据此输出 `⚠️`，桌面端忽略。
- harness 恢复：服务层返回 `restoredFiles`（已恢复的文件与动作文字）和 `restored`（是否恢复过任何文件）。当 `restored` 为假时，服务层再返回 `projectionFiles`（投影记录中的目标路径）。CLI 只在 `restored` 为假时据此输出两条提示之一；部分恢复（只有一份备份）时不输出提示，与现状一致。桌面端输出一种提示。
- 投影记录的判断条件以“投影记录中有文件路径”为准，而不是“目标文件存在”。这与 `cmdHarnessRestore` 的代码一致。

- 理由：统一行为会改变其中一个入口的输出或语义，这超出“行为不变”的范围。把差异显式化，反而便于以后统一时一眼看出要改哪里。
- 备选：统一为 CLI 的行为。否决：会改变桌面端的行为，需要用户决定。

### D4 I-001 的处理：保留现状

CLI 的恢复输出继续呈现 `0 [ … ]` 的形式。实现方式是在 CLI 渲染恢复结果时，显式复现 `forEach(log)` 的参数形态，并在注释里标明它来自 I-001，待该问题单独修复时删除。

- 理由：proposal 的验收条件要求逐字节一致，而 proposal 已经确认。在这次重构里修复 I-001，等于改变了一个已确认的验收条件。
- 备选：在本次修复 I-001，并更新基线。否决：这会让验收条件本身不成立，需要重新确认 proposal。
- **待用户确认**：这条处理方式代码不好看。若用户更愿意放宽验收条件、在本次修复，请告诉我，设计会相应修改。

### D5 写入的顺序与锁的位置不变

服务层保持现有的顺序：先写配置，再备份视图，再物化，再写锁。锁仍由服务层写入（与现在的 `runSync` 和 `runSyncApi` 一样）。

- 理由：顺序变化会改变故障时的状态，这是本次重构最难验证的一点，不应改动。

### D6 同步的单一实现

`runSync`（CLI）与 `runSyncApi`（桌面端）合并为 `service/sync.ts` 的 `syncScene(opts, ctx)`：

- `opts`：`{ prune, dryRun, globalOnly?, projectOnly?, restore? }`。
- `ctx`：`{ root?: string }`，项目根由调用方显式传入。CLI 传 `findProjectRoot()` 的结果（对应 `runSync` 中的 `findProjectRoot()`），桌面端传 IPC 参数里的 `root`（对应 `runSyncApi(opts, root)`）。服务层不自己从 cwd 推断项目根，否则两个入口的项目解析会混在一起。
- 项目配置的加载条件两边不同：CLI 在 `runSync` 里只要 `root` 存在就加载 `projectCfg`，桌面端由 `computeContext` 在 `hasProjectConfig(root)` 为真时加载。服务层统一为“`root` 存在且 `hasProjectConfig(root)` 为真才加载”，C1 检查点要确认这对两个入口的输出等价。

它返回 `{ logs, warnings, errors, summary }`：

- `logs`：与 CLI 现在的输出行一致的文字（如 `已备份全局视图 -> <path>`、物化动作）。CLI 逐行 `console.log`；桌面端放进 `logs` 数组。
- `warnings`、`errors`：原始文字。CLI 渲染时加 `⚠️` 前缀或走 `err`；桌面端原样放进数组。
- `summary`：`✓ 已同步场景 …` 的数据（场景名、全局数量、项目数量、是否 dry-run）。CLI 与桌面端的 summary 文字不同，由入口渲染。映射规则：CLI 在 dry-run 时不输出 summary 行；桌面端 dry-run 时 summary 带 `（dry-run）`；桌面端的 restore 分支额外输出 `已从 … 恢复视图`，CLI 不输出。这些规则由入口的渲染函数负责，服务层只返回数据。

### D7 保留的顺序与错误时机

以下是必须保持的顺序与状态，服务层不得改变：

- 视图链路：配置保存 → 备份视图 → 物化 → 写锁（D5）。
- harness 切换：配置保存 → 视图同步 → MCP 投影 → 模型投影（`cmdHarnessUse` 与 `harnessUseApi`）。
- `harness.lock` 损坏：`projectMcp` 与 `projectModel` 在改动任何文件之前读锁并报错。服务层要保留这个时机，即在写 MCP 或模型配置前读锁，而不是在开始 harness 切换前统一读。
- `mcpAdd` 重复名：返回结构保持 `{ ok: true, data: { error } }`（现状）。C0 把它固定为特征测试，不“修正”。

### D8 辅助函数归属与依赖方向

`lockEntries`、`harnessTargets`、`hasProjectConfig`、`computeContext` 在两个入口各有一份（`index.ts` 的 `lockEntries`、`harnessTargets`、`hasProjectConfig`，`api.ts` 的同名函数与 `computeContext`）。它们全部移入 `src/service/`，并且：

- `src/service/` 不得 import `src/index.ts` 或 `src/electron/api.ts`，两个入口只能 import 服务层。这样才不会产生循环依赖。
- `src/service/` 之间允许互相 import，但要保持单向：`sync` 不依赖订阅或 harness 模块。

## Compatibility

- 对外契约不变（proposal 的验收条件 1–5）。
- 桌面端 `dispatch` 的方法名与返回结构不变。每个分支都有一个映射层，把服务层结果转成原来的结构。
- CLI 的参数解析、命令名、帮助文字不变。
- 无数据迁移，无兼容窗口。

## Regression Scope

**必须重跑：**

- `npm run build`、`npm test`。
- `bash .viberigor/artifacts/project/context/baseline-cli/capture.sh <目录>`，与 `baseline-cli/out/` 逐个文件比对。
- 桌面端手工走查：场景切换（`setScene`）、添加与移除订阅（`addSkill`、`removeSkill`）、`sync`、`harnessUse`（dry-run 与实际运行）、`harnessRestore`、`mcpAdd`、`mcpRemove`。

**前置特征测试补齐**（检查点 C0，在任何代码改动之前完成）：

- 桌面端：`harnessUse` 的 dry-run 与实际运行、缺场景的情况、`harnessRestore` 的三种分支（有备份、没有备份、没有投影记录）、`mcpAdd` 的重复名报错、`mcpRemove`、项目订阅的增删（需要 `.skills.toml`）。
- CLI 基线：补充 `harness use` 缺场景、`harness restore` 无备份、`remove --project`、`add --project`、`mcp remove`。补充后要重新采集基线，并确认新增条目在改代码前后输出一致。

## Rollback

- 每个检查点一次提交。回退即 `git revert <检查点提交>`，顺序与提交相反。
- 本次改动不改变任何文件格式，也不写入新的状态，回退不需要数据恢复。
- 回退后用 `baseline-cli/capture.sh` 重新采集，确认与基线一致。
- 运行时生成的备份（`*.bak.*`）不属于本次改动的产物，回退时不需要处理。

## Checkpoints

| 检查点 | 内容 | 停下确认时的检查 |
|---|---|---|
| C0 | 补齐特征测试与 CLI 基线条目（见 Regression Scope） | 新增的基线条目在当前代码上可重复得到一致结果；`npm test` 通过 |
| C1 | 提取 `service/sync.ts`，`runSync` 与 `runSyncApi` 改为调用它；`use` 与 `setScene` 的入口仍保持原行为 | 基线 20+ 条目逐字节一致；`api-characterization` 通过 |
| C2 | 提取订阅增删（`add`、`remove`、`addSkill`、`removeSkill`，包括项目级） | 同上，并确认 `removeSkill` 的项目路径 |
| C3 | 提取 harness 切换、投影与恢复（`harness use`、`harness restore`、`harnessUse`、`harnessRestore`） | 同上；D3 的四处差异仍然存在 |
| C4 | 提取 MCP 定义增删（`mcp add`、`mcp remove`、`mcpAdd`、`mcpRemove`） | 同上 |
| C5 | 删除两个入口中已经无用的业务代码；`grep` 核对验收条件 4；桌面端手工走查 | 验收条件 1–5 全部满足，verification.md 记录证据 |

每个检查点结束后停下，给用户看：改动的文件、基线比对结果、测试结果。用户确认后再进入下一个检查点。

## Risks / Trade-offs

- **[服务层写入顺序变化导致状态不一致]** → 保持 D5 的顺序；C1 起每个检查点都做备份与锁文件的内容比对。
- **[输出文字在某个分支漏掉]** → 基线在 C0 补齐，每个检查点用 `diff` 逐个文件比对。
- **[两个入口的差异被误统一]** → D3 把差异显式化为字段；C3 的停下检查要求确认四处差异仍然存在。
- **[I-001 的复现代码被误删]** → D4 的注释标明来源；`grep -rn "I-001" src/` 能找到它。
- **[symlink 不可用的环境与有权限的环境行为不同]** → 基线只在当前环境采集（复制模式）。在有权限的环境重跑前，先重新采集基线（见 rules/project.md）。
- **[桌面端的手工走查无法自动化]** → C5 的走查由用户在本机执行，结果记入 verification.md。在此之前，C5 不能标记为完成。

## Open Questions

已由用户决定（2026-12-08），以下处理已写入设计与 proposal：

1. **I-001**：保留现状，按 D4 显式复现 `0 [ … ]` 输出，代码注释标明来源，待 I-001 单独修复时删除。
2. **范围**：harness 与场景的配置增删不纳入本次，保持 Non-Goals 所列。
3. **验收条件 4**：grep 覆盖 `materialize`、`writeLock`、`writeHarnessLock`、`backupView`、`restoreView`、`readHarnessLock`，proposal 已据此修订。
4. **C5 桌面端走查**：由用户在本机完成，结果记入 verification.md。在此之前 C5 不标记为完成。
