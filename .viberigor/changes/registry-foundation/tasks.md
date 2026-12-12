# Tasks

> 依据 design.md v2 的 Checkpoints。L3：每组结束是一个检查点，停下由用户确认再进入下一组；每组至少一次提交，可单独回退。所有测试与走查的沙箱必须覆盖 USERPROFILE、HOME、APPDATA、LOCALAPPDATA，并清除 CODEX_HOME、CLAUDE_CONFIG_DIR、CODEBUDDY_CONFIG_DIR；不得触碰真实的 ~/.claude、~/.codex、~/.codebuddy。
>
> 每个任务的 Verify 之外，都按项目规则“验证”一节跑：`npm run build`、`npm test`；改到 `src/cli/`、`src/sdk/`、`src/service/`、`src/electron/` 时再跑 `capture.sh` 与 `capture-agents.sh`，与 `out/`、`out-agents/` 做 `diff -r`。差异只允许出现在 design.md Regression Scope 列出、且本组负责的条目上。

## 1. C0 基线、夹具与依赖（不改业务代码）

- [x] 1.1 旧输出的特征夹具与特征测试
  - Files: `test/fixtures/legacy-baseline/`（复制 `out/01`、`02`、`05`、`08`、`09`、`17`、`24`、`26`、`29`、`30` 与 `out-agents/*-01`、`*-02`、`*-05`）、`test/legacy-output.test.ts`
  - Steps: 复制将被重新冻结的基线文件作为夹具；用 `test/_cli.ts` 在沙箱里重放对应命令序列，经 `test/_norm.ts` 归一化路径后与夹具比较；之后的检查点中，`list` 一项改为比较 `list --effective`
  - Verify: `npm test -- legacy-output` 在当前代码上通过
- [x] 1.2 I-001 与 I-003 的复现测试
  - Files: `test/harness-lock-merge.test.ts`、`test/render-restore-output.test.ts`
  - Steps: 先按现状断言并确认缺陷存在：目标文件删除后再投影、`harness restore` 用过时备份覆盖当前文件；同一 harness 连续投影两次的锁内容；切换到另一个 harness 后锁里的 `harness` 与 `model` 仍是旧值；`harness restore`、`sync --restore` 的输出带下标与数组。确认到的实际行为写进 verification.md
  - Verify: `npm test -- harness-lock-merge render-restore-output` 在当前代码上通过，且断言的是缺陷现状
- [x] 1.3 新增运行时依赖 `fflate` 并修改项目规则的依赖条目
  - Files: `package.json`、`package-lock.json`、`.viberigor/rules/project.md`（“运行时依赖只有 `smol-toml` 与 `fflate`”）
  - Steps: `npm install fflate@~0.8.4`（锁定次版本）；改规则条目；核对许可证为 MIT、无传递依赖
  - Verify: `npm ls --omit=dev` 只列出 `smol-toml` 与 `fflate`；`npm run build` 通过
  - No test needed: 只增加依赖与规则文字，不改行为
- [x] 1.4 本地 HTTP 服务与 ZIP 夹具
  - Files: `test/_http.ts`、`test/_zip.ts`、`test/fixtures-selftest.test.ts`
  - Steps: `_http.ts` 在随机端口提供文件、404、超时（不回应）、超大响应体；`_zip.ts` 生成正常 ZIP（单技能、多技能、嵌套 `SKILL.md`、带 `.git/`、GitHub 式顶层目录 `<repo>-<ref>/`），以及逐条覆盖 D5 的恶意 ZIP（绝对路径、盘符、`..` 正反斜杠、符号链接条目、`:`、保留名与带扩展名的保留名、以点或空格结尾、大小写重名、条目数超限、条目头声明大小小于实际的压缩炸弹）。声明大小造假的条目需手写 ZIP 结构
  - Verify: `npm test -- fixtures-selftest`：每个夹具能被 `fflate` 列出条目，服务的四种响应可被 `fetch` 观察到
  - Depends on: 1.3

## 2. C1 底座：哈希、来源索引、事务、解压与锁修复

- [x] 2.1 稳定的树哈希 `hashTree`
  - Files: `src/registry/hash.ts`、`test/registry-hash.test.ts`
  - Steps: 先写测试：创建顺序不同的两目录哈希相同；文件改名后哈希改变；`.git/` 被跳过；含符号链接或 junction 时返回这些条目、不计算；前缀 `tree:sha256:` 加 64 位十六进制 → 实现
  - Verify: `npm test -- registry-hash`
- [x] 2.2 注册表扫描跳过点开头的名字
  - Files: `src/registry.ts`、`test/registry.test.ts`
  - Steps: 先写测试：注册表下有 `.backups/x/1.0.0/SKILL.md`、`.tmp-install-1-1/…`、`demo/.hidden/SKILL.md` 时都不出现在 `listSkills` 与解析结果 → 实现
  - Verify: `npm test -- registry resolver`
- [x] 2.3 来源索引与写锁
  - Files: `src/registry/sources.ts`、`src/sdk/errors.ts`（新错误码 `REGISTRY_INDEX_CORRUPT`）、`test/registry-sources.test.ts`
  - Steps: 先写测试：读写 schema 1 的往返；字符串含引号与反斜杠时正确转义；损坏时抛 `REGISTRY_INDEX_CORRUPT`；写入为临时文件加改名；`O_EXCL` 锁等待 5 秒后超时报错且不写；超过 10 分钟的锁被接管；两个子进程并发各写一条后两条都在 → 实现
  - Verify: `npm test -- registry-sources`
- [x] 2.4 ZIP 安全解压
  - Files: `src/registry/fetch/zip.ts`、`test/registry-zip.test.ts`
  - Steps: 先写测试：1.4 的每个恶意夹具都被拒绝，临时目录之外无新文件，失败后临时目录被清理；条目数、总量、单文件上限按实际解出字节计数；正常夹具解出内容正确 → 用 `fflate` 流式 `Unzip` 实现，写前以 `path.resolve` 核对仍在目标目录下
  - Verify: `npm test -- registry-zip`
  - Depends on: 1.4
- [x] 2.5 本地来源取用
  - Files: `src/registry/fetch/local.ts`、`test/registry-local.test.ts`
  - Steps: 先写测试：复制时跳过 `.git/`；来源含符号链接或 junction 时拒绝并列出；与 `hashTree` 用同一套排除规则 → 实现
  - Verify: `npm test -- registry-local`
  - Depends on: 2.1
- [x] 2.6 安装事务与残留清理
  - Files: `src/registry/txn.ts`、`test/registry-txn.test.ts`
  - Steps: 先写测试：在临时目录中找技能（找到 `SKILL.md` 后不再向下）；名字与版本校验（D5 第 3 步）；同名同版本哈希相同跳过、不同拒绝；以 `FsOps` 注入“第 N 步抛错”验证回滚后注册表与索引与命令前相同；`rename` 抛 `EPERM`、`EBUSY` 时整体中止、不复制；只清理早于 1 小时的 `.tmp-install-<pid>-<seq>`；预览模式的临时目录由参数注入（缺省 `os.tmpdir()`），预览前后注册表快照相同 → 实现
  - Verify: `npm test -- registry-txn`
  - Depends on: 2.1, 2.2, 2.3, 2.4, 2.5
- [x] 2.7 修复 `mergeLock`（I-003 方案 A）
  - Files: `src/harness.ts`、`test/harness-lock-merge.test.ts`、`test/harness.test.ts`、`out/24-harness-restore-no-backup.txt`
  - Steps: 把 1.2 的 I-003 断言改为 backup-restore 规格“harness 恢复回到投影前的配置”的三个场景 → 修复：其余字段取本次值；同一 harness 连续投影保留最早备份；本次无备份时清空；切换 harness 时重新记录 → 重新冻结第 24 条并在 verification.md 写明差异与原因
  - Verify: `npm test -- harness harness-lock-merge harness-text-branches api-harness-characterization`；`capture.sh` 比对只有第 24 条不同
  - Depends on: 1.2
- [x] 2.8 `harness.lock` 增加 `mcp_digest` 与 `model_digest`
  - Files: `src/harness.ts`、`src/lock.ts`、`test/harness-digest.test.ts`、`test/lock.test.ts`
  - Steps: 先写测试：投影后锁里有两个摘要；受管条目顺序不同摘要相同；旧锁（无摘要）可读；`schema` 仍为 `"1"`；提供从目标文件重算摘要的函数供 C5 使用 → 实现
  - Verify: `npm test -- harness-digest lock harness`；`capture.sh` 比对结果同 2.7
  - Depends on: 2.7
- [x] 2.9 C1 检查点核对
  - Files: `.viberigor/changes/registry-foundation/verification.md`
  - Steps: 跑全量验证与两组基线比对，记录结果与第 24 条的重新冻结；提交并停下确认
  - Verify: `npm run build`、`npm test` 全部通过；`diff -r` 只有第 24 条不同
  - No test needed: 只做核对与记录
  - Depends on: 2.6, 2.8

## 3. C2 install（本地与 ZIP）、import、init、uninstall

- [x] 3.1 `install` 的本地路径与 ZIP 来源
  - Files: `src/service/lifecycle.ts`、`src/sdk/client.ts`（`registry.install`）、`src/cli/entry.ts`、`src/cli/render/lifecycle.ts`、`test/lifecycle-install.test.ts`
  - Steps: 先写测试，覆盖 skill-lifecycle 规格的“生命周期命令默认预览”“从本地路径、ZIP 与 GitHub 仓库安装”（本地与 ZIP 场景）“来源含多个技能时须显式选择”“技能名与版本校验”“同名同版本已存在时不覆盖”“预览列出可执行脚本”“记录每个版本的来源与内容哈希”；预览零写入用命令前后的目录快照比较；`--json` 输出 → 实现；无参帮助加入 `install`
  - Verify: `npm test -- lifecycle-install cli-json static-guards`
  - Depends on: 2.6
- [x] 3.2 `import` 与只做引导的 `init`
  - Files: `src/service/lifecycle.ts`、`src/service/registry.ts`、`src/sdk/client.ts`（`registry.import`、`registry.init`）、`src/cli/entry.ts`、`src/cli/render/registry.ts`、`src/electron/api.ts`、`test/lifecycle-import.test.ts`、`.viberigor/artifacts/project/context/baseline-cli/capture-agents.sh`、`out-agents/*-01-init-preview.txt`、`*-02-init-apply.txt`
  - Steps: 先写测试，覆盖“导入已有视图”“init 只做首次引导”“桌面端的 init 接口保持不变”：`import` 的预览与执行等同旧 `init`，原视图不变，导入版本的来源记为 `import`；`init --apply`、`init --project` 只提示 → 实现；IPC `init` 改调 `registry.import`，返回结构不变；`capture-agents.sh` 的第 01、02 步改为 `import`、`import --apply`，另加一步 `init`，使第 03–07 步的前提不变 → 重新冻结 6 个文件并在 verification.md 写明差异
  - Verify: `npm test -- lifecycle-import api-characterization registry`；`capture-agents.sh` 比对只有 `*-01`、`*-02` 不同（及新增的 `init` 步骤文件）
  - Depends on: 3.1
- [x] 3.3 共用注册表的 Agent 汇总
  - Files: `src/service/shared-agents.ts`、`test/shared-agents.test.ts`
  - Steps: 先写测试：对 `allAdapters` 中配置存在、按其 `share_registry` 解析出的注册表与当前相同的 Agent，给出各自的配置、全部场景的解析结果与全局视图；`share_registry = false` 的 Agent 不计入；当前项目的 `.skills.toml` 一并计入；Agent 名别名与大小写归一化 → 实现。供 3.4、5.1、5.2、5.3 共用
  - Verify: `npm test -- shared-agents`
  - Depends on: 2.2
- [x] 3.4 `uninstall`
  - Files: `src/service/lifecycle.ts`、`src/sdk/client.ts`（`registry.uninstall`）、`src/cli/entry.ts`、`src/cli/render/lifecycle.ts`、`test/lifecycle-uninstall.test.ts`
  - Steps: 先写测试，覆盖“卸载必须点名版本”“卸载前检查全部 Agent 的订阅”“卸载时清理指向该版本的链接”“卸载前备份”：以 `SkillMeta.dir` 定位；同一 `名@版本` 多目录时不执行；被另一个 Agent 订阅时拒绝、`--force` 执行；先 `backupView` 再只删链接；副本不动并报告；版本目录改名移入 `.backups/uninstall/<名>@<版本>.<时间戳>/content/`，来源记录写同级 `source.toml`；改名失败同 2.6 → 实现；无参帮助加入 `uninstall`
  - Verify: `npm test -- lifecycle-uninstall link-backup link-status`
  - Depends on: 3.1, 3.3
- [x] 3.5 C2 检查点核对
  - Files: `.viberigor/changes/registry-foundation/verification.md`、`out/30-help-noargs.txt`
  - Steps: 全量验证与基线比对；无参帮助的变化随本组重新冻结；桌面端特征测试不修改即通过；提交并停下确认
  - Verify: `npm test` 全部通过；`diff -r` 只有 2.7、3.2 与第 30 条的已知差异
  - No test needed: 只做核对与记录
  - Depends on: 3.2, 3.4

## 4. C3 GitHub 来源与 update

- [x] 4.1 核实 GitHub 的 ZIP 下载端点
  - Files: `.viberigor/changes/registry-foundation/verification.md`
  - Steps: 用官方文档核实 `codeload.github.com/<owner>/<repo>/zip/<ref>` 的可用性、`HEAD` 是否指向默认分支、包内顶层目录的命名；记录来源链接与证据等级；不可用时改用 `api.github.com/repos/<owner>/<repo>/zipball/<ref>` 并在 design.md 写明
  - Verify: verification.md 有核实记录，每条结论附官方链接
  - No test needed: 只做资料核实
- [x] 4.2 GitHub 来源解析与下载
  - Files: `src/registry/fetch/github.ts`、`test/registry-github.test.ts`
  - Steps: 先写测试：两种写法解析出 owner、repo、ref、子路径；未指定 ref 时为 `HEAD`；下载由注入的 `fetch` 指向 1.4 的本地服务；去掉包内顶层目录后再取子路径；60 秒超时与 200 MB 上限（测试用可注入的更小阈值）；404 与网络失败报告“来源不可达”；不读任何环境变量 → 实现
  - Verify: `npm test -- registry-github static-guards`
  - Depends on: 4.1, 2.4
- [x] 4.3 `install` 支持 GitHub 来源
  - Files: `src/service/lifecycle.ts`、`src/cli/entry.ts`、`test/lifecycle-install.test.ts`
  - Steps: 先写测试：“GitHub 仓库的子路径”场景，来源记录含 `ref` 与 `subpath` → 实现；命令行入口读取进程全局后把 `fetch` 注入 client
  - Verify: `npm test -- lifecycle-install`
  - Depends on: 4.2, 3.1
- [x] 4.4 `update` 检查
  - Files: `src/service/lifecycle.ts`、`src/sdk/client.ts`（`registry.update`）、`src/cli/entry.ts`、`src/cli/render/lifecycle.ts`、`test/lifecycle-update.test.ts`
  - Steps: 先写测试，覆盖“检查更新”：按来源分组取最新一条；同版本内容变化、新版本、无变化、来源不可达、来源未记录、ZIP 来源请重新 install；预览零写入 → 实现；无参帮助加入 `update`
  - Verify: `npm test -- lifecycle-update`
  - Depends on: 4.3
- [x] 4.5 `update --apply`
  - Files: `src/service/lifecycle.ts`、`test/lifecycle-update.test.ts`
  - Steps: 先写测试，覆盖“执行更新”：不点名带 `--apply` 拒绝；新版本并存；同版本替换时旧目录与来源记录移入 `.backups/update/<名>@<版本>.<时间戳>/`；用 `FsOps` 注入换入失败，旧目录移回、索引不变 → 实现
  - Verify: `npm test -- lifecycle-update registry-txn`
  - Depends on: 4.4
- [x] 4.6 C3 检查点核对
  - Files: `.viberigor/changes/registry-foundation/verification.md`
  - Steps: 全量验证与基线比对；提交并停下确认
  - Verify: `npm test` 全部通过；`diff -r` 无新增差异
  - No test needed: 只做核对与记录
  - Depends on: 4.5

## 5. C4 list、why 与孤立版本

- [x] 5.1 孤立版本只读：`store orphans`、`list --orphans`、`store prune` 别名
  - Files: `src/service/inventory.ts`、`src/sdk/client.ts`（`registry.orphans`）、`src/cli/entry.ts`、`src/cli/render/registry.ts`、`test/inventory-orphans.test.ts`、`test/static-guards.test.ts`、`out/02-store-prune-preview.txt`
  - Steps: 先写测试，覆盖“孤立版本只读”“store prune 作为别名保留”“桌面端的查询接口保持不变”（`storePrune`）：按 3.3 的全部 Agent 计算；显示占用空间；静态守卫确认 `store`、`list --orphans` 的调用链不含任何删除函数 → 实现 → 重新冻结第 02 条
  - Verify: `npm test -- inventory-orphans static-guards api-characterization`
  - Depends on: 3.3
- [x] 5.2 以注册表为主的 `list` 与 `list --effective`
  - Files: `src/service/inventory.ts`、`src/sdk/client.ts`（`registry.list`）、`src/cli/entry.ts`、`src/cli/render/registry.ts`、`test/inventory-list.test.ts`、`test/legacy-output.test.ts`、`out/01`、`05`、`26`、`29`、`out-agents/*-05-list.txt`
  - Steps: 先写测试，覆盖“注册表扫描跳过点开头的名字”“以注册表为主的列表”“列表的过滤”“原有的解析结果列表”：多 Agent 的生效情况与链接状态（对 `detectAgents` 的每个 Agent 建 client，读 `links.status()`）；来源“未知”；`--agent` 归一化；未知场景与 Agent 的业务失败；`legacy-output` 的 `list` 改比较 `list --effective` → 实现 → 重新冻结 7 个文件
  - Verify: `npm test -- inventory-list legacy-output cli-json`
  - Depends on: 3.3, 5.1
- [x] 5.3 重做 `why`（含 I-008）
  - Files: `src/service/inventory.ts`、`src/sdk/client.ts`（`registry.why`）、`src/cli/entry.ts`、`src/cli/render/registry.ts`、`test/inventory-why.test.ts`、`out/08-why-alpha.txt`
  - Steps: 先写测试，覆盖“why 说明技能的来源与去向”“why 区分找不到的原因”：来源配置显示真实路径；订阅场景覆盖全部 Agent 与当前项目；依赖与被依赖；三种找不到的情况 → 实现；SDK 的 `scene.why` 与 IPC `why` 不变 → 重新冻结第 08 条
  - Verify: `npm test -- inventory-why api-characterization`
  - Depends on: 3.3
- [x] 5.4 C4 检查点核对
  - Files: `.viberigor/changes/registry-foundation/verification.md`
  - Steps: 全量验证与基线比对，逐条写明重新冻结的差异与原因；桌面端特征测试不修改即通过；提交并停下确认
  - Verify: `npm test` 全部通过；`diff -r` 只有已列出的差异
  - No test needed: 只做核对与记录
  - Depends on: 5.2, 5.3

## 6. C5 健康检查

- [x] 6.1 `doctor.check()` 的检查项
  - Files: `src/service/health.ts`、`src/sdk/client.ts`（`doctor.check`）、`test/health-check.test.ts`
  - Steps: 先写测试，覆盖“配置与目录检查”“视图检查”“检出投影被外部改动”“依赖扫描保持不变”：解析失败的项报错后其余检查继续；`dangling`、`copy-stale` 取自 `links.status()`；全视图扫描的三类条目；用 2.8 的摘要判断外部改动，只改定义未投影不报，旧锁报“无法判断”；版本目录名与 frontmatter 不一致 → 实现；`doctor.run()` 不变
  - Verify: `npm test -- health-check api-characterization`
  - Depends on: 2.8, 2.2
- [x] 6.2 命令行 `doctor` 改用健康检查
  - Files: `src/cli/entry.ts`、`src/cli/render/health.ts`、`test/health-check.test.ts`、`out/09-doctor.txt`
  - Steps: 先写测试：逐项输出 `✓`、`⚠️`、`❌`；“默认只报告”的前后快照相同；`--json` → 实现 → 重新冻结第 09 条
  - Verify: `npm test -- health-check cli-json`
  - Depends on: 6.1
- [x] 6.3 `doctor --fix`
  - Files: `src/service/health.ts`、`src/cli/entry.ts`、`src/cli/render/health.ts`、`test/health-fix.test.ts`、`test/real-links.windows.test.ts`
  - Steps: 先写测试，覆盖“--fix 的修复范围”“--fix 先备份视图”“--fix 不删除、不改配置与注册表”：只处理解析结果中且注册表版本存在的条目，经 `placeEntry` 重建或重新复制；修改前 `backupView`，结果写明被覆盖的条目与备份位置；注册表、配置、来源索引、两个锁前后逐字节相同；完成后复查；Windows 真实测试加一例 junction 悬空后重建 → 实现
  - Verify: `npm test -- health-fix real-links`（Windows 上 `real-links.windows` 不被跳过）
  - Depends on: 6.2
- [x] 6.4 C5 检查点核对
  - Files: `.viberigor/changes/registry-foundation/verification.md`
  - Steps: 全量验证与基线比对；记录 `--fix` 前后逐字节不变与视图已备份的证据；提交并停下确认
  - Verify: `npm test` 全部通过；`diff -r` 只有已列出的差异
  - No test needed: 只做核对与记录
  - Depends on: 6.3

## 7. C6 统一恢复、保留上限与收尾

- [x] 7.1 备份扫描与 ID
  - Files: `src/backups/scan.ts`、`test/backups-scan.test.ts`
  - Steps: 先写测试，覆盖“列出全部备份”：已知 Agent 的全局视图与当前项目视图、`harness.lock` 与适配描述给出的投影文件、注册表的卸载与更新备份；改动前格式的备份；ID 为 `<类型>:<目标>:<时间戳>`，只认完全匹配命名、时间戳可解析的条目 → 实现
  - Verify: `npm test -- backups-scan`
  - Depends on: 3.4, 4.5
- [x] 7.2 统一的 `restore`
  - Files: `src/backups/restore.ts`、`src/service/backups.ts`、`src/sdk/client.ts`（`backups.list`、`backups.restore`）、`src/cli/entry.ts`、`src/cli/render/backups.ts`、`test/backups-restore.test.ts`
  - Steps: 先写测试，覆盖“恢复前预览”“恢复视图与投影”“恢复技能备份”：序号与 ID 都可用、预览零写入且总是显示 ID、不存在的编号是业务失败；视图走 `restoreView`；恢复前先备份当前内容；卸载恢复后 `hashSkillDir` 与卸载前相同、来源记录恢复、原位置已存在时拒绝；更新备份先备份当前版本再换入；`sync --restore`、`harness restore` 与新入口结果一致 → 实现；`backups` 分组标注实验性；无参帮助加入 `restore`
  - Verify: `npm test -- backups-restore link-backup harness sdk-exports-smoke`
  - Depends on: 7.1
- [x] 7.3 每个目标保留最近 20 份
  - Files: `src/backups/retention.ts`、调用点（`service/sync.ts`、`service/harness.ts`、`service/lifecycle.ts`、`service/health.ts`、`service/backups.ts`）、`test/backups-retention.test.ts`
  - Steps: 先写测试，覆盖“每个目标保留最近 20 份备份”“保留上限不删除仍在使用的备份”：超过 20 份删最旧；恢复最旧的一份、`harness.lock` 引用的备份、含 junction 的旧格式备份三种情况；删除含链接的备份时注册表版本目录完整 → 实现，在每个命令的全部写入完成后调用
  - Verify: `npm test -- backups-retention link-backup real-links`
  - Depends on: 7.2
- [x] 7.4 修复 I-001
  - Files: `src/cli/render/harness.ts`、`src/cli/render/sync.ts`、`src/cli/render/registry.ts`、`test/render-restore-output.test.ts`、`out/17-harness-restore.txt`、`out/24-harness-restore-no-backup.txt`
  - Steps: 把 1.2 的 I-001 断言改为“原有的恢复入口继续可用”的场景 → 四处 `forEach(log)` 改为逐条输出 → 重新冻结第 17、24 条
  - Verify: `npm test -- render-restore-output harness-text-branches`；`capture.sh` 比对第 17、24 条的差异只是去掉下标与数组
  - Depends on: 7.2
- [x] 7.5 新命令的 `--json` 与 Windows 真实改名测试
  - Files: `test/cli-json.test.ts`、`test/real-rename.windows.test.ts`
  - Steps: 为 `install`、`update`、`uninstall`、`import`、`restore`、`store orphans`、`list` 的新选项、`doctor --fix` 各加一例 JSON 输出与一例异常时的 `{ ok: false }`；Windows 上在目标目录内保持一个打开的文件句柄，验证安装、更新、卸载的改名失败会中止且注册表不变
  - Verify: `npm test -- cli-json real-rename`（Windows 上不被跳过）
  - Depends on: 7.3
- [x] 7.6 README 与无参帮助定稿
  - Files: `README.md`（第 4、6、12 节）、`out/30-help-noargs.txt`
  - Steps: 写入新命令、BREAKING 命令与兼容别名、备份保留上限的说明；无参帮助定稿并重新冻结第 30 条
  - Verify: `capture.sh` 比对第 30 条只有帮助文字的预期变化；README 中的命令与 `src/cli/entry.ts` 的命令表一致（人工逐条核对，记入 verification.md）
  - No test needed: 只改文档与帮助文字，帮助输出由基线比对覆盖
  - Depends on: 7.4

## 8. 集成检查

- [x] 8.1 沙箱走查
  - Files: `.viberigor/changes/registry-foundation/evidence/walkthrough.mjs`、`verification.md`
  - Steps: 脚本把 USERPROFILE、HOME、APPDATA、LOCALAPPDATA 指向临时目录并清除三个 Agent 目录变量，用构建产物依次运行：`init`、`import --apply`、`install <本地>`、`install <ZIP>`、`install github:…`（本地服务）、`update`、`update <名> --apply`、`list`、`why`、`uninstall --apply`（被订阅、`--force`）、`restore`、`restore <ID> --apply`、`doctor`、`doctor --fix`；每步后断言真实用户目录未被访问（检查其最后修改时间与条目未变）
  - Verify: `node .viberigor/changes/registry-foundation/evidence/walkthrough.mjs` 退出码为 0，输出与断言记入 verification.md
  - Depends on: 7.6
- [x] 8.2 验收标准逐条核对
  - Files: `.viberigor/changes/registry-foundation/verification.md`
  - Steps: 对照 proposal.md 的 10 条验收，逐条写出对应的测试名、命令或走查步骤；对验收 5 另做 `grep`，确认 `store`、`list --orphans` 的实现文件不引用删除函数
  - Verify: verification.md 的验收对照表 10 条都有通过证据
  - No test needed: 只做核对与记录
  - Depends on: 8.1

## 9. 阶段 5 追加（用户 2026-12-11 对审查遗留事项的决定）

- [x] 9.1 预览不清理安装暂存残留
  - Files: `src/service/lifecycle.ts`、`test/registry-txn.test.ts` 或 `test/lifecycle-install.test.ts`、`test/lifecycle-update.test.ts`
  - Steps: 先写失败测试：注册表下放一个两小时前的 `.tmp-install-*`，不带 `--apply` 运行 `install <来源>` 与 `update`，断言该目录仍在、注册表快照不变；再让 `installWith` 与 `updateSkills` 只在 `apply` 时调用 `cleanStaleStaging`；带 `--apply` 时仍清理
  - Verify: `npx vitest run test/lifecycle-install.test.ts test/lifecycle-update.test.ts test/registry-txn.test.ts`；`npm test`；两组基线 `diff -r`
  - Depends on: 8.2
- [x] 9.2 内容相同的 install 补写来源记录
  - Files: `src/registry/txn.ts`、`src/service/lifecycle.ts`、`src/cli/render/lifecycle.ts`、`test/lifecycle-install.test.ts`
  - Steps: 先写失败测试：`import --apply` 导入 demo@1.0.0，再从内容相同的本地目录 `install --apply`，断言版本目录哈希不变、来源索引里 demo@1.0.0 改为本地来源、`update` 的结果不再是“来源未记录”、输出说明已记录来源；同一来源重复安装时来源索引逐字节不变。再让 `commitInstall` 对 `exists-same` 且记录缺失或来源不同的条目写入记录
  - Verify: `npx vitest run test/lifecycle-install.test.ts test/lifecycle-update.test.ts`；`npm test`；两组基线 `diff -r`
  - Depends on: 9.1

