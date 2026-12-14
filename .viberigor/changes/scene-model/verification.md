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
| 3.1 | `npx vitest run scenes-migrate-plan` | 19 passed | 先对桩运行 19 条全部失败后实现。读取与计算放在只读的 `scenes/migrate.ts`（读命令在内存里使用迁移结果，`store orphans` 的静态守卫要求调用链里没有删除与改名）；写入在 3.3 的 `scenes/migrate-apply.ts`。实现中两处修正：首次迁移不预置 `general`（否则第一个 Agent 的 `general` 被当成已有共享定义而写成覆盖）；`agents.toml` 的损坏样例改为 `agents = [`（`smol-toml` 接受 `[[agents]` 这种写法） |
| 3.2 | `npx vitest run scenes-migrate-verify scene-legacy-snapshot` | 16 passed；12 passed | 先对桩运行 16 条全部失败。12 个夹具迁移后的全局集合、项目集合、目标文件 MCP 条目与模型都与 1.2 的快照相同；四种人为改坏的计划（共享技能、MCP 定义、模型覆盖、当前场景改名）各报出对应差异并被阻塞。快照计算从测试文件移到 `test/fixtures/scene-legacy/snapshot.ts` 供两处共用，快照内容不变；`harness.ts` 导出 `toMcpServerEntry` |
| 3.3 | `npx vitest run scenes-migrate-apply scenes-store registry-sources` | 9 passed；14 passed；13 passed | 先对桩运行 9 条全部失败。在第 1 至第 N−1 次文件操作（到提交为止）逐一注入失败，配置目录逐字节复原；子进程在提交前退出后按日志复原。子进程测试暴露出：被杀的进程留下 `workbench.lock`，要等 10 分钟才能接管。为此 `src/fslock.ts` 在锁文件里记录“主机名 进程号”，本机持有进程已不存在时立即接管（`scenes-store` 新增 1 条，覆盖进程已退出、仍在运行、其他主机三种情况；来源索引的锁同样受益）。与 design 的出入：提交后迁移日志不是删除，而是改名为迁移记录 `workbench.migration.<时间戳>.json`，供 `--rollback` 使用。恢复时若没有 pending，用共享文件的备份区分“已提交”与“增量迁移在写 pending 前中断” |
| 3.4 | `npx vitest run scenes-migrate-trigger` | 46 passed | 先对桩运行 44 条失败（另 2 条“不碰场景模型”的用例对空桩也成立，未见失败）。范围说明：本任务实现触发表与入口 `service/migration.ts` 的 `migrationGate`（读：内存视图加提示；改场景模型：先在内存结果上校验再迁移；不碰场景模型：不迁移；`SKILLS_NO_MIGRATE`；启动先做崩溃恢复），在服务层逐类验证。现有命令在 C3–C6 改用新模型时逐个接入：现在接入会让迁移后的旧写入命令因 schema 2 失败，违反“中间检查点保持全绿”，也与 C0 记录的“各基线条目在 C3、C4、C6 才改变”不符。入口没有放进 `service/context.ts`，因为它在只读命令的静态守卫范围内 |
| 3.5 | `npx vitest run scenes-migrate-cli` | 8 passed | 先对桩运行 8 条全部失败。`migrate` 预览零写入、`--apply`、`--skip-agent`、`--rename`、阻塞时退出码 0 且原因写到标准错误；`--rollback` 预览零写入，`--apply` 后配置与投影记录逐字节复原、新建的配置删除、`workbench.toml` 改名保留、视图与投影文件不变；“迁移 → 新模型下改动 → 回退”路径。同时修正 `needsMigration`：已记入 `skipped_agents` 的 Agent 不再算“需要迁移”。帮助增加一行 `migrate`（基线第 30 条因此多一行，见 C2 检查点） |
| C2 检查点 | `npx tsc --noEmit`；`npm run build`；`npx vitest run`；两份基线 `diff -r`；`walkthrough.mjs` | 首次 3 条失败，修正后一次全量出现 1 条偶发失败；最终 72 个文件 862 passed、2 skipped；`out-agents/` 无差异；`out/` 只有第 30 条（无参帮助）多一行 `migrate`；走查 10 步通过 | 首次失败：`render/migrate.ts` 直接引用服务层类型（静态守卫要求命令行只经 SDK 入口，改为从 `sdk/index.js` 引用）；`sdk-client` 固定了分组清单，按新增的 `migrate` 分组更新并注明。偶发失败：`registry-sources`“两个进程并发各写 15 条”在全量中失败一次，单独连跑 3 次与再跑全量均通过，未取得失败时的错误输出。推测与 3.3 的锁改动有关（等待者现在会打开锁文件读持有者，Windows 上持有者此时删除锁可能报 EPERM/EBUSY，持有者的写入随之失败）；释放锁改为带重试的删除后，`registry-sources` 与 `scenes-store` 连跑 5 轮均通过。原因未证实。基线 `out/30-help-noargs.txt` 未改，是否按新帮助重新冻结待用户决定 |
| C2 基线重新冻结 | 用户确认后，用 C2 检查点采集的结果覆盖 `baseline-cli/out/30-help-noargs.txt`；`npx vitest run legacy-output` | 只多一行 `migrate`；37 passed | `legacy-output` 用的是 `test/` 下自己的旧基线副本，不受影响 |
| C3 计划调整 | — | — | 开始 C3 时发现：`use`、`add`、`remove` 一旦触发自动迁移，旧路径的 `harness`、`mcp add`、桌面端建场景在 schema 2 上会失败（要到 C4、C6 才改写），中间检查点无法保持全绿。用户选择“自动迁移推迟到 C6 打开”：C3–C5 只在共享场景文件已存在时走新模型（此时新检测到的 Agent 仍增量纳入）；没有共享文件时旧命令照旧，新命令与新选项校验后返回 `migration-required`。已写入 design.md 与 tasks.md（新增任务 7.8）。连带结果：C0 记为“C3 改变”的基线条目（01、02、05、26、29、03、04、07）改到 C6；旧路径的 `add` 在未迁移时仍不校验技能是否存在，这个缺口在 7.8 打开自动迁移后消失。`MIGRATION_NOTICE` 去掉“执行会改变场景的命令时也会自动迁移”，7.8 恢复 |
| 4.1 | `npx vitest run scene-commands` | 13 passed | 违反先写测试的步骤：实现先于测试写成，这 13 条测试没有见过失败；中途 1 条失败为测试本身的错误前提（以为旧路径 `use` 能在已迁移配置上运行），删去该步。另在 `scenes-migrate-trigger` 加 1 条：没有共享场景文件时写入命令校验后返回 `migration-required`、零写入，已有共享文件时增量纳入新 Agent。`scene list/show/add/remove/rename/set-model/add-mcp/remove-mcp`；`--override` 只改本 Agent 的覆盖；`rename` 改写当前场景、覆盖、已登记项目的固定与追加键、harness 别名 |
| 4.2 | `npx vitest run workbench-targets` | 6 passed | 先对桩运行 6 条全部失败。显式 Agent（`--agent` 或 `SKILLS_AGENT`）只作用于它；否则为检测到的 Agent（内置顺序），被 `--skip-agent` 排除的列入 `skipped`；都没检测到时用 workbuddy；单个 Agent 抛错收为该组的 `error`，不影响其余 |
| 4.3 | `npm test -- materialize materialize-text-branches` | 16 passed、2 skipped（symlink 不可用，与此前相同） | 新增 4 条，对桩运行时 2 条失败；另 2 条（空记录不删、`--prune` 照旧）守护原有行为，桩上即通过 |
| 4.4 | `npm test -- scene-use materialize` | 33 passed、2 skipped | 先对桩运行 16 条中 14 条失败，通过的 2 条守护原有行为（未迁移时旧路径、`sync` 不投影）。实现中发现：迁移把空的 `general` 展开为全部技能（D3），测试前提改为另建只含 demo-alpha 的场景。`computeContext` 对 schema 2 配置改用 `resolveSceneContext`（空订阅表示什么都没有，项目固定时按固定场景解析）；“空场景什么都不含”一条是改完后补的，没有单独见过它失败。MCP 经现有 `projectMcp` 投影到用户级文件；场景只有档位没有具体模型时给出“暂未投影”提示、不改模型字段（档位换算在 5.5） |
| 4.5 | `npx vitest run scene-scope` | 12 passed | 先对桩运行 12 条中 11 条失败，通过的 1 条（未固定时只有追加）守护原有行为。`--scope project` 写 `scene`、创建 `.skills.toml`、登记项目、只同步项目视图、MCP 写项目级文件；`--unpin` 删除固定并按锁收窄项目视图，不做投影（规格没有规定取消固定时撤回项目级 MCP，保持不动）；SDK `projects` 分组，`sdk-client` 的分组清单随之更新 |
| 4.6 | `npm test -- scene-add-remove` | 13 passed | 先对桩运行 13 条中 12 条失败，通过的 1 条（不删除视图条目）在桩上不写任何东西因而必然通过。技能存在性按“任一目标 Agent 的注册表有满足范围的版本”判断；`--project` 且项目已固定时缺省场景为固定场景；`--override` 需要显式 Agent |
| C3 检查点 | `npx tsc --noEmit`；`npm run build`；`npx vitest run`；两份基线 `diff -r`；`walkthrough.mjs` | 全量 77 个文件 927 passed、2 skipped、1 failed；失败的 `api-agents`“非规范名被拒绝”耗时 30134ms 超出 30 秒限时，单独重跑该文件 12 passed；`out/` 与 `out-agents/` 均无差异；走查 10 步通过 | 失败判为负载下超时（本文件未改动），未在全量中复现确认。基线不变符合计划调整：基线不运行 `migrate --apply`，全部走旧路径 |
| 5.1 | `npm test -- projection-target harness harness-lock-v2`（另跑 `scene-use`、`scene-scope`） | 104 passed | 先对桩运行 10 条中 7 条失败；通过的 3 条（什么都不写、dry-run 不写、无模型不改模型）在桩上不写任何东西因而必然通过。新增 `projection/target.ts`（按文件分组、一次读改写、一次备份、按文件的受管记录与备份链）与 `projection/json.ts`；同名手写 server 跳过并告警，`use --adopt` 接管；目标文件无法解析时报错不覆盖（旧的 `projectMcp` 会按空对象重建，旧路径未改）。`use` 改用新投影，结果里的 `mcp`、`model` 两项合为按文件的 `projection` 列表 |
| 5.2 | `npm test -- mcp-library` | 10 passed | 先对桩运行 10 条全部失败。共享场景文件存在时定义库在 `workbench.toml`；`--server-name`；`mcp edit` 只改给出字段（未迁移时 `migration-required`）；`--env` 可重复、单个不切分并提示，新规则对旧路径同样生效（基线不含 `--env`）；`mcp remove` 被场景或覆盖引用时拒绝并列出，`--force` 一并移除引用。帮助文字未加 `edit`（帮助在基线中，留到 7.6 与 7.7 一起改） |
| 5.3 | `npm test -- projection-codex-toml` | 18 passed | 先对桩运行 18 条中 17 条失败，通过的 1 条（无法解析时拒绝）因桩一律返回失败而通过。夹具 7 个文件加若干内联样本，覆盖 D8 列出的全部写法；文本级与语义级校验各有一个失败用例。文本级比较只忽略文件末尾的换行。没有遇到无法安全处理又不能拒绝的写法，未触发停止条件 |
| 5.4 | `npm test -- projection-codex adapter-evidence profiles-snapshot` | 43 passed | 先对桩运行 9 条中 8 条失败，通过的 1 条（旧 harness 投影不写 TOML）守护的是改动后才可能出现的风险。codex 适配描述改为 `writer: 'toml'`、`shape: 'codex-toml'`；旧的 `projectMcp`、`projectModel` 遇到 TOML 目标直接跳过并提示（否则会把 JSON 写进 config.toml）。`adapter-evidence` 中“writer 为 none”的断言与 profile 快照按本任务改为新值（快照差异只有 codex 的两个字段）。实现中 1 条测试前提有误：内联写法的同名条目不接管时正确地被跳过，改为加 `--adopt` 才触发 projection-unsafe |
| 5.5 | `npm test -- model-tiers` | 12 passed | 先对桩运行 12 条中 11 条失败，通过的 1 条（覆盖模型名优先）由 5.1 的投影已能处理。用户预设按档位覆盖同名内置预设（设计只写“同名覆盖内置”，按档位合并是本任务的取舍）。换算放在 `service/subscriptions.ts` 的投影调用处，没有放进任务所列的 `projection/target.ts` |
| 5.6 | `npm test -- backups-scan backups-retention health-check harness-digest`（另跑 `static-guards`）；`walkthrough.mjs` 见 C4 检查点 | 69 passed | 新增 8 条，先运行 5 条失败。通过的 3 条：保留清理在 C1 已按全部目标保护；“只报告被手改的文件”因旧读法恰好取最近的 MCP 目标而通过；“只改定义不报”与“doctor 不迁移”为守护。备份扫描按路径去重；摘要按目标逐条、TOML 可算；迁移状态检查加残留（错误）、被排除的 Agent（警告）、共享文件无法解析（错误）。**“存在未迁移的旧配置”警告推迟到 7.8**：此前未迁移是正常状态，且基线的 doctor 输出须不变（已写入 tasks.md 7.8） |
| C4 检查点 | `npx tsc --noEmit`；`npm run build`；`npx vitest run`；两份基线 `diff -r`；`walkthrough.mjs` | 首次全量 4 条失败；修正后 82 个文件 996 passed、2 skipped；`out/` 与 `out-agents/` 均无差异；走查 10 步通过、退出码 0 | 首次失败：`harness`、`harness-text-branches`、`profiles` 中 4 条测试拿 codex 当“没有 MCP 与模型投影的 Agent”的例子，5.4 后不再成立，改用 gemini（同样没有这两项）；`harness-text-branches` 的快照只改了两行里的 Agent 名，手工改，没有整体重新生成 |
| 6.1 | `npm test -- scene-capture` | 8 passed | 先对桩运行 8 条中 7 条失败。通过的 1 条（回到同一 Agent 投影不接管）在桩上不抓取、文件自然不变，只是守护。纯计算在 `scenes/capture.ts`（读 MCP 与模型、反推档位、并入定义库，改名规则与迁移第 6 步相同，复用导出的 `mcpContent`），写入流程在 `service/scenes.ts` 的 `sceneCapture`。`sceneWrite` 增加门控选项，使 `scene capture --apply` 被识别为写入命令（`migrationKind` 的预览集合加入 `scene capture`）。取舍：同一模型名对应多个档位时取 TIERS 顺序中的第一个（claude 预设里 haiku 取 lite）；技能写成 `名@版本`；`--model-tier` 与 `--keep-model` 同时给出时返回用法 |
| 6.2 | `npm test -- scene-portable`（导出 5 条） | 5 passed | 先对桩运行 5 条全部失败。导出为只读命令（`READ` 加入 `scene export`）；`--out` 按当前目录解析。技能条目另写 `range`（场景条目带 `@范围` 时），供导入还原原条目、保证往返一致，这是对 D9“名@版本加来源”的补充。疑似密钥只检测 `--*key*=` 一类带等号的参数与查询串，保留参数名与键名、只替换值（`--api-key=<redacted>`），便于补填。场景引用了定义库里不存在的 MCP 时不导出并提示 |
| 6.3 | `npm test -- scene-portable`（另跑 `scene-capture`、`static-guards`、`sdk-client`） | 39 passed（4 个文件） | 导入 7 条先对桩运行全部失败。“同名同内容”除原值外，也与本机定义的导出形式比较（否则同一台机器上导出再导入会因 env 值已清空而被当作不同，往返的 MCP 名单就变了）。缺失技能仍写进场景（只是解析不到），保证往返一致。实现中 1 条测试前提有误：未迁移时内存迁移结果里已有 work，校验先返回 `scene-exists`，正确；测试改用 `--as`。SDK 的新类型改名为 `SceneExportResult` 等，避免与已有 `import` 命令的 `ImportResult` 冲突。`scene` 用法文字新增三行，不在基线中 |
| C5 检查点 | `npx tsc --noEmit`；`npm run build`；`npx vitest run`；两份基线 `diff -r`；`walkthrough.mjs` | tsc、build 通过；84 个文件 1016 passed、2 skipped；`out/` 与 `out-agents/` 均无差异；走查 10 步通过、退出码 0 | 往返测试（同机以新名字导入、另一台机器导入）通过；导出不含 env、headers 的值与疑似密钥（各有测试） |
| 7.1 | `npm test -- inventory lifecycle scene-legacy-snapshot`（另跑新增的 `inventory-scene-model`）；`walkthrough.mjs` 见 C6 检查点 | 通过（数字见 C6 检查点的全量） | 新增 `test/inventory-scene-model.test.ts`，没有改任务所列的旧测试文件（旧文件按旧夹具固定旧行为，7.8 后改为迁移后的期望）。先对桩运行新增用例失败；**C0 夹具迁移前后结论对比的用例没有先看到失败**（对比的是两种实现的结论相同，桩上同样相同）。`why` 的来源配置写 `workbench.toml` 或覆盖所在 Agent 的 `config.toml`；孤立版本与卸载检查按共享定义套覆盖；`import --apply` 加入 `general`；`install --apply` 只提示。`init` 在旧配置上先迁移的行为在 7.8 打开自动迁移后验证（`registry.ts` 的 `migratedNew()`：迁移新建了该 Agent 配置时 `init` 报“已创建”）。C0 观察中 `active-missing` 夹具的孤立版本差异属于修正旧的不一致（迁移后 demo-beta、demo-gamma 被新建的场景选中） |
| 7.2 | `npm test -- config-agent-commands sdk-client` | 通过 | 先对桩运行失败。`agent` 的读写放在新文件 `service/agent-admin.ts`，没有并入任务所列的 `service/agents.ts`（后者是检测与默认 Agent，保持叶子）。`agent set-path` 写 `agents.toml` 的 `[overrides.<agent>]` 表（不改用户的 `[[agents]]` 条目），证据为“未验证，用户声明”。`config set` 的按 Agent 键不触发迁移；`tiers.*` 写共享场景文件（会触发迁移）。渲染在新文件 `cli/render/config.ts` |
| 7.3 | `npm test -- harness-alias harness harness-text-branches` | 通过 | 新增 `test/harness-alias.test.ts`（9 条，先对桩运行失败），没有改任务所列的旧 harness 测试（它们以内部开关 `SKILLS_LEGACY_WRITES` 固定旧引擎）。新文件 `service/harness-scene.ts`：`HARNESS_DEPRECATED` 提示、单 Agent 激活（不收窄、旧投影目标规则、只在有 MCP 或模型时投影）、`setScene` 返回 `deprecated`、`add --scene` 忽略并提示（`ignoredScene`）。CLI 在渲染前输出过期提示；SDK 导出 `HARNESS_DEPRECATED` |
| 7.4 | `npm test -- api-characterization api-harness-characterization api-scene-model api-agents static-guards`；`git diff --stat test/api-characterization.test.ts` | 62 passed；`api-characterization` 无改动 | 新增 `test/api-scene-model.test.ts`（4 条先对桩失败）。**偏离任务步骤：IPC 结果不加可选字段 `migration`**——`api-characterization` 用 `toEqual` 比较整个结果，加字段就无法“不改即通过”（验收 11），迁移提示留给 desktop-ui-v2；`api.ts` 的 dispatch 处有注释说明。桌面端的旧订阅函数经 `ensureSceneModel`：先过迁移闸门（自动迁移），已迁移则走新模型；`SKILLS_NO_MIGRATE` 下退回旧实现（桌面端兼容）。`api-harness-characterization` 按 1.4 清单修改（103–107、124、134、157–165，测试内逐条注释），**另有两处不在 1.4 清单**：恢复日志的顺序随 schema 2 的按目标记录改变，改用 `arrayContaining`；项目 `addSkill` 之前先 `setScene work`（新模型下不指定场景时用当前场景）。D12：`getState` 的 `harnesses` 由场景生成，`activeHarness` 为当前场景（场景有 MCP 或模型时），否则 null |
| 7.5 | `npm test -- sdk-exports-smoke sdk-result-shape sdk-client` | 52 passed | 新增的标注检查 2 条先失败。`projects`、`config`、`migrate`、`createWorkbench` 标 `@experimental`，`harness` 标 `@experimental` 加 `@deprecated`。**`settings.set 不触发迁移` 没有先看到失败**（守护：改动之前就成立） |
| 7.8 | `npm test -- scenes-migrate-trigger legacy-output health-check`（另跑全量） | 51 passed（scenes-migrate-trigger）；全量见 C6 检查点 | **新增的 4 条命令行用例写在实现之后**，用变异确认它们能咬住：关掉开关时“旧命令先迁移”失败；去掉读命令提示与 doctor 的待迁移项时对应 2 条失败（代码已复原）。`SKILLS_NO_MIGRATE` 一条是守护，没有先看到失败。内部开关 `SKILLS_LEGACY_WRITES=1`（仅测试使用，没有共享场景文件时生效，不写进用户文档）让夹具构造、`legacy-output` 与旧 harness 引擎测试继续走旧路径。打开开关后全量首次 33 条失败，去掉旧分支后 120 条（多为经 CLI 构造的夹具被自动迁移），夹具改用内部开关后 67 条，逐条按新行为修正并在测试内注明原因。顺带发现并修正 4 个缺陷：投影动作的 `code` 为 `other`（`sdk/result.ts` 补规则，新增 `mcp.removed`）；全新环境上 `init`、`import` 报“配置已存在”；显式指定的未配置 Agent 报 scene-ambiguous（未配置时当前场景按 `general`）；迁移后 `getState.activeHarness` 为 null（D12） |
| 7.6 | `bash capture-v2.sh <绝对路径临时目录>`、`bash capture-agents-v2.sh <绝对路径临时目录>` 与冻结目录 `diff -r` | 两者均无差异（帮助文字修改后重新冻结 `out-v2`，C6 检查点再比一次） | 新基线在旧序列上加 `scene add work`（`add` 之前）与 `scene remove-mcp dev demo-search`（`mcp remove` 之前）。输出目录必须是绝对路径（脚本内会 `cd`）。旧 `capture.sh`、`out/` 退役：旧脚本在新代码上不再与 `out/` 一致是预期的。**偏离任务步骤：`legacy-output` 没有改为断言新输出**，仍以内部开关固定旧路径的输出（只过滤过期提示行，`HELP_CHANGED` 加入帮助改动的 6 行）；新输出由 v2 基线的 `diff -r` 守护。差异表见下方“7.6 基线差异” |
| 7.7 | README 命令示例在沙箱（临时 HOME，两个检测到的 Agent）中运行；`npm run build` | 输出与文中一致；build 通过 | README 第 1、2、5 节按新模型改写，第 6 至 15 节重写（迁移、回退、降级、桌面端与命令行需同时升级），第 16、17 节补充；`architecture.md`、`domain-model.md` 更新；新增 ADR-0011、ADR-0012，ADR-0003 标为被取代。核对中发现并修正 3 处：设计风险表承诺的“迁移后配置被旧版本改写（不再是 schema 2）时 doctor 报告”没有任务覆盖、也没有实现——补实现（`migration.legacy-config` 警告），测试先失败后通过；`scene rename` 的提示指向不存在的 `skills projects add`（项目登记表只在 SDK），改为“在项目里运行 skills use <场景> --scope project 即登记”（文案修正，无测试）；`mcp add` 的用法文字仍是逗号写法 `--env K=V,K2=V2`，改为可重复的 `--env K=V`（无测试，不在基线中） |
| C6 检查点 | `npx tsc --noEmit`；`npm run build`；`npx vitest run`；`capture-v2.sh`、`capture-agents-v2.sh` 重新采集后 `diff -r`；`walkthrough.mjs` | tsc、build 通过；全量 88 个文件 1067 passed、2 failed、2 skipped（重跑一次 3 条失败）；失败的都是负载下的超时（`registry-sources`、`scenes-store` 的跨进程并发写等锁超过 5 秒，`sdk-exports-smoke` 的包名自引用超过 30 秒），三个文件单独运行 32 passed；两份 v2 基线均无差异；走查 **10 步 8 步通过** | 全量期间机器负载很高（测试累计 3747 秒）。走查失败的两步是本变更的预期行为变化，不是缺陷：沙箱里 `init` 已触发迁移（`general` 展开为当时为空的注册表），`install` 不再订阅，所以 gh-c、local-a 不在任何场景里——第 8 步“未加 --force 时拒绝卸载”不再成立（没有场景列出它就可以直接卸载），第 10 步 `doctor --fix` 只修已订阅的条目。走查脚本按旧的“空订阅 = 全部技能”写成。用临时副本在 `sync` 之前加两条 `skills add … --scene general` 后 10 步全部通过（副本已删除，归档的走查脚本未改）。是否改归档的走查脚本由用户决定；场景模型自己的走查在任务 8.1 |
| 8.1 | `npm run build` 后 `node .viberigor/changes/scene-model/evidence/walkthrough-scene.mjs` | 10 步全部通过，退出码 0；每步之后真实 `~/.claude`、`~/.codex`、`~/.codebuddy`、`~/.workbuddy`、`~/.agents`、`~/.claude.json`、注册表与配置目录的存在性、修改时间、条目均未变 | 步骤：未迁移只读命令（6 条，零写入、标准错误提示）→ 失败的 `use` 不迁移 → `migrate` 预览零写入与 `--apply`（含迁移前备份、为未配置的 codex 建配置）→ 多 Agent `use`（视图收窄；workbuddy 与 claude-code 的 MCP 写 JSON，codex 写 TOML 且保留用户手写的注释与 `[profiles.mine]`；模型三种形状 codebuddy-models、claude-settings、codex-toml）→ `--scope project` 固定与取消 → `scene capture` 预览与 `--apply` → `export`/`import --as` 往返 → `restore` 取回 Codex 配置（回到投影前内容）→ 迁移进程在提交前被终止（`beforeCommit` 退出码 9），`doctor` 报残留，下一条写入命令自动复原并完成迁移 → `migrate --rollback --apply` 两个 Agent 配置逐字节复原、共享文件改名保留、新建的 codex 配置删除。首次运行 1 步失败是脚本自身的备份筛选条件错（命中了项目视图备份），修正后通过，不是产品缺陷。未覆盖：`baseline-final` 夹具本身（走查自建同形态的旧配置：workbuddy 场景与 MCP、claude-code、未配置的 codex）；Codex 的 `projection-unsafe` 路径由 C4 的单测覆盖 |

| C7 检查点 | `npx tsc --noEmit`；`npx vitest run`；`walkthrough-scene.mjs` | tsc 通过；全量 88 个文件 1069 passed、0 failed、2 skipped（C6 时的 3 条负载超时未再出现）；场景模型走查 10/10 | 8.1 之后没有再改源码 |

| 阶段 5 修复后 | `npx tsc --noEmit`；`npx vitest run`；两份 v2 基线 `diff -r`；`walkthrough-scene.mjs` | tsc 通过；全量 88 个文件 1082 passed、0 failed、2 skipped；两份基线无差异；走查 10/10 | 修复审查 1、3、4、5、6 与此前的 2、W1、W3 |

### 7.6 基线差异

新旧基线按条目名对照（编号随新增条目整体后移）。`out` → `out-v2`：相同 7 条（list-empty、store-prune-preview、list、sync-dry-run、mcp-add、mcp-list、mcp-remove），新增 2 条，不同 23 条，缺少 0 条。`out-agents` → `out-agents-v2`：相同 12 条（各 Agent 的 init-preview、sync、list、init），新增 3 条，不同 12 条，缺少 0 条。

| 条目 | 差异 | 对应的 BREAKING 项（proposal / Regression Scope） |
|---|---|---|
| scene-add-work（新增，两份基线） | `use`、`add` 不再隐式建场景，序列中先建 work | 命令：`use` 不再隐式新建场景，`add` 先校验场景存在 |
| scene-remove-mcp（新增） | `mcp remove` 前先移除场景对定义的引用 | MCP 定义库：删除被场景引用的定义默认拒绝 |
| add-alpha-work、add-beta-work、remove-beta；各 Agent 的 add | 文案“全局场景 work”改为“场景 work” | 命令：`add`、`remove` 改写共享场景 |
| use-work | 文案“统一场景”改为“场景” | 命令：`use` 激活场景 |
| why-alpha | 不再有 lenient 空订阅的注释；订阅来源配置为 `workbench.toml` | 取消“空订阅 = 全部技能”；已有命令改读场景 |
| doctor | 多一项“✓ 共享场景文件可解析”（8 项） | `doctor` 增加迁移状态检查 |
| harness-add、harness-add-mcp、harness-use-dry、harness-use、harness-use-again、harness-restore、harness-list、harness-use-missing-scene-add、harness-use-missing-scene、harness-restore-not-found、harness-use-no-backup、harness-restore-no-backup；各 Agent 的 harness-add、harness-use-dry | 每条首行为过期提示；`--scene` 被忽略并提示；`harness use dev` 激活场景 dev（新建的空场景）而不是 work，视图不收窄（“未 prune，保留”）；`harness list` 列出 general、work 等场景；投影文案为“已写入 server demo-search -> …” | harness 并入场景 |
| add-project、list-project、remove-project、list-final | 当前场景为 dev（由上一行的 `harness use dev` 导致）：项目追加写到场景 work 时提示“项目追加：场景 work”，并同步全局与项目视图；清单的“当前场景”列随之变化 | harness 并入场景（连带）；命令：`add --project` 写项目追加 |
| help-noargs | 标题改为场景 = 技能 + MCP + 模型；`use` 的新选项；`add`/`remove` 的 `[--override]` 与 `<名>[@范围]`；新增 scene、config、agent、migrate；harness 标为过期；mcp 增加 edit、可重复 `--env`、`--server-name`、`remove --force` | 新增命令与选项 |
| 各 Agent 的 init-apply | 多一行“已加入 general 场景: legacy-one” | `import --apply` 把导入的技能加入 `general` |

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

独立代理（`vr-spec-verify`，只读，未运行测试）的结论：任务 36/36 已勾选；CRITICAL 0；WARNING 7；SUGGESTION 4。逐条处理：

| # | 级别 | 内容 | 处理 |
|---|---|---|---|
| W1 | WARNING | 读命令与预览命令的“尚未迁移”提示只覆盖部分命令，`--json` 下丢失 | **已修**：`dispatch` 统一处理，文字模式写标准错误，`--json` 写顶层 `warnings`；覆盖 `list/why/store`、`harness list`、`agent list`、`config get`、`scene list/show/export`、`use/sync/add/remove --dry-run`；新增用例 |
| W3 | WARNING | 设置写入（`updateAgentSettings`）未持 `workbench.lock`，与设计 D1 不符 | **已修**：加锁（同进程嵌套持锁不重复加锁） |
| W2 | WARNING | 设计 D12 的 SDK `scene.pin/unpin` 未实现，固定只能经 `createWorkbench().use` | **记录为已知偏离（用户决定：只记录）**：固定/取消固定经多 Agent 入口 `createWorkbench().use({scope:'project'})` 可用；SDK 单 Agent 的 `scene.pin/unpin` 留作后续，阶段 6 同步 design 时把 D12 改为“固定经多 Agent 入口” |
| W4 | WARNING | 7.8 要求去掉旧分支，但保留了内部开关 `SKILLS_LEGACY_WRITES` 与 `autoMigrate` 选项，未写进设计 | **记录为已知偏离（用户决定：只记录）**：`SKILLS_LEGACY_WRITES` 仅测试用，无工作台时生效，不对用户开放；`autoMigrate` 选项仍在代码里。阶段 6 同步 design 时在 Compatibility 补“测试专用旧写入开关”，`autoMigrate` 去留作后续清理 |
| W5 | WARNING | 7.6 的“`legacy-output` 改为断言新输出”未做 | **记录为已知偏离（用户决定：只记录）**：新输出由 `out-v2`、`out-agents-v2` 基线的 `diff -r` 逐字节守护，该差异已在 7.6 行与“7.6 基线差异”表列出；`legacy-output` 仍断言旧基线 |
| W6 | WARNING | “已有旧配置时 `init` 先迁移”缺测试 | **已修**：新增 `scenes-migrate-trigger` 用例（旧配置上 `init`：先迁移、备份存在、报告配置已存在） |
| W7 | WARNING | 导出密钥参数形态（`--api-key=<redacted>`）与规格字面（`<redacted>`）不一致 | **记录为已知偏离（用户决定：只记录）**：保留 `--api-key=<redacted>` 便于补填；阶段 6 同步规格时把措辞改为“参数值替换为 `<redacted>`” |
| S1–S4 | SUGGESTION | 迁移日志提交后改名而非删除（设计未同步）；D13 的 `sceneSubscriptions` 与 `orphans.ts` 命名与设计不符；`use --scope project` 在逐 Agent 前就写 `.skills.toml`；过程性（部分任务测试晚于实现，已在对应行记录） | 不处理，S1、S2 建议同步回 design |

## 回归验证

| 类别 | 命令 | 结果 | 新增失败 | 历史遗留 |
|---|---|---|---|---|
| 类型检查 | `npx tsc --noEmit` | 通过 | 无 | 无 |
| 构建 | `npm run build` | 通过 | 无 | 无 |
| 全量单元与集成 | `npx vitest run`（阶段 5 修复后） | 88 个文件，1082 passed、0 failed、2 skipped | 无 | 2 skipped 为改动前就存在的条件跳过。全量并发时偶发的 30 秒超时（`registry-sources`、`scenes-store`、`sdk-exports-smoke`、`scenes-migrate-apply` 的子进程用例）单独运行均通过，属负载导致，已多次复现并记录 |
| 命令行基线（未受影响条目） | `capture-v2.sh`、`capture-agents-v2.sh` 后与 `out-v2`、`out-agents-v2` 做 `diff -r` | 两份均无差异 | 无 | 无 |
| 命令行基线（受影响条目） | 见“7.6 基线差异”表 | 受影响条目已重新冻结，原因逐条写明 | 无 | 无 |
| 沙箱走查（本变更） | `node .viberigor/changes/scene-model/evidence/walkthrough-scene.mjs` | 10/10 | 无 | 无 |
| 沙箱走查（历史） | registry-foundation 的 `walkthrough.mjs` | 8/10：该脚本假定“空订阅 = 全部技能”，新模型下不成立；在临时副本里加两条 `add … --scene general` 后 10/10 | 属有意的行为变化（空订阅展开为显式列表） | 归档脚本未改；是否改写留给用户决定 |

## 审查

独立审查（`vr-requesting-code-review`，范围 `8f4a285^..HEAD`，只读）共 14 条。用户确认修复 important 1–6（审查编号）；其余 nit 未处理：

| 意见 | 来源 | 处理 |
|---|---|---|
| 2 迁移日志非原子写入，被杀后留下截断 JSON，之后所有命令抛 `SyntaxError` | 审查，important | **已修并读码核实**：日志先写 `.tmp` 再改名；恢复时无法解析的日志视为“尚未改动任何文件”并丢弃；失败清理也删 `.tmp`。新增用例（截断日志下 `use` 成功）。修的过程中发现原有的“第 N 次文件操作抛错”测试会因多出的临时文件失败，已在清理里补上 |
| 1 迁移写入用锁外采集的旧输入，并发进程可覆盖别人已迁移的结果 | 审查，important | **已修（用户确认）**：`applyMigration` 拿锁后重新采集并与计算计划时的输入比较，不同则抛 `StaleMigrationInput`、零写入；`migrationGate` 与 `migrate` 重新采集、重新计划后重试（别人已迁移完则不再写）。新增用例（锁外采集之后配置被改） |
| 3 崩溃恢复可能用半截备份覆盖原文件、误判是否已提交、失败时仍删备份 | 审查，important | **已修**：备份先拷到 `.part` 再改名，备份文件一旦存在即完整；共享文件的备份不存在时判为未提交（不再收成假的迁移记录）；复原写入失败时保留备份与日志，下次再试。新增 3 个用例（半截 `.part` 不覆盖原文件、完整备份复原、复原失败保留备份） |
| 4 Codex 区段编辑器会删掉用户加在受管 server 上的子表与键（`[mcp_servers.x.tools.y]`、`startup_timeout_sec` 等），两层校验都放行 | 审查，important（审查者用 dist 实测） | **已修**：受管 server 里有 `command/args/env/url/http_headers` 以外的键或子表时拒绝改写（`projection-unsafe`，提示先移走这些设置）；取舍：宁可拒绝也不静默丢内容。新增 2 个用例 |
| 5 `scene export` 脱敏漏掉无前导 `-` 的 `KEY=value`、分开的 `--api-key <值>`、`Authorization: Bearer`、url 的 userinfo 与路径令牌、名字不含 key/token 的查询参数 | 审查，important（实测） | **已修**：args 补无前导 `-` 的 `NAME=值`、分开写的敏感开关、Bearer/Basic 头、常见令牌前缀；url 补 userinfo、20 位以上字母数字混合的路径片段、更宽的参数名（auth、sig、pwd、cookie 等）。启发式，宁可多遮；`--allow-secrets` 保持原样。新增 4 个用例。未覆盖：本机路径与带凭据 URL 的技能来源（审查 9，nit） |
| 6 项目范围 `use` 多 Agent 时共用一份项目 `.skills.lock`，第二个 Agent 的按锁收窄失效，残留旧技能 | 审查，important（读码推出，复现用例证实） | **已修**：循环前读一次项目锁并传给各 Agent（`SyncOptions.projectLockedNames`）。新增用例，变异确认：关掉修复后该用例失败 |
| 7–14 收窄只按名字判定；Codex 每次投影多一个空行；导出带出本机路径与凭据 URL；盘符大小写；`SKILLS_LEGACY_WRITES` 无测试环境守卫；`--rollback` 中途失败半回退；场景名 `__proto__` 等；capture 丢未建模字段 | 审查，nit | 未处理，等用户决定范围 |


## QA

本变更的用户界面是命令行与 SDK，QA 以沙箱里真实运行 CLI 的走查完成（`evidence/walkthrough-scene.mjs`，10 步，Windows，USERPROFILE、HOME、APPDATA、LOCALAPPDATA 全覆盖，清空三个 Agent 配置目录变量；走查前后真实 `~/.claude`、`~/.codex`、`~/.codebuddy` 未变）：

| 路径 | 步骤 | 结果 |
|---|---|---|
| 只读命令不写盘 | 1 | 通过：未迁移时 list/show 等只读命令零写入，提示走 stderr |
| 校验失败不迁移 | 2 | 通过：`use` 目标场景不存在时不迁移、不写 |
| 迁移预览与应用 | 3 | 通过：预览零写入；应用后生成 `workbench.toml` 与 schema 2 配置，备份齐全 |
| 多 Agent 切换与投影 | 4 | 通过：JSON（claude-code、codebuddy）与 TOML（codex）投影，三种模型字段形态 |
| 项目固定与取消 | 5 | 通过：固定后项目视图不随全局变，取消后跟随 |
| 抓取 | 6 | 通过 |
| 导出导入往返 | 7 | 通过：导出不含密钥，导入提示补填 |
| Codex 投影复原 | 8 | 通过：`restore` 后手写条目保留 |
| 崩溃恢复 | 9 | 通过：迁移中途被终止后下次命令自动复原 |
| 迁移回滚 | 10 | 通过：`migrate --rollback --apply` 逐字节复原 |

未做的人工项：桌面端界面未在真实 Electron 里点过（桌面端只做了 IPC 与特征测试层面的适配，见未覆盖）。

## 验收条件

| 验收条件 | 证据（测试名、命令输出或可观察结果） | 结论 |
|---|---|---|
| 1 旧配置自动迁移 | `scenes-migrate-plan`（场景生成、空订阅展开、同名合并与覆盖）、`scenes-migrate-verify`（迁移前后生效集合、MCP、模型投影相同，含未配置的 Agent）、`scenes-migrate-apply`（备份、二次不重复、逐次抛错后逐字节复原、提交前被杀自动复原、并发锁、拿锁后输入变化、半截备份）、走查第 3、9、10 步 | 通过 |
| 2 `use` 行为 | `scene-use`（场景不存在零写入、默认收窄只删本工具物化条目、`--keep`、全部 Agent、一个失败不影响其余、多 Agent 项目锁）；`scene-scope` | 通过 |
| 3 不带 `--prune` 不删 | `api-characterization`、`legacy-output`、`scene-use` 中 sync/add/remove 用例；基线 `diff -r` 无差异 | 通过 |
| 4 `add`/`remove` 校验 | `scene-add-remove`（不存在的技能、不可解析版本、不存在的场景，配置逐字节不变；`remove` 未订阅提示） | 通过 |
| 5 项目固定 | `scene-scope`、`scene-use`、走查第 5 步 | 通过 |
| 6 四种创建方式 | `scene-commands`（空白、复制）、`scene-capture`（含档位确认路径）、`scene-portable`（往返、不含密钥、缺失技能提示；阶段 5 补强脱敏） | 通过 |
| 7 模型档位 | `model-tiers`、`scenes-effective`、`projection-codex*`；三个 Agent 字段形态与无映射跳过 | 通过 |
| 8 MCP | `mcp-library`（被引用拒绝、`--force`、多个 `--env` 与含逗号的值）、`projection-codex-toml`（含阶段 5 对用户内容的保护）、JSON 投影手写条目逐字节保留 | 通过 |
| 9 I-002、I-009 | `scenes-toml`（反斜杠与双引号名字）、`resolver`（选出 `1.10.0`） | 通过 |
| 10 `uninstall`、`why`、`list`、`store orphans`、`doctor` | `lifecycle-uninstall`、`inventory-why`、`inventory-orphans`、`inventory-scene-model`、`health-check`、`health-fix`；结论与迁移前一致 | 通过 |
| 11 命令行基线 | `out-v2`、`out-agents-v2` 两份基线 `diff -r` 无差异；7.6 差异表逐条写明原因；`api-characterization` 未改动通过；`api-harness-characterization` 的修改逐条写明 | 通过（偏离见规格一致性 W5） |
| 12 沙箱走查 | `walkthrough-scene.mjs` 10/10；走查前后真实 Agent 目录未变 | 通过 |

## 未覆盖的范围

- 桌面端（Electron）没有在真实界面里点过，只覆盖 IPC 与特征测试。
- 审查 nit 7–14 未处理（收窄只按名字判定、Codex 投影多空行、导出带出本机路径与凭据 URL、盘符大小写、`SKILLS_LEGACY_WRITES` 无环境守卫、`--rollback` 中途失败半回退、`__proto__` 场景名、capture 丢未建模字段）。
- 规格一致性已知偏离 W2（SDK `scene.pin/unpin`）、W4（旧写入开关与 `autoMigrate`）、W5（`legacy-output` 未改断言）、W7（密钥参数形态），阶段 6 同步规格时处理。
- 脱敏是启发式，可能漏掉不含常见关键词与前缀的凭据，也会多遮一些；使用者仍应在分享导出文件前自行查看。
- 只在 Windows 沙箱里走查；macOS 与 Linux 靠单元与集成测试，没有走查。
- 归档的 registry-foundation 走查脚本在新模型下 8/10（见回归验证），未改。

## 交付

| 步骤 | 状态 | 链接或说明 |
|---|---|---|
| 正式规格已同步 | 已同步 | 10 个能力：新增 `mcp-library`、`model-tiers`、`scene-activation`、`scene-management`（共 40 条需求）；合并 `agent-adapters`、`backup-restore`、`health-check`、`sdk-client`、`skill-inventory`、`skill-lifecycle`（新增 6 条、替换 13 条）。同步时把 W7 的措辞写进 `scene-management` 的导出需求；W2、W4 记入 `design.md` 的实现备注 |
| 变更说明 | 已写 | 见下 |
| PR | 已开 | [Jin-sjh/skill-registry#4](https://github.com/Jin-sjh/skill-registry/pull/4)，分支 `feat/scene-model` |
| 合并 | 已合并 | 合并提交 `58bd15c`（用户自行在 GitHub 上合并，CI 结果未核对） |
| 发布 | 未做 | 本任务不含发布 |
| 范围外问题 | 无新增 | 阶段 5 审查的 nit 7–14 记在“审查”表，未进问题清单 |

### 变更说明

- **新增场景模型**：场景定义放在共享的 `~/.config/skills/workbench.toml`，各 Agent 的 `config.toml`（schema 2）只记当前场景与差异覆盖。新增 `scene` 命令族（list、show、add、remove、rename、model、mcp、capture、export、import），`mcp` 库命令，`config`、`agent` 命令。
- **自动迁移**：第一次运行会改写配置的命令时，旧的 `[harness.x]` 与各 Agent 场景自动迁移；改写前的 `config.toml`、`harness.lock` 备份为 `*.pre-scene-model.<时间戳>`。只读与预览命令不迁移，只提示（`--json` 时在 `warnings`）。`skills migrate --rollback --apply` 可回退；`SKILLS_NO_MIGRATE=1` 可关闭自动迁移。
- **`use` 行为变化（BREAKING）**：不再隐式新建场景；默认收窄（只删本工具物化过的条目，`--keep` 保留）；投影 MCP 与模型；不指定 Agent 时作用于全部检测到的 Agent。空订阅不再等于“全部技能”，迁移时展开为显式列表。
- **项目固定场景**：`use <场景> --scope project` 固定，`--unpin` 取消。
- **`harness` 命令**：保留为过期别名。
- **投影**：按目标文件记录，`harness.lock` 升到 schema 2；Codex 用保留用户内容的区段编辑器写 `config.toml`，受管 server 里有用户加的内容时拒绝改写。
- **导出**：`scene export` 清空 env 与 headers 的值，并遮盖参数与地址里的疑似密钥（启发式，宁可多遮；`--allow-secrets` 原样导出），分享前请自行查看。
- **升级注意**：旧版本读不了 schema 2 的配置；升级后又换回旧版本时，`doctor` 会报 `migration.legacy-config`。
