# Tasks

> 依据 design.md v2 的 Checkpoints。L4：每组结束是一个检查点，停下由用户确认再进入下一组；每组至少一次提交，可单独回退。实施期的停止条件见 design.md Checkpoints 末尾（迁移夹具证明不等价、Codex 夹具中有无法安全处理又不能拒绝的常见写法、回归需要放宽已有规格），遇到即停下回到用户确认。
>
> 所有测试与走查的沙箱必须覆盖 USERPROFILE、HOME、APPDATA、LOCALAPPDATA，并清除 CODEX_HOME、CLAUDE_CONFIG_DIR、CODEBUDDY_CONFIG_DIR；不得触碰真实的 ~/.claude、~/.codex、~/.codebuddy；不按进程名结束 Electron。
>
> 每个任务的 Verify 之外，都按项目规则“验证”一节跑：`npm run build`、`npm test`；改到 `src/cli/`、`src/sdk/`、`src/service/`、`src/electron/` 时再跑 `capture.sh` 与 `capture-agents.sh`，与 `out/`、`out-agents/` 做 `diff -r`；改到 `src/registry/`、`src/backups/`、`src/service/lifecycle.ts`、`src/service/backups.ts` 时跑 registry-foundation 的 `walkthrough.mjs`。差异只允许出现在 design.md Regression Scope 列出、且本组负责的条目上，并写进 verification.md。

## 1. C0 特征测试与迁移夹具（不改业务代码）

- [x] 1.1 多 Agent 旧配置夹具
  - Files: `test/fixtures/scene-legacy/build.ts`（在沙箱主目录里用代码构造各夹具：`harness.lock` 与投影文件记录绝对路径，不能存成静态文件）、`test/fixtures/scene-legacy/README.md`、`test/scene-legacy-fixtures.test.ts`
  - Steps: 建以下夹具：`basic`（单 Agent，宽松空 general）；`multi-same`（三个 Agent 同名同内容场景）；`multi-diff`（同名不同内容场景）；`harness`（harness 有 MCP 与模型，与已有场景同名、不同名各一）；`harness-dangling`（`active_harness` 指向已删 harness、harness 引用不存在的场景，即基线第 20、21 条的状态）；`active-missing`（`active_scene` 指向已删场景）；`mcp-conflict`（两个 Agent 同名不同内容的 MCP）；`strict`（严格模式空订阅）；`no-share`（`share_registry=false`）；`unconfigured`（检测到但没有 `config.toml` 的 Agent）；`project`（项目 `.skills.toml` 以场景名为键的追加）；`baseline-final`（`capture.sh` 跑完后的沙箱状态）。README 写明每个夹具覆盖的规则
  - Verify: `npm test -- scene-legacy-fixtures`：每个夹具的 `config.toml` 能被现有 `loadConfig` 解析
  - No test needed: 只增加夹具数据，自检测试只校验夹具可解析
- [x] 1.2 旧行为快照（迁移核对的参照）
  - Files: `test/scene-legacy-snapshot.test.ts`、`test/__snapshots__/scene-legacy-snapshot.test.ts.snap`
  - Steps: 对每个夹具、每个检测到的 Agent，用现有代码计算并快照：全局生效技能集合、项目生效集合、按当前 `harness.lock` 与 harness 计算的投影目标文件中受管条目（server 名 → 内容）与模型值；`why`、`store orphans`、`uninstall` 订阅检查的结论
  - Verify: `npm test -- scene-legacy-snapshot` 在当前代码上通过
  - Depends on: 1.1
- [x] 1.3 将改变的命令行输出固定为特征测试
  - Files: `test/fixtures/legacy-baseline/`（补入 `out/01`、`02`、`03`、`04`、`07`、`12`、`13`、`14`、`15`、`16`、`18`、`20`、`21`、`28`、`30` 与受影响的 `out-agents/*`）、`test/legacy-output.test.ts`
  - Steps: 按 Regression Scope 把将被重新冻结的条目加入现有特征测试；每条注明将由哪一组改变
  - Verify: `npm test -- legacy-output` 在当前代码上通过
- [x] 1.4 桌面端特征测试中将修改的断言清单
  - Files: `.viberigor/changes/scene-model/verification.md`
  - Steps: 逐条列出 `api-harness-characterization.test.ts` 中依赖“harness 绑定另一个场景”“引用不存在的场景”“activeHarness 独立于当前场景”的断言（行号与原因）；确认 `api-characterization.test.ts` 全部断言不在清单内
  - Verify: verification.md 中有该清单，与测试文件逐条对应
  - No test needed: 只写记录

## 2. C1 底座：转义、统一加载入口、共享存储、投影记录 schema 2、I-009

- [x] 2.1 TOML 输出与转义（I-002）
  - Files: `src/scenes/toml.ts`、`test/scenes-toml.test.ts`
  - Steps: 先写测试：字符串含 `\`、`"`、换行、控制字符时转义正确；键名含非裸键字符时加引号；数组与内联表；表名 `[scenes."写作"]`；输出能被 `smol-toml` 解析且值相同 → 实现
  - Verify: `npm test -- scenes-toml`
- [x] 2.2 旧配置写入改用统一转义
  - Files: `src/config.ts`、`test/config.test.ts`
  - Steps: 先写 I-002 复现测试：场景名、技能名、harness 名、项目名、`active_scene` 含 `\` 与 `"` 时 `saveConfig`、`saveProjectConfig` 后能读回同样的值 → 改用 `toml.ts`；对不含特殊字符的配置，输出与改动前逐字节相同
  - Verify: `npm test -- config`；`capture.sh` 比对无差异
  - Depends on: 2.1
- [x] 2.3 `getSkill` 按语义版本（I-009）
  - Files: `src/registry.ts`、`test/registry.test.ts`
  - Steps: 先写复现测试：注册表有 `1.9.0` 与 `1.10.0` 时选出 `1.10.0` → 改用 `cmpVer`；`pickBest` 同样核对
  - Verify: `npm test -- registry resolver`
- [x] 2.4 共享场景文件与写锁
  - Files: `src/scenes/store.ts`、`src/sdk/errors.ts`（错误码 `WORKBENCH_PARSE`、`WORKBENCH_LOCKED`）、`test/scenes-store.test.ts`
  - Steps: 先写测试：读写往返（场景三面、预留面原样保留、MCP 库含 `server_name`、档位预设、`harness_aliases`、项目登记表）；临时文件加改名；损坏时抛 `WORKBENCH_PARSE`；`workbench.lock` 等待 5 秒超时、10 分钟残留接管；两个子进程并发读改写各加一个场景后两个都在 → 实现
  - Verify: `npm test -- scenes-store`
  - Depends on: 2.1
- [x] 2.5 Agent 配置 schema 2 与统一加载入口
  - Files: `src/scenes/load.ts`、`src/config.ts`、`test/scenes-load.test.ts`
  - Steps: 先写测试：schema 1 与 schema 2 的 `config.toml` 都能读出统一结构（当前场景、mode、link、share_registry、tier_preset、覆盖）；schema 2 写入往返；在 schema 1 文件上只改 mode 时其他键与格式不变 → 实现。之后各模块的配置读取一律经 `load.ts`（本任务只加入口，不改调用方）
  - Verify: `npm test -- scenes-load config`
  - Depends on: 2.1
- [x] 2.6 现有读取方改经统一加载入口
  - Files: `src/service/context.ts`、`src/service/shared-agents.ts`、`src/backups/retention.ts`、`src/service/health.ts`、`src/service/settings.ts`、`src/service/orphans.ts`、`src/service/inventory.ts`、`src/service/lifecycle.ts`
  - Steps: 把直接的 `loadConfig` 调用换成 `load.ts`；磁盘仍是 schema 1 时行为不变
  - Verify: `npm test`；`capture.sh`、`capture-agents.sh` 比对无差异；`walkthrough.mjs` 退出码 0
  - Depends on: 2.5
  - No test needed: 只换读取入口，行为由现有测试与基线覆盖
- [x] 2.7 投影记录 schema 2（按目标文件）
  - Files: `src/lock.ts`、`src/harness.ts`、`test/harness-lock-v2.test.ts`
  - Steps: 先写测试：schema 1 的锁读成一到两条 `targets`；schema 2 读写往返；`harness` 与 `scene` 同值；按目标的备份链规则（同一场景同一文件保留最早备份、目标文件不存在时清空、换场景重新记录）；删除受管条目只依据该文件的记录 → 实现读写；现有 `useHarness` 改为按目标写记录，单目标时行为与改动前相同
  - Verify: `npm test -- harness-lock-v2 harness-lock-merge harness harness-digest api-harness-characterization`；`capture.sh` 比对无差异
  - Depends on: 2.1
- [x] 2.8 新模型的解析（去掉空订阅等于全部）
  - Files: `src/scenes/effective.ts`、`src/resolver.ts`、`test/scenes-effective.test.ts`
  - Steps: 先写测试：共享定义套覆盖（按面整体替换）；空订阅不选中任何技能；未固定项目只有追加、固定项目为场景技能加追加；依赖递归；同名项目优先 → 实现 `effectiveScene` 与新解析路径；旧路径（schema 1）保持 `emptyMeansAll`，直到迁移完成后不再走旧路径
  - Verify: `npm test -- scenes-effective resolver`
  - Depends on: 2.4, 2.5

## 3. C2 迁移

- [x] 3.1 迁移计算（纯函数）
  - Files: `src/scenes/migrate.ts`、`test/scenes-migrate-plan.test.ts`
  - Steps: 先写测试：每个 C0 夹具的迁移结果符合 design D3 第 1–7 步（空订阅展开、`active_scene` 保留、悬空场景新建、同名合并与覆盖、harness 改名与 `harness_aliases`、MCP 库内改名而 `server_name` 不变、未配置 Agent 建配置、不改项目文件）；解析失败或非法场景名返回阻塞原因 → 实现
  - Verify: `npm test -- scenes-migrate-plan`
  - Depends on: 1.1, 2.4, 2.5, 2.8
- [x] 3.2 迁移核对
  - Files: `src/scenes/migrate.ts`、`test/scenes-migrate-verify.test.ts`
  - Steps: 先写测试：对每个夹具，迁移后用新解析计算的结果与 1.2 的快照相同；人为构造一个不等价的计划时核对报告差异并阻止写入 → 实现核对（全局集合、当前项目集合、目标文件条目与模型）
  - Verify: `npm test -- scenes-migrate-verify scene-legacy-snapshot`
  - Depends on: 1.2, 3.1
- [x] 3.3 迁移写入、提交点与崩溃恢复
  - Files: `src/scenes/migrate.ts`、`test/scenes-migrate-apply.test.ts`
  - Steps: 先写测试：备份 `*.pre-scene-model.<时间戳>`；写迁移日志与 `.pending`，改名提交；以注入的 `FsOps` 在第 N 步抛错后全部文件逐字节复原；用测试钩子在提交前中止进程（子进程），再启动任意命令时按日志复原；二次运行不迁移；增量纳入新检测到的 Agent；持锁期间另一进程等待 → 实现
  - Verify: `npm test -- scenes-migrate-apply`
  - Depends on: 3.2
- [x] 3.4 触发规则与先校验后落盘
  - Files: `src/scenes/migrate.ts`、`src/service/context.ts`、`test/scenes-migrate-trigger.test.ts`
  - Steps: 先写测试：按 design D3 的触发表，每类命令各一个用例（读命令零写入且提示写标准错误或 `warnings`；改场景模型的命令校验失败不迁移；`doctor --fix`、`restore --apply`、`install --apply`、`config set mode` 不迁移）；`SKILLS_NO_MIGRATE=1` 返回 `migration-required` → 实现内存迁移视图与触发入口
  - Verify: `npm test -- scenes-migrate-trigger`
  - Depends on: 3.3
- [x] 3.5 `migrate` 命令与回退
  - Files: `src/service/migrate.ts`、`src/sdk/client.ts`（实验分组）、`src/cli/entry.ts`、`src/cli/render/migrate.ts`、`test/scenes-migrate-cli.test.ts`
  - Steps: 先写测试：`migrate` 预览零写入；`--apply` 执行；`--skip-agent`、`--rename`；`--rollback` 预览与 `--apply`（配置与投影记录逐字节复原、新建的配置删除、`workbench.toml` 改名保留、视图与 MCP 文件不动）；“迁移 → 新模型下改动 → 回退”路径 → 实现
  - Verify: `npm test -- scenes-migrate-cli`
  - Depends on: 3.4

## 4. C3 场景命令与激活

> 2026-12-13 用户确认的调整：自动迁移推迟到 C6 打开（任务 7.8）。C3–C5 期间，新模型的命令只在共享场景文件已存在（用户运行过 `skills migrate --apply`）时生效；不存在时，旧命令照旧走旧路径，新命令与新选项的写入返回 `migration-required` 并提示先迁移。共享文件已存在时，新检测到的 Agent 仍按增量自动纳入。原因：旧路径的 `harness`、`mcp add`、桌面端建场景要到 C4、C6 才能写新格式的配置，提前自动迁移会让它们失败。旧基线在 C6 之前保持不变；C0 记为“C3 改变”的基线条目随之改到 C6。

- [x] 4.1 `scene` 命令族
  - Files: `src/service/scenes.ts`、`src/sdk/client.ts`、`src/cli/entry.ts`、`src/cli/render/scene.ts`、`test/scene-commands.test.ts`
  - Steps: 先写测试：`list`、`show`（预留面标“未实现”）、`add`、`add --from`（不复制覆盖）、`remove`（拒绝 `general`、当前场景、已登记项目固定的场景）、`rename`（改写覆盖、当前场景与已登记项目的键）、`set-model`（非法档位拒绝）、`add-mcp`、`remove-mcp`；名字规则；`--override` → 实现
  - Verify: `npm test -- scene-commands`
  - Depends on: 3.4
- [x] 4.2 多 Agent 的作用对象与结果结构
  - Files: `src/service/workbench.ts`、`src/sdk/workbench.ts`（`createWorkbench`）、`test/workbench-targets.test.ts`
  - Steps: 先写测试：显式 `--agent` 或 `SKILLS_AGENT` 时单 Agent；否则全部检测到的 Agent（含未配置的）；一个 Agent 抛错不影响其余；结果按 Agent 分组、退出码规则；被 `--skip-agent` 排除的 Agent 跳过并提示 → 实现
  - Verify: `npm test -- workbench-targets`
  - Depends on: 3.4
- [x] 4.3 视图收窄只删锁中记录的条目
  - Files: `src/materialize.ts`、`test/materialize.test.ts`
  - Steps: 先写测试：新选项“按锁收窄”时只移除 `.skills.lock` 记录过且不在解析结果里的条目，手放目录保留；原有 `prune` 行为不变（`sync --prune` 回归） → 实现
  - Verify: `npm test -- materialize materialize-text-branches`
- [x] 4.4 `use` 与 `sync` 改用新模型
  - Files: `src/service/subscriptions.ts`、`src/service/sync.ts`、`src/cli/entry.ts`、`src/cli/render/`、`test/scene-use.test.ts`
  - Steps: 先写测试：场景不存在报错且零写入；默认按锁收窄并先备份、`--keep`；`--dry-run`；`sync` 默认不 prune、不投影；未固定已登记项目的提示 → 实现（MCP 与模型投影在 C4 接入，本任务只调用现有 JSON 投影的封装）
  - Verify: `npm test -- scene-use materialize`
  - Depends on: 4.2, 4.3
- [x] 4.5 范围、项目固定与项目登记表
  - Files: `src/service/subscriptions.ts`、`src/service/projects.ts`、`src/config.ts`（`.skills.toml` 的 `scene`）、`src/sdk/client.ts`（`projects` 分组）、`test/scene-scope.test.ts`
  - Steps: 先写测试：`--scope project` 写 `scene` 并登记、创建 `.skills.toml`；不在项目中报业务失败；固定后全局切换不改项目视图；`--unpin`；登记表列出、添加、移除、失效路径标出 → 实现
  - Verify: `npm test -- scene-scope`
  - Depends on: 4.4
- [x] 4.6 `add`、`remove` 校验与覆盖提示
  - Files: `src/service/subscriptions.ts`、`src/cli/render/`、`test/scene-add-remove.test.ts`
  - Steps: 先写测试：技能不存在、范围无匹配、场景不存在时报错且配置逐字节不变（含未迁移状态下的失败路径）；多 Agent 当前场景不同时要求 `--scene`；有覆盖的 Agent 被标出；`remove` 未订阅提示；`sync`、`add`、`remove` 不带 `--prune` 时视图无删除 → 实现
  - Verify: `npm test -- scene-add-remove`
  - Depends on: 4.2

## 5. C4 投影：按目标文件、MCP 定义库、Codex TOML、模型档位

- [x] 5.1 按目标文件的一次读改写
  - Files: `src/projection/target.ts`、`src/projection/json.ts`、`src/harness.ts`、`test/projection-target.test.ts`
  - Steps: 先写测试：同一文件的 MCP 与模型只读写一次、只备份一次；全局与项目来回切换不误删；场景 MCP 为空时移除该文件的受管 server；场景无模型时不改模型；同名非受管条目跳过并告警，`--adopt` 接管 → 实现
  - Verify: `npm test -- projection-target harness harness-lock-v2`
  - Depends on: 2.7, 4.4
- [x] 5.2 MCP 定义库移入共享存储
  - Files: `src/service/mcp.ts`、`src/cli/entry.ts`、`src/cli/render/`、`test/mcp-library.test.ts`
  - Steps: 先写测试：跨 Agent 可见；`server_name`；`mcp edit` 只改给出字段；可重复 `--env`、单个 `--env` 不切分并提示；`mcp remove` 被引用时拒绝并列出、`--force` 删除并移除引用 → 实现
  - Verify: `npm test -- mcp-library`
  - Depends on: 3.4
- [x] 5.3 Codex TOML 区段编辑器
  - Files: `src/projection/codex-toml.ts`、`test/fixtures/codex-toml/`、`test/projection-codex-toml.test.ts`
  - Steps: 先写夹具与测试（design D8 列出的全部写法）：多行字符串内以 `[` 开头的行、跨行数组、数组表、带引号与空格的表头、行尾注释、受管表前后的用户注释、CRLF、BOM、内联表与点号键定义的同名条目（拒绝）、空文件与不存在的文件、顶层 `model` 的插入与替换；文本级逐字节校验与语义校验各有一个失败用例 → 实现词法扫描、区段定位、追加、校验
  - Verify: `npm test -- projection-codex-toml`；任何夹具出现无法安全处理又不能拒绝的常见写法时按停止条件停下
- [x] 5.4 Codex 接入投影与适配描述
  - Files: `src/adapters/builtin/codex.ts`、`src/adapters/schema.ts`、`src/adapters/load.ts`、`src/projection/target.ts`、`test/adapter-evidence.test.ts`、`test/projection-codex.test.ts`
  - Steps: 先写测试：codex 的 `use` 写入 `[mcp_servers.<名>]` 与顶层 `model`，一次备份，`restore` 回到投影前；项目级 `.codex/config.toml` 的受信任提示；`profile` 告警；`mcpConfigPaths` 对 TOML 同样给出；证据等级与来源完整 → 改适配描述（`writer: 'toml'`、`model.shape: 'codex-toml'`）并接入
  - Verify: `npm test -- projection-codex adapter-evidence profiles-snapshot`
  - Depends on: 5.1, 5.3
- [x] 5.5 模型档位与预设
  - Files: `src/scenes/tiers.ts`、`src/projection/target.ts`、`test/model-tiers.test.ts`
  - Steps: 先写测试：内置预设取值；用户预设覆盖内置；各 Agent 缺省预设；覆盖模型名优先；档位未映射时跳过并标出；三种写入形状（claude-settings、codebuddy-models、codex-toml） → 实现
  - Verify: `npm test -- model-tiers`
  - Depends on: 5.1, 5.4
- [x] 5.6 备份扫描、保留与健康检查按目标
  - Files: `src/backups/scan.ts`、`src/backups/retention.ts`、`src/service/health.ts`、`src/harness.ts`（`modelDigestOf` 增加 `codex-toml`）、`test/backups-scan.test.ts`、`test/backups-retention.test.ts`、`test/health-check.test.ts`
  - Steps: 先写测试：Codex 投影文件的备份只列一次；迁移备份不列出、不被清理；锁中任一目标的备份不被清理；摘要按目标逐条检查、Codex 手改被检出；迁移状态检查（未迁移、残留、被排除） → 实现
  - Verify: `npm test -- backups-scan backups-retention health-check harness-digest`；`walkthrough.mjs` 退出码 0
  - Depends on: 5.4

## 6. C5 抓取、导出、导入

- [x] 6.1 `scene capture`
  - Files: `src/scenes/capture.ts`、`src/service/scenes.ts`、`src/cli/render/scene.ts`、`test/scene-capture.test.ts`
  - Steps: 先写测试：默认预览零写入；技能取自视图锁、未入库的列出并提示 `import`；MCP 收入定义库（冲突改库名、保留 `server_name`），回到同一 Agent 投影时不接管；模型反推档位，反推不出返回 `needs-model-choice`，`--model-tier` 与 `--keep-model` 两条路径 → 实现
  - Verify: `npm test -- scene-capture`
  - Depends on: 5.2, 5.5
- [x] 6.2 `scene export`
  - Files: `src/scenes/portable.ts`、`test/scene-portable.test.ts`
  - Steps: 先写测试：格式 `skills-scene/1`；技能 `名@版本` 加来源；`env`、`headers` 值清空；`args` 与 URL 查询串中的疑似密钥替换为 `<redacted>` 并告警，`--allow-secrets` 原样导出；不含覆盖与项目信息 → 实现
  - Verify: `npm test -- scene-portable`
  - Depends on: 5.2
- [x] 6.3 `scene import`
  - Files: `src/scenes/portable.ts`、`src/service/scenes.ts`、`test/scene-portable.test.ts`
  - Steps: 先写测试：默认预览；格式不合法报错；同名场景要求 `--as`；缺失技能列出与安装提示、不安装；MCP 同名同内容复用、不同则改库名保留 `server_name`；清空值的补填提示；导出后导入往返一致 → 实现
  - Verify: `npm test -- scene-portable`
  - Depends on: 6.2

## 7. C6 已有命令、设置与 Agent 命令、SDK 与桌面端、文档

- [ ] 7.1 已有命令改读新模型
  - Files: `src/service/shared-agents.ts`（`sceneSubscriptions`）、`src/service/inventory.ts`、`src/service/orphans.ts`、`src/service/lifecycle.ts`、`test/inventory-why.test.ts`、`test/inventory-orphans.test.ts`、`test/lifecycle-uninstall.test.ts`、`test/lifecycle-import.test.ts`、`test/lifecycle-install.test.ts`
  - Steps: 先写测试：`why` 的订阅场景与来源配置（共享文件或覆盖所在的 Agent 配置）；孤立版本与卸载检查按共享定义套覆盖、空订阅不算；`import --apply` 加入 `general`；`install --apply` 不订阅并提示；`init` 在旧配置上先迁移；用 C0 夹具对比迁移前后结论（1.2 的快照） → 实现
  - Verify: `npm test -- inventory lifecycle scene-legacy-snapshot`；`walkthrough.mjs` 退出码 0
  - Depends on: 3.4, 4.4
- [ ] 7.2 `config` 与 `agent` 命令
  - Files: `src/service/settings.ts`、`src/service/agents.ts`、`src/cli/entry.ts`、`src/cli/render/`、`test/config-agent-commands.test.ts`
  - Steps: 先写测试：`config get/set` 的各键（按 Agent 的键不触发迁移，`tiers.*` 写共享存储）、未知键报错；`agent list` 的各列；`agent set-path` 写 `agents.toml`（其他条目不变、证据为未验证并注明用户声明、不支持的面报错） → 实现
  - Verify: `npm test -- config-agent-commands sdk-client`
  - Depends on: 5.5
- [ ] 7.3 `harness` 别名与 SDK `harness` 分组
  - Files: `src/service/harness.ts`、`src/service/harness-admin.ts`、`src/sdk/client.ts`、`src/cli/entry.ts`、`src/cli/render/`、`test/harness.test.ts`、`test/harness-text-branches.test.ts`
  - Steps: 先写测试：过期提示；`list` 把场景列为 harness；`use` 单 Agent、不收窄、旧投影目标规则、只在有 MCP 或模型时投影；`restore` 与 `use` 经 `harness_aliases` 查找；`add --scene` 被忽略并提示；`setScene` 返回 `deprecated` → 实现
  - Verify: `npm test -- harness harness-text-branches`
  - Depends on: 5.1
- [ ] 7.4 桌面端 IPC 适配
  - Files: `src/electron/api.ts`、`test/api-harness-characterization.test.ts`、`.viberigor/changes/scene-model/verification.md`
  - Steps: IPC 名称与结构不变，只增加可选字段 `migration`；`setScene`、`addSkill` 等保留隐式建场景；按 1.4 的清单逐条修改 `api-harness-characterization` 的断言并在测试注释与 verification.md 写明原因；`api-characterization` 不改
  - Verify: `npm test -- api-characterization api-harness-characterization api-agents static-guards`；`git diff --stat test/api-characterization.test.ts` 为空
  - Depends on: 7.3, 7.1
- [ ] 7.5 SDK 分级标注与导出
  - Files: `src/sdk/client.ts`、`src/sdk/index.ts`、`test/sdk-exports-smoke.test.ts`、`test/sdk-result-shape.test.ts`
  - Steps: 先写测试：`scene`、`projects`、`config` 与多 Agent 入口带实验性标注；`harness` 带过期标注；稳定分组签名不变；`settings.set` 不触发迁移 → 实现
  - Verify: `npm test -- sdk-exports-smoke sdk-result-shape sdk-client`
  - Depends on: 7.2, 7.3
- [ ] 7.6 新基线 `capture-v2.sh` 冻结与旧基线比对
  - Files: `.viberigor/artifacts/project/context/baseline-cli/capture-v2.sh`、`baseline-cli/out-v2/`、`test/legacy-output.test.ts`、`.viberigor/changes/scene-model/verification.md`
  - Steps: 在旧命令序列中加入 `scene add work`，`mcp remove` 前先移除引用；运行并冻结；与旧基线逐条对照，每条差异对应到 Regression Scope 的 BREAKING 项并写进 verification.md；`legacy-output` 中被改变的条目改为断言新输出并注明原因；`capture-agents.sh` 同样比对
  - Verify: `bash capture-v2.sh <临时目录>` 与 `out-v2/` 的 `diff -r` 为空；verification.md 的差异表覆盖全部不同条目
  - Depends on: 7.1, 7.2, 7.3, 7.4, 7.5
- [ ] 7.8 打开自动迁移
  - Files: `src/service/migration.ts`、`src/cli/entry.ts`、`test/scenes-migrate-trigger.test.ts`、`test/legacy-output.test.ts`
  - Steps: 先写测试：没有共享场景文件时，改场景模型的命令按触发表先在内存校验再迁移；读命令输出“尚未迁移”提示；`doctor` 对未迁移的旧配置报警告（health-check“迁移状态检查”，C4 推迟到这里：此前未迁移是正常状态且旧基线的 doctor 输出须不变）；旧命令不再走旧路径 → 去掉 C3 起的“只在已迁移时生效”的分支
  - Verify: `npm test -- scenes-migrate-trigger legacy-output health-check`
  - Depends on: 7.3, 7.4, 5.2
- [ ] 7.7 文档
  - Files: `README.md`（第 6 至 15 节改写，含迁移、回退、降级步骤与“桌面端与命令行需同时升级”）、`.viberigor/artifacts/project/architecture/architecture.md`、`domain-model.md`（工作台、配置面、范围、覆盖、投影键；harness 改为“已并入场景”）、`decisions/ADR-0011-shared-scene-store-and-migration.md`、`decisions/ADR-0012-projection-record-per-target.md`、ADR-0003 标为被取代
  - Steps: 按 design.md 写；README 的命令示例在沙箱里实际运行核对
  - Verify: README 中每个命令示例在沙箱中运行的输出与文中一致；`npm run build`
  - No test needed: 只改文档

## 8. 集成检查

- [ ] 8.1 沙箱走查
  - Files: `.viberigor/changes/scene-model/evidence/walkthrough-scene.mjs`、`.viberigor/changes/scene-model/verification.md`
  - Steps: Windows 沙箱（四个用户目录变量覆盖、三个 Agent 配置变量清空），以 `baseline-final` 夹具为起点：未迁移时运行只读命令（零写入）→ 失败的 `use` 不迁移 → `migrate` 预览与 `--apply` → 多 Agent `use`（收窄、MCP 写入 JSON 与 TOML、模型三种形状）→ `--scope project` 固定与取消 → `scene capture` → `export` 与 `import` 往返 → `restore` Codex 投影 → 迁移中途终止后自动复原 → `migrate --rollback --apply`。全程监视真实 `~/.claude`、`~/.codex`、`~/.codebuddy` 未变
  - Verify: `node .viberigor/changes/scene-model/evidence/walkthrough-scene.mjs` 退出码 0，每步证据写入 verification.md；真实目录监视无变化
  - Depends on: 7.6, 7.7
