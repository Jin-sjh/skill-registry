# 验证记录：registry-foundation

任务起点提交：`81b3a6f`

环境：Windows 11，本机没有创建 symlink 的权限（junction 可建）。所有测试与采集的沙箱覆盖 USERPROFILE、HOME、APPDATA、LOCALAPPDATA，并清除 `CODEX_HOME`、`CLAUDE_CONFIG_DIR`、`CODEBUDDY_CONFIG_DIR`、`SKILLS_AGENT_BY_APP`；不触碰真实的 `~/.claude`、`~/.codex`、`~/.codebuddy`。

## 任务验证

每个任务完成时追加一行。只有这里有通过记录的任务才能在 `tasks.md` 里打勾。

| 任务 | 运行的命令或检查 | 结果 | 备注 |
|---|---|---|---|
| 1.1 | `npx vitest run test/legacy-output.test.ts`；故意改坏夹具 24 的一个字后重跑；`npm test` | 19 通过；改坏后第 24 条失败、其余 18 通过，已还原；全量 36 个文件 327 通过、2 跳过（跳过基数不变） | 夹具复制自 `out/` 10 个与 `out-agents/` 9 个文件。主目录路径与基线采集时等长，因为 util.inspect 打印数组的换行取决于路径长度（I-001 的输出）；系统临时目录过长无法对齐时这些用例跳过 |
| 1.2 | `npx vitest run test/harness-lock-merge.test.ts test/render-restore-output.test.ts`；`npm test` | 6 通过；全量 38 个文件 333 通过、2 跳过 | 确认的现状（I-003）：目标文件删除后再投影，锁仍指向第一次的 MCP 备份，`harness restore` 用它覆盖当前文件；同一 harness 连续投影时锁保留第一次投影前的备份（即方案 A 的语义，修复后保持）；切换到另一个 harness 后，锁里的 `harness` 与 `model` 仍是旧值，而目标文件写入的是新 harness 的模型；锁里没有写入 `scene` 字段。确认的现状（I-001）：`harness restore`、`sync --restore`、`init --apply` 的逐条输出都多出下标与数组 |
| 1.3 | `npm install fflate@~0.8.4 --save --ignore-scripts`；`npm ls --omit=dev`；`npm run build`；读取 `node_modules/fflate/package.json` | 运行时依赖只有 `fflate@0.8.4` 与 `smol-toml@1.8.0`；构建通过；许可证 MIT、无 `dependencies` | `package.json` 写为 `~0.8.4`（锁定次版本），`package-lock.json` 只增加 fflate 一项；规则第 44 行改为“只有 `smol-toml` 与 `fflate`”。`npm install` 报告的 audit 告警来自既有开发依赖，与本次无关。`architecture.md` 第 12 行与 `overview.md` 的依赖描述留到阶段 7 更新 |
| 1.4 | `npx vitest run test/fixtures-selftest.test.ts`；`npm test` | 22 通过；全量 39 个文件 355 通过、2 跳过 | `test/_zip.ts` 手写 ZIP 结构（本地头、中央目录、UTF-8 标志、unix 外部属性），可写出解压库不会产生的条目：6 个正常夹具与 13 个恶意夹具（绝对路径两种、盘符相对、`..` 正反斜杠、符号链接条目、`:`、保留名三种、以点或空格结尾、大小写重名），另有条目数超限、声明大小造假的压缩炸弹、总量超限三个可调参数的生成函数。`test/_http.ts` 只监听 127.0.0.1 随机端口，提供内容、404、不回应、无长度的分块大响应体四种路由，并记录请求路径 |
| 2.1 | 对空实现运行 `npx vitest run test/registry-hash.test.ts`；实现后重跑；`npm run build`；`npm test` | 空实现时 6 条全部失败；实现后 6 通过；构建通过；全量 40 个文件 361 通过、2 跳过 | `src/registry/hash.ts`：`walkTree` 与 `hashTree` 共用排除规则（跳过 `.git` 目录，链接只记录不进入）。每个文件依次写入相对路径、NUL、长度、NUL、内容。含链接时返回 `{ ok: false, links }`，不计算哈希。junction 用例在本机真实创建 |
| 2.2 | 改代码前运行 `npx vitest run test/registry.test.ts`；改后 `npx vitest run test/registry.test.ts test/resolver.test.ts`；`npm run build`；`npm test` | 改前新用例失败（列出了 `.backups@x`、`.tmp-install-1-1@demo`、`demo@.hidden`）；改后 13 通过；构建通过；全量 40 个文件 362 通过、2 跳过 | `listSkills` 跳过点开头的技能目录与版本目录。`planMigrate` 与 `migrateLegacyRegistries` 扫描的是视图与旧专属注册表，不在本任务范围，未改 |
| 2.3 | 对空实现运行 `npx vitest run test/registry-sources.test.ts`；实现后重跑；并发用例单独连跑 3 次；`npm run build`；`npm test` | 空实现时 13 条全部失败；实现后 13 通过；并发用例 3 次都通过；构建通过；全量 41 个文件 375 通过、2 跳过 | `src/registry/sources.ts`：`readSources`、`updateSources`（锁内重读、合并、临时文件加改名）、单条记录的序列化与解析（供备份里的 `source.toml` 用）。新错误码 `REGISTRY_INDEX_CORRUPT`，以及设计里没有列出的 `REGISTRY_INDEX_LOCKED`（等锁超时）。未知 `schema` 与缺字段也按损坏处理。`lock.ts` 的转义函数 `q` 改为导出，行为不变。并发用例用两个真实子进程各写 15 条。已知限制：两个进程同时接管同一把残留锁时，理论上可能互相删掉对方刚建的锁；只在锁残留超过 10 分钟且恰好并发时出现，未处理 |
| 2.4 | `npx vitest run test/registry-zip.test.ts`；关掉三处检查（单文件上限、符号链接、`..` 段）后重跑再还原；`npm run build`；`npm test` | 28 通过；关掉检查后 4 条失败（符号链接条目、条目名检查、两条压缩炸弹），还原后 28 通过；构建通过；全量 42 个文件 403 通过、2 跳过 | 测试先写成，但实现写完才第一次运行，没有单独看到失败，改用上面的关检查方式确认测试有效。`src/registry/fetch/zip.ts`：先读中央目录核对全部条目名与符号链接标记（此时未写任何文件），再用 `fflate` 流式 `Unzip` 分块解压并按实际字节计数；本地文件头的名字必须在目录里出现过；写前用 `path.resolve` 核对仍在目标下（关掉 `..` 检查后，穿越条目仍被这一层拦住）；任何失败都删除目标目录。目标目录必须尚不存在。反斜杠在所有平台都当作分隔符。不支持 ZIP64（明确拒绝）。平台由调用方传入 |
| 2.5 | 对空实现运行 `npx vitest run test/registry-local.test.ts`；实现后重跑；`npm run build`；`npm test` | 空实现时 5 条全部失败；实现后 5 通过；构建通过；全量 43 个文件 408 通过、2 跳过 | `src/registry/fetch/local.ts`：与 `hashTree` 共用 `walkTree`，只复制文件、跳过 `.git`，复制前后树哈希相同；来源内有链接或来源自身是链接时拒绝并列出；目标必须尚不存在，复制出错时删除目标 |
| 2.6 | 对空实现运行 `npx vitest run test/registry-txn.test.ts`；实现后重跑；`npm run build`；`npm test` | 空实现时 30 条失败、1 条通过；实现后 31 通过；构建通过；全量 44 个文件 439 通过、2 跳过 | `src/registry/txn.ts`：`stagingDir`、`cleanStaleStaging`、`findSkillDirs`、`inspectSkill`、`planInstall`、`commitInstall`。回滚用注入的 `FsOps` 让第 N 次改名抛错来验证，其余步骤走真实临时目录；写索引失败通过注入 `writeIndex` 验证。几处设计里没有写明的处理：`SKILL.md` 没有 frontmatter 块时拒绝（解析器本身从不抛错）；技能在来源根目录且没有 `name` 时用调用方给的名字，没有就拒绝；已装版本按 `listSkills` 的 `名@版本` 认，目录名与 frontmatter 版本不同时也能认出；同一批里重复的 `名@版本` 标为 `duplicate`；重装同一版本时替换旧的来源记录。空实现下通过的那 1 条是“预览不改注册表” |
| 2.7 | 先把 `test/harness-lock-merge.test.ts` 改成目标行为并运行；修复后 `npx vitest run test/harness-lock-merge.test.ts test/harness.test.ts test/harness-text-branches.test.ts test/api-harness-characterization.test.ts test/legacy-output.test.ts`；`npm run build`；两个采集脚本加 `diff -r`；`npm test` | 修复前 5 条里 4 条失败（连续投影那条本来就符合方案 A）；修复后全部通过；构建通过；`out/` 只有第 24 条不同，`out-agents/` 无差异；全量 44 个文件 441 通过、2 跳过 | 第 24 条重新冻结：原来输出“已恢复 … <- ….bak”（用过时备份覆盖了刚投影的文件，并带 I-001 的下标与数组），现在输出“投影无备份记录（投影时目标文件原本不存在，未产生备份）”与“如需清理，请手动处理”两行。第 17 条不变。连带修改两处测试：`legacy-output` 的第 24 条改为断言新输出，对应夹具删除；`two-agents-isolation` 里有一条断言写的就是旧行为（锁保留首次的模型 `sonnet`），改为最近一次的 `opus`。切换 harness 时另一侧字段的处理见 design.md D9 的补充 |
| 2.8 | 实现前运行 `npx vitest run test/harness-digest.test.ts`；实现后重跑；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | 实现前 9 条失败、2 条通过（dry-run 不写锁、旧锁可读）；实现后 11 通过；构建通过；全量 45 个文件 452 通过、2 跳过；`out/` 与 `out-agents/` 均无差异 | `harness.lock` 新增可选的 `mcp_digest`、`model_digest`，`schema` 仍为 `"1"`。摘要对象是本工具写进目标文件的内容：MCP 是受管条目按名称排序后的规范化序列化（键排序，所以与键顺序、排版无关）；模型按形状取写入的字段（`codebuddy-models` 取 `availableModels` 与该模型的条目，`claude-settings` 取模型字段）。导出 `currentMcpDigest`、`currentModelDigest` 供 C5 从目标文件重算。测试覆盖：改受管条目或删文件会变；手写别的 server、重新排版、只改定义库未重新投影都不变。摘要字段的读写往返放在本测试文件里，没有另改 `lock.test.ts` |
| 2.9 | `npm run build`；`npm test`；`capture.sh` 与 `capture-agents.sh` 重采后 `diff -r`（与 2.8 同一次运行，其后没有代码改动） | 构建通过；45 个文件 452 通过、2 跳过、0 失败；两组基线均无差异（第 24 条已在 2.7 重新冻结） | 见下方“C1 检查点” |
| 3.1 | 实现前运行 `npx vitest run test/lifecycle-install.test.ts`；实现后 `npx vitest run test/lifecycle-install.test.ts test/cli-json.test.ts test/static-guards.test.ts test/legacy-output.test.ts`；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | 实现前 18 条里 17 条失败（“SDK 不接受相对路径”那条因方法不存在而抛错，碰巧算通过）；实现后 18 通过；构建通过；全量 46 个文件 470 通过、2 跳过；`out/` 只有第 30 条多一行 `install`，`out-agents/` 无差异 | 新增 `src/service/lifecycle.ts`（`installSkills`）、`src/cli/render/lifecycle.ts`、`registry.install`。预览把来源解到系统临时目录，执行才解到注册表下；执行失败时，本次新建且仍为空的注册表目录会删掉，所以失败的命令不留痕迹。来源里有多个技能且没点名时，任何状态都不执行。带 `--apply` 遇到内容不同的同版本时整体拒绝（`conflict`），不会只装其中一部分。相对路径由命令行入口按当前目录解析，SDK 只接受绝对路径。URL 与 `github:` 来源留到 C3，目前会当作路径处理并报“来源不存在”。`legacy-output` 第 30 条改为“旧帮助的每一行仍按原顺序出现”，基线文件到 3.5 统一重新冻结 |
| 3.2 | 实现前运行 `npx vitest run test/lifecycle-import.test.ts`；实现后重跑；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | 实现前 9 条全部失败；实现后 9 通过；构建通过；全量 47 个文件 479 通过、2 跳过；桌面端特征测试未修改即通过；`out-agents/` 的 `*-01`、`*-02` 与旧基线逐字节相同，只多出 3 个新文件 `*-08-init.txt`；`out/` 只有第 30 条不同 | `import` 的输出与旧 `init` 完全相同，所以 `*-01`、`*-02` 六个文件不需要重新冻结（任务原先预计会变）；`capture-agents.sh` 前两步改为 `import`、`import --apply`，沿用原文件名，末尾另加一步 `init` 并冻结 3 个新文件。`import` 在 `src/service/registry.ts` 原地改名（`importRegistry`），没有搬到 `lifecycle.ts`；本次复制进来的版本记入来源索引，类型为 `import`，位置是视图里的技能目录；跳过的版本和并表进来的旧专属注册表内容不记。`init` 直接创建配置，不需要 `--apply`；`init --apply`、`init --project` 只提示、不写任何东西（包括不建配置）。SDK 的 `registry.init` 改为无参数（BREAKING，实验分组），原行为在 `registry.import`；IPC `init` 改调 `registry.import`。连带修改三处旧测试：`sdk-client`（改调 `registry.import`）、`cli-json`（`init --apply`、`init --project` 的预期改为 `moved`，补上 `import`、`install`）、`render-restore-output`（函数改名）。`legacy-output` 的 Agent 序列改用 `import` 重放，仍与旧夹具一致 |
| 3.3 | `npx vitest run test/shared-agents.test.ts`；去掉“注册表相同”的过滤后重跑；`npm run build`；`npm test` | 6 通过；去掉过滤后 1 条失败，恢复后 6 通过；构建通过；全量 48 个文件 485 通过、2 跳过 | 这一项的实现与测试是一起写的，没有先在空实现上看到失败，改用去掉过滤条件的办法验证测试有效。首次运行有 1 条失败，原因是测试里把设置项写成了 `share_registry`（应为 `shareRegistry`），改的是测试。新模块 `src/service/shared-agents.ts` 只读：当前 Agent 总是计入（没有配置时按默认配置），其他 Agent 要求配置存在且解析出的注册表相同；按配置文件路径去重；有项目根时给出每个 Agent 的项目视图目录，项目有 `.skills.toml` 时给出它各场景的解析结果。目前还没有调用方，3.4 起使用 |
| 3.4 | 实现前运行 `npx vitest run test/lifecycle-uninstall.test.ts`；实现后 `npx vitest run test/lifecycle-uninstall.test.ts test/shared-agents.test.ts`；`npm run build`；`npm test`（含 link-backup、link-status）；两个采集脚本加 `diff -r` | 实现前 14 条全部失败；实现后 14 加 6 通过；构建通过；全量 49 个文件 499 通过、2 跳过；`out/` 只有第 30 条不同，`out-agents/` 无差异 | `uninstallSkill` 在 `src/service/lifecycle.ts`，`registry.uninstall` 接入 SDK 与命令行。测试里的视图链接在 Windows 上用 junction 创建（本机没有创建符号链接的权限）。改名被占用用注入的 `FsOps` 模拟，断言主目录快照前后相同；没有做“真实打开文件句柄”的测试，这一项与 2.6 一样留到 8.x 的真实 Windows 走查。与设计的出入见 design.md D7 的补充：多了 `backup.toml`、执行顺序、宽松模式空订阅算订阅、副本的判定。`shared-agents` 的场景条目加了 `subscriptions`，Agent 条目加了 `marker` |
| 3.5 | `npm run build`；`npm test`；`capture.sh` 与 `capture-agents.sh` 重采后 `diff -r`（与 3.4 同一次运行，其后只改了文档与基线文件） | 构建通过；49 个文件 499 通过、2 跳过、0 失败；重新冻结第 30 条后两组基线均无差异 | 见下方“C2 检查点” |
| 4.1 | 阅读 GitHub 官方文档两页（REST“Download a repository archive (zip)”与“Downloading source code archives”） | `codeload`、`HEAD`、顶层目录命名都没有文档；有文档的是 `GET /repos/{owner}/{repo}/zipball/{ref}`（302，省略 ref 取默认分支） | 改用 `api.github.com` 的 zipball 端点，未指定 ref 时不带 ref，不假设顶层目录名。逐条结论、链接与证据等级见下方“GitHub 下载端点核实”；design.md D3 已补充 |
| 4.2 | `npx vitest run test/registry-github.test.ts test/static-guards.test.ts`；关掉字节上限与子路径 `..` 检查后重跑；`npm run build`；`npm test` | 14 加守卫全部通过；关掉两处检查后 2 条失败，还原后 14 通过；构建通过；全量 50 个文件 513 通过、2 跳过 | 实现与测试一起写，没有先看到失败，用关掉检查的办法验证。新模块 `src/registry/fetch/github.ts`：`parseRemoteSource`（`github:` 与 `https://github.com` 两种写法，其他 http(s) 地址当作 ZIP 下载地址）、`githubArchiveUrl`、`downloadArchive`、`archiveRoot`。与任务原文的出入：按 4.1 的核实，未指定 ref 时不传 `HEAD`，而是不带 ref；顶层目录不按名字找，只有一个顶层目录时以它为根。地址写法里带斜杠的 ref 与子路径分不清，第一段当作 ref，带斜杠的 ref 要用 `github:` 写法。下载整个读进内存再解压（上限 200 MB）。测试全部指向本机服务，没有访问外网；重定向只断言了请求选项，没有用真实的 302 验证 |
| 4.3 | `npx vitest run test/lifecycle-install.test.ts test/lifecycle-uninstall.test.ts`（改为异步后先跑原有用例，再加 7 条远程来源用例）；`npm run build`；`npm test`；两个采集脚本加 `diff -r`；用 `dist/index.js` 在临时主目录里实际运行三条 `install` | 原有 32 条改为异步调用后全部通过；新增 7 条通过；构建通过；全量 50 个文件 521 通过、2 跳过；`out/` 与 `out-agents/` 无差异（帮助文本之后才改，见备注）；实际运行三条命令输出与退出码符合预期 | 用户在本检查点确认：`registry.install`、`registry.update` 改为异步，其余方法保持同步。命令行入口新增 `run`（同步命令返回数字，`install` 返回 Promise）与 `runCliAsync`；`runCli` 保持同步签名，遇到异步命令会抛错。下载在服务层先完成，之后的解压、校验、换入仍是同步的。远程来源的实现是随这次重构一起写的，7 条新用例没有先看到失败。GitHub 来源的子路径相对仓库根记录，位置记为 `owner/repo`，未指定 ref 时记录里没有 ref。连带修改：`lifecycle-install`、`lifecycle-uninstall` 的用例改为异步；`cli-json` 里 `install` 的两条移到单独的异步用例。帮助里 `install` 一行改了措辞并多一行来源写法说明，第 30 条基线到 4.6 统一重新冻结 |
| 4.4 | 实现前运行 `npx vitest run test/lifecycle-update.test.ts`；实现后重跑（“检查更新”7 条）；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | 实现前 14 条全部失败；实现后“检查更新”7 条通过；构建通过；全量 51 个文件 535 通过、2 跳过；`out/` 只有第 30 条不同，`out-agents/` 无差异 | `updateSkills` 在 `src/service/lifecycle.ts`，`registry.update`（异步）接入 SDK 与命令行，帮助加入 `update`。检查把来源解到系统临时目录，用目录快照断言零写入。索引损坏时 `skills update --json` 输出 `REGISTRY_INDEX_CORRUPT`、退出码 1。同版本比较用已装目录当前的树哈希。同一仓库与 ref 只下载一次 |
| 4.5 | 同 4.4 的同一次运行（“执行更新”7 条）；`npx vitest run test/registry-txn.test.ts` 含在全量里 | 7 条通过：不点名拒绝、新版本并存、同版本替换与备份、GitHub 来源替换、无变化不改、换入失败回滚、旧目录移走失败 | 与 4.4 在同一个函数里实现，合为一个提交。换入失败用注入的 `FsOps` 让第二次改名抛 `EBUSY`，断言第三次改名把旧目录移回、主目录快照与更新前相同。更新备份在 `.backups/update/<名>@<版本>.<时间戳>/`，含 `content/`、`source.toml`、`backup.toml`。与设计的出入见 design.md D6 的补充 |
| 4.6 | `npm run build`；`npm test`；`capture.sh` 与 `capture-agents.sh` 重采后 `diff -r`（与 4.4 同一次运行，其后只改了文档与基线文件） | 构建通过；51 个文件 535 通过、2 跳过、0 失败；重新冻结第 30 条后两组基线均无差异 | 见下方“C3 检查点” |
| 5.1 | 实现前运行 `npx vitest run test/inventory-orphans.test.ts`；实现后 `npx vitest run test/inventory-orphans.test.ts test/static-guards.test.ts test/api-characterization.test.ts`；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | 实现前 11 条里 7 条失败（旧实现只看当前 Agent，碰巧满足 4 条）；实现后全部通过；构建通过；全量 52 个文件 547 通过、2 跳过；桌面端特征测试未修改即通过；`out/` 第 02、30 条不同，`out-agents/` 无差异 | 第 02 条重新冻结：原输出“发现 1 个未被当前全局/项目配置引用的版本”加“待移除（安全起见请使用明确清理流程）<路径>”，现在是“发现 1 个不被任何场景选中的版本（只列出，不删除）”，每行给出 `名@版本`、占用空间、目录，另有检查范围说明、`uninstall` 提示和 `store prune` 的改名提示。孤立版本的计算放在新文件 `src/service/orphans.ts`（任务原写 `inventory.ts`），原因是静态守卫按文件检查整条 import 链，而 `list` 要读的来源索引模块里有删除锁文件的调用；单独成文件后这条链上没有任何删除或改名函数。守卫只覆盖服务层，命令行入口是一个文件、含全部命令，没有纳入。SDK 的 `registry.orphans()` 每项多了 `bytes`，`path` 改为扫描到的实际目录；`--json` 的 `store` 数据由 `{ orphans, dryRun }` 改为 `{ orphans }`，旧名多 `renamedTo`；IPC `storePrune` 的结构不变。连带修改：`cli-json` 的一条断言、`legacy-output` 去掉第 02 条并删除对应夹具 |
| 5.2 | 实现前运行 `npx vitest run test/inventory-list.test.ts`；实现后重跑；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | 实现前 9 条里 8 条失败；实现后全部通过；构建通过；全量 53 个文件 556 通过、2 跳过；`legacy-output` 的 `list` 改比较 `list --effective`，与旧基线夹具逐字节一致；重新冻结后两组基线无差异 | 重新冻结 8 个文件：`out/` 第 01、05、26、29 条与 `out-agents/` 三个 `*-05-list.txt`（`list` 由三组解析结果改为注册表清单：注册表路径、当前 Agent 与激活场景、每个版本一行“来源、场景、当前场景、Agent 状态”、末行提示 `list --effective`），以及第 30 条（`list` 一行改写并多一行 `--effective` 说明；5.1 改的 `store` 一行也在这次一并冻结）。任务写的是 7 个文件，多出的是第 30 条。实现上的取舍：不与当前 Agent 共用注册表的 Agent 即使检测到也不列；`--agent` 点名时不要求该 Agent 已检测到；只有命令行上写的 `--agent` 才作为过滤，环境变量 `SKILLS_AGENT` 不算；每行的“场景”只含当前 Agent 的全局场景与当前项目的场景。第 01 条里“查看的 Agent”为“(未检测到)”，因为沙箱那时还没有 workbuddy 的目录。连带修改：`cli-default-agent` 的一条改用 `list --effective`，`cli-json` 增加 `list` 与 `registry.list` 的比较 |
| 5.3 | 实现前运行 `npx vitest run test/inventory-why.test.ts`；实现后 `npx vitest run test/inventory-why.test.ts test/api-characterization.test.ts`；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | 实现前 9 条里 8 条失败（通过的一条是“SDK 的 scene.why 不变”）；实现后全部通过；构建通过；全量 54 个文件 564 通过、2 跳过；桌面端特征测试未修改即通过；重新冻结后两组基线无差异 | 重新冻结第 08 条（由 4 行改为：版本与来源、路径、depends_on、依赖它的技能、订阅它的场景与来源配置的真实路径、Agent 视图、是否在当前 Agent 生效）和第 30 条（`why` 一行改写）。新方法 `registry.why(name)`；`scene.why` 与 IPC `why` 不变。未生效的原因比规格多一种 `not-active`（有场景订阅，但不在当前 Agent 的激活场景里）。`copy-stale` 按规格算未生效。I-008 随之解决。连带修改：`cli-json` 的一条断言，`legacy-output` 去掉第 08 条并删除对应夹具 |
| 5.4 | `npm run build`；`npm test`；`capture.sh` 与 `capture-agents.sh` 重采后 `diff -r`（与 5.3 同一次运行，其后只改了文档与基线文件） | 构建通过；54 个文件 564 通过、2 跳过、0 失败；重新冻结后两组基线均无差异 | 见下方“C4 检查点” |
| 6.1 | 实现前运行 `npx vitest run test/health-check.test.ts`；实现后重跑；`npm run build`；`npm test` | 实现前 17 条里 16 条失败（通过的一条只用到已有的 `doctor.run()`）；实现后全部通过；构建通过；全量 55 个文件 580 通过、2 跳过；桌面端特征测试未修改即通过 | `checkHealth` 在 `src/service/health.ts`，SDK 新方法 `doctor.check()`，`doctor.run()` 不变。检查项各有稳定的 `id`。全局配置无法解析时，注册表、视图、依赖扫描三类检查跳过并用一条警告说明，其余照常；项目配置无法解析时只扫描视图条目。比规格多报一项：已订阅但尚未同步到视图的技能合并成一条警告（`view.missing`）。解析结果里的悬空链接只由链接状态查询报告，全视图扫描不重复报 |
| 6.2 | 同 6.1 的同一次运行（“命令行 doctor：默认只报告”3 条，以及各组里对文字输出的断言）；两个采集脚本加 `diff -r` | 3 条通过：逐项 `✓`、`⚠️`、`❌` 与合计行；命令前后主目录快照（文件内容与链接指向）相同；`--json` 的数据与 `doctor.check()` 一致。`out/` 只有第 09、30 条不同，`out-agents/` 无差异 | 与 6.1 一起实现，合为一个提交。重新冻结第 09 条（原来只有“✓ 未检测到未声明的跨技能引用。”一行，现在前面多 6 项检查、末尾多合计行，原来那一行原样保留）和第 30 条（`doctor` 一行改写）。`--json` 的 `doctor` 数据由发现数组改为 `{ items, findings, summary }`，原数组在 `findings`。连带修改：`legacy-output` 去掉第 09 条并删除对应夹具 |
| 6.3 | 实现前运行 `npx vitest run test/health-fix.test.ts`；实现后 `npx vitest run test/health-fix.test.ts test/health-check.test.ts test/real-links.windows.test.ts`；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | 实现前 10 条里 9 条失败；实现后 `health-fix` 10 条、`health-check` 17 条、`real-links.windows` 6 条（未被跳过）全部通过；构建通过；全量 56 个文件 591 通过、2 跳过；`out/` 只有第 30 条不同，`out-agents/` 无差异 | `fixHealth` 在 `src/service/health.ts`，SDK 新方法 `doctor.fix()`。重新冻结第 30 条（`doctor [--fix]` 与一行说明）。实现后有两条测试失败，原因是测试假设视图旁边只有一个备份，而订阅时的同步本来就会留备份；改为只比较 `--fix` 新增的备份，实现没有改。新增的 Windows 用例第一次写入时字符串里的换行符被脚本写成了真实换行，文件无法加载，全量运行报出后修正。前后逐字节不变与备份的证据见下方“C5 检查点” |
| 6.4 | `npm run build`；`npm test`；`capture.sh` 与 `capture-agents.sh` 重采后 `diff -r`（与 6.3 同一次运行，其后只改了文档与基线文件） | 构建通过；56 个文件 591 通过、2 跳过、0 失败；重新冻结后两组基线均无差异 | 见下方“C5 检查点” |
| 7.1 | `npx vitest run test/backups-scan.test.ts`；变异检查两次（去掉“目录或文件”的类型判断；去掉时间戳的往返比较）；`npm run build` | 6 条通过；两次变异各有 1 条失败，还原后 6 条通过；构建通过 | 实现与测试一起写，没有先看到失败，用变异检查补做。第二个变异第一次没有被测试发现，补了一个“2 月 30 日”的时间戳用例后才失败。`src/backups/scan.ts`：`parseStamp`、`siblingBackups`、`backupTargets`、`scanBackups`。ID 的目标短名：全局为 Agent 名，项目级加 `@project`，只在 `harness.lock` 里出现的投影文件加 `@lock`，技能备份为 `名@版本`。卸载与更新备份须有 `content/` 与可解析的 `backup.toml`，其中的 `dir` 不接受跳出注册表的写法。全局配置无法解析时只列视图与投影的备份 |
| 7.2 | 实现前运行 `npx vitest run test/backups-restore.test.ts`；实现后 `npx vitest run test/backups-restore.test.ts test/link-backup.test.ts test/sdk-exports-smoke.test.ts test/sdk-client.test.ts`；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | 实现前 13 条全部失败；实现后 33 条通过（含补加的 1 条）；构建通过；全量 58 个文件 611 通过、2 跳过；`out/` 只有第 30 条不同（多一行 `restore`），`out-agents/` 无差异 | 新增 `src/backups/restore.ts`（视图与投影文件的恢复）、`src/service/backups.ts`（列出、按序号或 ID 查找、四类恢复）、`src/cli/render/backups.ts`；SDK 新分组 `backups`（`list`、`restore`），标注 `@experimental`。卸载备份恢复成功后备份目录删除（内容已移回）；更新备份恢复时，被换出的当前版本进入一份新的更新备份，可以再恢复回来；备份里没有 `source.toml` 时，恢复后来源索引里也没有这一版本的记录。补加一条 C5 遗留的核对：`doctor --fix` 的视图备份出现在列表中，可以恢复回修复前的视图。为此导出了 `lifecycle.ts` 的 `removeIfEmpty`、`writeBackupMeta`、`ioFailure` 与 `sync.ts` 的 `relinkOrder`。连带修改：`sdk-client`、`sdk-exports-smoke` 的分组清单加入 `backups`。重新冻结第 30 条 |
| 7.3 | 先放一个什么都不删的空实现运行 `npx vitest run test/backups-retention.test.ts`；实现后 `npx vitest run test/backups-retention.test.ts test/link-backup.test.ts test/real-links.windows.test.ts`；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | 空实现下 9 条里 7 条失败；实现后全部通过；`real-links.windows` 未被跳过；构建通过；全量 59 个文件 620 通过、2 跳过；两组基线无差异 | `src/backups/retention.ts`：`KEEP_BACKUPS = 20`、`removeTree`（链接与 junction 只删链接本身）、`pruneBackups`。调用点：`sync`（含 `--restore`）、`harness use`、`uninstall`、`update --apply`、`doctor --fix`、`restore --apply`，都在全部写入之后。实现后有 3 条测试失败，都是测试的假设错了，实现没有改：两条以为订阅时的第一次同步会留一份视图备份（那时视图还不存在，不会备份）；一条以为受保护的备份占用 20 份的名额。现在的语义是受保护的备份既不删除、也不计入，所以恢复最旧一份之后该目标有 21 份，与锁引用那条测试一致。卸载备份与更新备份按“类型加技能名”分开计数。某个 Agent 的 `harness.lock` 损坏时，无法知道它引用了哪份备份，投影备份整体跳过清理 |
| 7.4 | 先把 `test/render-restore-output.test.ts` 的断言改为修复后的输出并运行；修复后 `npx vitest run test/render-restore-output.test.ts test/harness-text-branches.test.ts`；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | 改写断言后 3 条全部失败；修复后两个文件 9 条通过；全量 59 个文件 616 通过、2 跳过（`legacy-output` 去掉 4 条比较已知错误输出的用例，总数相应减少）；基线的差异只是去掉下标与数组 | 修复四处 `forEach(log)`：`render/harness.ts`、`render/sync.ts`、`render/registry.ts` 两处。重新冻结 4 个文件：`out/17-harness-restore.txt`（3 行变 1 行）与 `out-agents/` 三个 `*-02-init-apply.txt`（第 5 行去掉 ` 0 [ … ]`）。任务写的是第 17、24 条；第 24 条没有恢复任何文件，不经过这段代码，输出没有变化；三个 Agent 的 `02-init-apply` 在 design D9 里已列出。`legacy-output` 去掉这 4 条对旧输出的比较并删除对应夹具（旧输出是 I-001 本身）。`issues.md` 的 I-001 改为“已修复，待随变更交付关闭” |
| 7.5 | `npx vitest run test/cli-json.test.ts`；`npx vitest run test/real-rename.windows.test.ts`；`npm run build`；`npm test`；两个采集脚本加 `diff -r` | `cli-json` 11 条通过（新增 5 条）；`real-rename.windows` 4 条通过，本机未被跳过；构建通过；全量 60 个文件 625 通过、2 跳过；两组基线无差异 | 测试针对已有实现写，预期直接通过，不是先失败再实现。`cli-json` 新增：install、update、uninstall、import、store orphans、`list --scene/--agent/--effective`、restore、`doctor --fix` 的成功输出；配置损坏时前 6 个命令（含 `list --orphans`）为 `ok:false`、`CONFIG_PARSE`、退出码 1；来源索引损坏时 `update` 为 `REGISTRY_INDEX_CORRUPT`；restore 的异常用“卸载备份里的 source.toml 损坏”触发。新增用例第一次运行有 3 条失败，原因是测试准备不足（配置目录不存在、宽松模式下卸载需要 `--force`），只改了测试。与任务的出入：`doctor --fix` 按设计不抛出，没有 `ok:false` 的情况，改为断言配置损坏时 `ok:true` 且损坏作为错误项报告。Windows 真实测试先实测确认“目录里有打开的文件”会让改名以 EPERM 失败；覆盖卸载、更新、恢复卸载备份，以及句柄关闭后重试成功。安装不在其中：安装只把临时目录改名到尚不存在的版本目录，没有可以事先占用的目标 |
| 7.6 | `npm run build`；`npm test`；`capture.sh` 比对第 30 条；README 与 `src/cli/entry.ts` 的命令表人工逐条核对 | 构建通过；60 个文件 625 通过、2 跳过；第 30 条只多一行“带 --apply 的命令默认只预览。备份：每个目标保留最近 20 份，skills restore 查看与恢复。”，重新冻结后两组基线无差异。命令表核对：`dispatch` 的 16 个命令（init、import、install、update、uninstall、use、sync、add、remove、list、why、restore、doctor、store、harness、mcp）在 README 第 6 节的表里都有一行，各自的选项与帮助一致 | README 第 4 节改写为 init、import、install 三条路（含 BREAKING 说明与 `init` 旧写法的去向）；第 6 节的命令表与小节：新增 import、install、update、uninstall、restore、store orphans，`list`、`why`、`doctor` 重写并标 BREAKING，备份类型与保留上限写在 6.10；第 12 节增加 BREAKING、卸载需要 `--force`、目录被占用、备份上限、投影被外部改动等问答。超出任务所列三节的改动：第 8、9、11、14 节里 6 处还在用 `init --apply` 的操作说明改为 `import`；第 17.1 节的错误码补上 `REGISTRY_INDEX_CORRUPT` |
| 8.1 | `npm run build`；`node .viberigor/changes/registry-foundation/evidence/walkthrough.mjs` | 退出码 0；10 步全部通过，44 条断言、0 失败；每步之后真实用户目录下 22 处监视位置（全部已知 Agent 的视图、专属与共享注册表、配置目录，以及 `~/.config/skills`）的存在性、修改时间与条目都未变；8 个投影文件只记录，结果都未变 | 每条命令都在子进程里用 `dist/index.js` 运行，USERPROFILE、HOME、APPDATA、LOCALAPPDATA 指向临时目录，CODEX_HOME、CLAUDE_CONFIG_DIR、CODEBUDDY_CONFIG_DIR、SKILLS_AGENT 已清除。GitHub 安装例外：`dist/index.js` 不接受接口地址，这一步在同样的沙箱环境里起子进程直接调用构建产物的 `run()`，传入 127.0.0.1 上本地服务的地址；服务只收到 `/repos/owner/repo/zipball` 一个请求。步骤：init（不吸入）、import 预览零写入与 `--apply`（原视图不变）、install 本地目录（预览与执行）、ZIP、GitHub、update（只检查、未确认不改文件）与 `update local-a --apply`（替换前进更新备份）、list 与 why、sync 后 uninstall（不加 `--force` 返回 `subscribed` 且注册表不变，加了之后卸载）、restore 列表、预览、`--apply`（技能再现）、doctor 发现悬空 junction、`--fix` 修复且注册表与配置逐字节不变。脚本开头自检监视方式能发现新增条目与新建目录。与任务的出入：投影文件没有断言，因为正在运行的 Claude Code 会写 `~/.claude.json` 等文件，断言会误报；走查没有运行 harness，没有任何步骤写投影文件 |
| 8.2 | 对照 proposal.md 的 10 条验收逐条写出证据；`grep -nE "rmSync\|unlinkSync\|rmdirSync\|renameSync\|removeTree\|removeIfEmpty" src/service/orphans.ts src/cli/render/registry.ts`；`git log 81b3a6f..HEAD -- test/api-characterization.test.ts test/api-harness-characterization.test.ts` | 验收表 10 条都写明了证据，结论都是“通过”，第 9 条附注 `doctor --fix` 没有 `ok:false` 情形；`grep` 无匹配，`entry.ts` 里 `store orphans`、`store prune`、`list --orphans` 都只走 `orphansOutcome`；两个桌面端特征测试文件在本变更里没有提交 | 写表时有一处说法不对：第 10 条最初写成“全部测试经 `_cli` 覆盖四个环境变量”，核对后发现进程内测试是显式传入临时 `home` 与空 `env`，已改正 |
| 9.1 | `npx vitest run test/lifecycle-install.test.ts test/lifecycle-update.test.ts test/registry-txn.test.ts`；`npm run build`；`npm test`；两组基线 `diff -r` | 新增 3 条：两条预览用例先失败（残留被删）、改后通过，`--apply` 用例改前改后都通过；全量 60 个文件 639 通过、2 跳过；基线无差异 | 用户 2026-12-11 决定“只在 `--apply` 时清理”。规格“写入注册表是原子的”改为带 `--apply` 的安装与更新才清理，并新增场景“预览不清理残留”；design D5 第 6 步同步 |
| 9.2 | `npx vitest run test/lifecycle-install.test.ts test/lifecycle-update.test.ts test/registry-txn.test.ts test/cli-json.test.ts`；`npm run build`；`npm test`；两组基线 `diff -r`；走查 | 新增 2 条先失败（输出没有“来源记录改为本次来源”、`recorded` 为 undefined），改后通过；全量 60 个文件 641 通过、2 跳过；基线无差异；走查退出码 0 | 用户 2026-12-11 决定补写来源记录。`commitInstall` 对 `exists-same` 的计划：索引里没有“名字、版本、类型、位置、ref、子路径都相同”的记录时写入本次来源，返回 `recorded`；同一来源重复安装不写索引（原有用例“内容相同：已存在，跳过”的注册表快照仍不变）。`registry-txn` 两条用例的结果结构多了 `recorded`，其中“只换入状态为 new 的计划”按新规格改为断言 `same` 被补写、目录未换入。本机测试 IO 偏慢（与改动无关的测试文件单独跑也要 1 分钟、测试本身 1 秒），不影响结果 |

### C0 检查点（2026-12-11）

- 任务 1.1–1.4 全部打勾，各一次提交：`9bd2102`、`663e574`、`ee8a640`、`7fef623`。
- `npm run build` 通过；`npm test`：39 个文件，355 通过、2 跳过（跳过基数仍为 2），0 失败。改动前为 36 个文件 327 通过。
- 基线：`capture.sh` 与 `capture-agents.sh` 重采后，与 `out/`（30 个文件）、`out-agents/`（21 个文件）`diff -r` 均为空。C0 不改业务代码，无重新冻结的条目。
- 沙箱：新增测试全部在临时主目录下运行，覆盖四个用户目录变量；未触碰真实 Agent 目录。

### GitHub 下载端点核实（任务 4.1，2026-12-11）

读了两页官方文档（均返回 200）：

- REST：<https://docs.github.com/en/rest/repos/contents?apiVersion=2022-11-28>，“Download a repository archive (zip)”一节
- 指南：<https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives>

| 问题 | 结论 | 证据等级 | 出处 |
|---|---|---|---|
| `codeload.github.com/<owner>/<repo>/zip/<ref>` 是否有文档 | 两页都没有提到这个主机或这种写法 | 无文档 | 两页 |
| 有文档的下载方式 | `GET /repos/{owner}/{repo}/zipball/{ref}`，成功时返回 302，文档要求客户端跟随重定向或读取 `Location` | 官方文档 | REST |
| 未指定 ref | 说明文字写明省略 ref 时用仓库默认分支。同一页的参数表又把 ref 标成 required，页面自相矛盾，以说明文字为准 | 官方文档（有矛盾） | REST |
| `HEAD` 能否作为 ref | 没有写明；ref 只说是提交、分支或标签的名字 | 无文档 | REST |
| 包内顶层目录的名字 | 只写明仓库名是目录结构的一部分，具体格式没有写明 | 无文档 | 指南 |
| 公开仓库是否需要认证、未认证的限额 | 这两页都没有写明 | 未核实 | — |
| 网页下载地址 | 有文档的是 `github.com/<owner>/<repo>/archive/refs/heads/<分支>.zip`、`…/refs/tags/<标签>.zip`、`…/archive/<提交>.zip`，需要先知道 ref 是哪一类 | 官方文档 | 指南 |
| 内容是否稳定 | 同一提交的归档文件内容不变，压缩包的字节布局可能变；分支与标签的归档内容会随之后的提交变化 | 官方文档 | 指南 |

决定：

- 下载用 `https://api.github.com/repos/<owner>/<repo>/zipball[/<ref>]`，未指定 ref 时不带 ref。不用 `codeload` 与 `HEAD`，因为都没有文档。不用网页下载地址，因为要先区分 ref 的类别。
- 不假设顶层目录的名字，解压后只有一个顶层目录时以它为根。
- 比较更新用解压后的树哈希，不用压缩包的字节，与“字节布局可能变”一致。
- 没有核实的一项：未认证请求的限额。`api.github.com` 对未认证请求有按 IP 的限额，这一点来自通常的了解，本次没有找到这两页上的出处；实现把非 2xx 的响应一律报告为“来源不可达”并带上状态码。

### C1 检查点（2026-12-11）

- 任务 2.1–2.9 全部打勾。提交：`0c2aa71`（2.1）、`b6142d8`（2.2）、`b5fcd78`（2.3）、`6795741`（2.4）、`3b966f2`（2.5）、`f50e802`（2.6）、`0f98431`（2.7）、`2d0ebe1`（2.8）。
- `npm run build` 通过；`npm test`：45 个文件，452 通过、2 跳过（基数不变），0 失败。C0 结束时为 39 个文件 355 通过。
- 基线：`out/` 只重新冻结了第 24 条（I-003 修复，差异见任务 2.7）；其余 29 条与 `out-agents/` 21 个文件逐字节一致。
- 新模块 `src/registry/{hash,sources,txn}.ts`、`src/registry/fetch/{zip,local}.ts` 目前没有被命令行或 SDK 引用，C2 起接入；对现有命令的行为没有影响。行为上有变化的只有 `listSkills`（跳过点开头的名字）与 harness 锁（I-003 与摘要字段）。
- 与设计的出入，均已写入 design.md 或任务备注：切换 harness 时另一侧字段的处理（D9 补充）；新增错误码 `REGISTRY_INDEX_LOCKED`；ZIP 不支持 ZIP64、反斜杠在所有平台都当作分隔符；`SKILL.md` 没有 frontmatter 块时拒绝安装。
- 留给后续检查点的事项：安装需要下载时是异步的，而现有 SDK 方法都是同步的，C3 接入 GitHub 来源时要决定 `registry.install` 与 `registry.update` 的同步或异步形态。

### C2 检查点（2026-12-11）

- 任务 3.1–3.5 全部打勾。提交：`10e5784`（3.1）、`916f8da`（3.2）、`f360da6`（3.3）、`28f7577`（3.4）。
- `npm run build` 通过；`npm test`：49 个文件，499 通过、2 跳过（基数不变），0 失败。C1 结束时为 45 个文件 452 通过。
- 基线：
  - `out/`：只重新冻结第 30 条（无参帮助）。`init` 一行改为“首次引导”，新增 `import`、`install`、`uninstall` 三行，其余行不变。其余 29 条逐字节一致。
  - `out-agents/`：原有 21 个文件逐字节一致（`*-01`、`*-02` 改由 `import`、`import --apply` 采集，输出与旧 `init` 相同）；新增 3 个 `*-08-init.txt`。
- 桌面端特征测试（`api-characterization`、`api-harness-characterization`）未修改即通过；IPC `init` 改调 `registry.import`，返回结构不变。
- 命令行新增 `install`（本地目录与 ZIP）、`import`、`uninstall`；`init` 改为只做首次引导（BREAKING）。SDK 的 `registry` 分组新增 `install`、`import`、`uninstall`，`registry.init` 改为无参数（BREAKING，实验分组）。
- 与设计或任务的出入，均已写入 design.md 或任务备注：
  - `import` 留在 `src/service/registry.ts`，没有搬到 `lifecycle.ts`；`*-01`、`*-02` 六个基线文件不需要重新冻结。
  - 卸载备份多一个 `backup.toml`；宽松模式空订阅算“被订阅”；执行顺序与副本判定（D7 补充）。
  - 安装失败时删除本次新建且仍为空的注册表目录。
- 留给后续检查点的事项：
  - URL 与 `github:` 来源（C3）。目前 `install` 把它们当作路径，报“来源不存在”。
  - 下载是异步的，现有 SDK 方法都是同步的，C3 要决定 `registry.install`、`registry.update` 的形态。
  - 卸载备份的列出与恢复（C6）；在此之前卸载备份只能手动移回。
  - 改名被占用只用注入的 `FsOps` 验证过，真实文件句柄的情形留到 8.x 的 Windows 走查。

### C3 检查点（2026-12-11）

- 任务 4.1–4.6 全部打勾。提交：`659bb56`（4.1）、`4e3b2d7`（4.2）、`3856c5d`（4.3）、`70503eb`（4.4 与 4.5 合为一个提交）。
- `npm run build` 通过；`npm test`：51 个文件，535 通过、2 跳过（基数不变），0 失败。C2 结束时为 49 个文件 499 通过。
- 基线：`out/` 只重新冻结第 30 条（`install` 一行改措辞并多一行来源写法，新增 `update` 一行）；其余 29 条与 `out-agents/` 24 个文件逐字节一致。
- 桌面端特征测试未修改即通过。
- 本检查点里用户确认的事项：`registry.install`、`registry.update` 改为异步。
- 与设计或任务的出入，均已写入 design.md（D3、D6 的补充）或任务备注：
  - GitHub 下载改用有文档的 `api.github.com` zipball 接口，未指定 ref 时不带 ref（原设计是 `codeload` 加 `HEAD`）。
  - 4.4 与 4.5 在同一个函数里实现，合为一个提交。
- 没有验证的部分：
  - 没有访问真实的 GitHub。全部下载测试都指向本机服务；真实接口的 302 重定向、未认证限额、压缩包的实际顶层目录名都没有实测。
  - 改名被占用仍只用注入的 `FsOps` 验证。
- 留给后续检查点的事项：更新备份与卸载备份的列出与恢复（C6）。

### C4 检查点（2026-12-11）

- 任务 5.1–5.4 全部打勾。提交：`b6fe770`（5.1）、`afca140`（5.2）、`aa0d0c4`（5.3）。
- `npm run build` 通过；`npm test`：54 个文件，564 通过、2 跳过（基数不变），0 失败。C3 结束时为 51 个文件 535 通过。
- 桌面端特征测试（`api-characterization`、`api-harness-characterization`）未修改即通过；`storePrune`、`listSkills`、`why` 三个接口的结构不变。
- 重新冻结的基线共 10 个文件，其余 `out/` 23 条与 `out-agents/` 21 个文件逐字节一致：
  - `out/02-store-prune-preview.txt`（5.1）：改为只读列表，带占用空间、检查范围说明、`uninstall` 提示与改名提示。
  - `out/01`、`05`、`26`、`29` 与 `out-agents/{claude-code,codebuddy,codex}-05-list.txt`（5.2）：`list` 由三组解析结果改为注册表清单。
  - `out/08-why-alpha.txt`（5.3）：`why` 改为版本与来源、被依赖、订阅它的场景与来源配置的真实路径、Agent 视图、是否生效。
  - `out/30-help-noargs.txt`：`list`、`why`、`store` 三行改写，`list` 多一行 `--effective` 说明。
- 旧输出的保留：`list --effective` 与改动前 `list` 的夹具逐字节一致（`legacy-output`）。第 02、08 条的旧夹具已删除，这两个命令没有保留旧输出的方式。
- I-008（命令行 `why` 的来源配置总是“(未知)”）已在 5.3 解决。
- 与设计或任务的出入，均已写入 design.md D11 的补充：
  - 孤立版本单独成文件 `src/service/orphans.ts`。
  - “在哪些 Agent 生效”没有各建一个 client，改为各建一个上下文调用服务层；不共用注册表的 Agent 不列。
  - `why` 多一种未生效原因；`copy-stale` 算未生效。
  - 5.2 重新冻结 8 个文件（任务写 7 个，多出第 30 条）。
- 没有验证的部分：
  - 静态守卫只覆盖服务层 `orphans.ts` 的 import 链。命令行入口是一个含全部命令的文件，没有纳入；`store`、`list --orphans` 在入口里只调用 `registry.orphans()`，这一点靠阅读确认。
  - 多 Agent 的链接状态只在临时目录里用 claude-code 与 codex 两个 Agent 验证，链接用的是 Windows 的 junction。
- `--json` 的数据结构有变化（`list`、`why`、`store`），见 design.md D11 的补充。这是对脚本使用者的不兼容改动，提案里 `list`、`why` 已列为 BREAKING。

### C5 检查点（2026-12-11）

- 任务 6.1–6.4 全部打勾。提交：`2f1c73d`（6.1 与 6.2 合为一个提交）、`966fd74`（6.3）。
- `npm run build` 通过；`npm test`：56 个文件，591 通过、2 跳过（基数不变），0 失败。C4 结束时为 54 个文件 564 通过。
- `real-links.windows` 在本机（Windows）没有被跳过，6 条全部通过，其中新增一条是 `doctor --fix` 在真实 junction 上重建悬空链接。
- 桌面端特征测试未修改即通过；`doctor` 接口仍返回 `{ findings }`。
- 重新冻结的基线 2 个文件，其余 `out/` 31 条与 `out-agents/` 24 个文件逐字节一致：
  - `out/09-doctor.txt`：原来的一行前面多 6 项检查、末尾多合计行。
  - `out/30-help-noargs.txt`：`doctor` 一行改为 `doctor [--fix]`，多一行 `--fix` 的说明。
- `--fix` 的证据（`test/health-fix.test.ts`）：
  - 前后逐字节不变：全局配置、`.skills.lock`、`harness.lock`、来源索引四个文件的内容与整个注册表目录的快照，命令前后相同；视图条目一个不少（不在解析结果里的悬空链接与多余目录原样保留）。
  - 先备份：结果里的备份路径是 `--fix` 新建的唯一一个 `skills.bak.*`；被覆盖的 beta 副本，用户改过的内容在备份的 `beta/SKILL.md` 里，`sync --restore` 之后视图里恢复为改过的内容。
  - 注册表版本不存在时不备份、不修改，视图目录快照相同。
  - 没有可修复的项时整个主目录快照相同。
- 不带 `--fix` 的只读证据（`test/health-check.test.ts`）：文字与 `--json` 两种模式各运行一次，主目录快照（文件内容与链接指向）相同。
- 与设计或任务的出入，均已写入 design.md D12 的补充：
  - 6.1 与 6.2 一起实现，合为一个提交。
  - 多报一项“已订阅但尚未同步”。
  - `--fix` 没有单独的预览步骤，不带 `--fix` 的输出即预览。
- 没有验证的部分：
  - 规格要求“备份出现在 `restore` 列表中”。`restore` 列表是 C6 的内容，现在只验证了备份的命名与 `sync` 的备份相同、能用 `sync --restore` 恢复。C6 需要补上这一条的核对。
  - 模型投影的外部改动只用 claude-code 的配置形状测过；workbuddy 的形状由 C1 的摘要测试覆盖，没有再经 `doctor` 走一遍。
  - `placeEntry` 换入失败（文件被占用）时 `--fix` 的结果没有用注入的文件操作测试，只读了代码：该条目记为未修复，原条目保留。
- `--json` 的 `doctor` 数据由发现数组改为对象，原数组在 `findings`。

### C6 检查点（2026-12-11）

- 任务 7.1–7.6 全部打勾。提交：`c4fce98`（7.1）、`e5c7384`（7.2）、`c36a563`（7.3）、`6a9a474`（7.4）、`b28e04b`（7.5）、`601527f`（7.6）。
- `npm run build` 通过；`npm test`：60 个文件，625 通过、2 跳过（基数不变），0 失败。C5 结束时为 56 个文件 591 通过。
- Windows 真实测试在本机都没有被跳过：`real-links.windows` 6 条、`real-rename.windows` 4 条。
- 桌面端特征测试未修改即通过。
- 重新冻结的基线 5 个文件，其余 `out/` 31 条与 `out-agents/` 21 个文件逐字节一致：
  - `out/17-harness-restore.txt` 与 `out-agents/{claude-code,codebuddy,codex}-02-init-apply.txt`（7.4）：去掉 I-001 的下标与数组。
  - `out/30-help-noargs.txt`（7.2、7.6）：多一行 `restore`，末尾多一行“默认只预览、备份保留 20 份”的说明。
- C5 遗留的核对已补上：`doctor --fix` 的视图备份出现在 `restore` 列表中，并能恢复回修复前的视图（`test/backups-restore.test.ts` 最后一条）。
- I-001 已修复（`6a9a474`），`issues.md` 标为待随变更交付关闭。
- 与设计或任务的出入，均已写入 design.md D8 的补充或任务行：
  - 受保护的备份不占名额，目标可能暂时多于 20 份。
  - 7.4 任务写的是第 17、24 条；第 24 条没有恢复任何文件，输出没有变化；三个 Agent 的 `02-init-apply` 变了（D9 已列出）。
  - 7.5 的 `doctor --fix` 按设计不抛出，没有 `ok:false` 的情况，改为断言损坏作为错误项报告。
  - 7.5 的 Windows 真实测试不含安装：安装只改名到尚不存在的目录，没有可以事先占用的目标。
  - 7.6 超出第 4、6、12 节：另有 6 处 `init --apply` 的操作说明改为 `import`，17.1 节补了一个错误码。
- 过程中的失误，均只改了测试：
  - 7.3 有 3 条测试的假设错了（以为第一次同步会留视图备份；以为受保护的备份占名额）。
  - 7.5 有 3 条测试准备不足（配置目录不存在；宽松模式下卸载需要 `--force`）。
  - 7.1 的实现与测试一起写，用两次变异检查补做；其中一次第一次没有被发现，补了“2 月 30 日”的用例。
  - 7.5 的测试针对已有实现，预期直接通过，不是先失败再实现。
- 没有验证的部分：
  - 保留清理只在临时目录里验证。没有验证某份备份正被其他程序占用时的行为（代码里是跳过，留到下次）。
  - 恢复视图备份时，目标 Agent 的链接策略取自该 Agent 的配置；只用 claude-code 测过。
  - 预览里“将被覆盖的内容”对视图列出条目名，对投影文件只给出路径，没有给出内容差异。
- 下一步是第 8 组集成检查（8.1 沙箱走查、8.2 验收逐条核对），之后进入阶段 5。

## 规格一致性

用 `vr-spec-verify` 检查（只读子代理逐条对照增量规格、代码与测试，2026-12-11）。

| 维度 | 状态 |
|---|---|
| 完整性 | 40/40 个任务已勾选；47 条需求（ADDED 45、MODIFIED 2）都找到了实现 |
| 正确性 | 89 个场景中 88 个有实际断言的测试，其中 5 个只部分覆盖或在下层测试；1 个没有自动化测试（见 WARNING 1） |
| 一致性 | D1–D13 抽查，除下列两处外与实现一致 |

### CRITICAL

无。

### WARNING

1. sdk-client“基线命令输出逐字节一致”没有进入 `npm test`：`legacy-output` 只重放重新冻结过的条目，其余基线靠 `capture.sh`、`capture-agents.sh` 加 `diff -r`（项目流程指定的比对命令，每个检查点与本阶段都运行过）。用户 2026-12-11 决定记为后续，不在本变更做。
2. `install --apply` 遇到损坏的来源索引时不抛 `REGISTRY_INDEX_CORRUPT`，而是 `status: failed`、退出码 0。**已修复**（`1e9fa22`）：`commitInstall` 回滚后重新抛出 `SdkError`；`lifecycle-install`“来源索引损坏”一条先失败后通过。

### SUGGESTION

3. 预览也会清理注册表里一小时前的 `.tmp-install-*`，与 D1“预览零写入”冲突；但规格“写入注册表是原子的”明文要求“每次命令开始时 SHALL 清理”。属于规格内部的冲突。用户 2026-12-11 决定只在 `--apply` 时清理：规格与 D5 已改，**已修复**（任务 9.1，`e661964`）。
4. “中途失败回滚”在函数层验证（`registry-txn`），命令层没有“失败后无暂存残留”的断言。未处理：命令层不能注入失败。
5. install 的“目录被占用”只用注入的 `FsOps` 模拟；理由见 7.5 行。未处理。
6. “卸载后不留悬空链接”的“视图备份出现在 restore 列表中”没有直接断言。**已补**（`1e9fa22`，`lifecycle-uninstall`）。
7. “并发写入”在来源索引层测试（两个进程各写 15 条），不是两个进程各运行一次 install。未处理，口径差异。
8. `harness.lock` 的 `scene`、`projectRoot` 没有调用方写入；切换 harness 时没有投影的一侧保留旧值。design D9 已写明，规格原文未同步。未处理，阶段 6 同步规格时一并核对措辞。
9. `backup.toml` 的 `dir` 只按 `/` 切分，Windows 上 `..\..\x` 能跳出注册表。**已修复**（`1e9fa22`）：两种分隔符都切分、拒绝盘符；`backups-scan` 新增 6 条，变异检查确认能抓到。
10. 孤立版本“无删除路径”的静态守卫只覆盖 `service/orphans.ts` 的 import 链，`entry.ts` 靠阅读确认（8.2 已记录）。未处理。
11. `--fix` 的逐字节测试没有包含项目 `.skills.toml`。**已补**（`1e9fa22`，`health-fix`）。

### 未能核实

- `sdk-exports-smoke`（依赖 `dist/`）与 `legacy-output`（主目录路径长度不齐时跳过）在本机是否实际执行：本阶段 `npm test` 全量只有 2 条跳过，都是 `materialize` 的 symlink 用例（基线里记录的历史跳过），所以这两个文件在本机都执行了。
- “分支文本一致”只确认了两个测试文件存在，没有逐条核对分支覆盖。

### 结论

没有 CRITICAL。WARNING 2 条：1 条已修复，1 条按用户决定记为后续；SUGGESTION 9 条：4 条已修复或补测试，1 条在阶段 6 同步规格时处理，其余记录不改。

## 回归验证

| 类别 | 命令 | 结果 | 新增失败 | 历史遗留 |
|---|---|---|---|---|
| 静态检查 | `npm run build`（`tsc` 严格模式）；`npx tsc --noEmit -p tsconfig.json` | 通过 | 无 | Lint 未配置（工程流程记录） |
| 单元与集成 | `npm test` | 60 个文件，641 通过、2 跳过（任务 9.2 之后）；阶段开始时 625 通过 | 无 | 2 条跳过为 `materialize` 的 symlink 用例（本机无 symlink 权限，测试基线已记录） |
| 兼容性回归 | `capture.sh`、`capture-agents.sh` 与冻结基线 `diff -r` | `out/` 30 个文件、`out-agents/` 24 个文件逐字节一致（每次修复后重跑） | 无 | 无 |
| 端到端 | `node .viberigor/changes/registry-foundation/evidence/walkthrough.mjs` | 退出码 0，10 步、44 条断言通过，真实目录未变（修复后重跑） | 无 | 无 |
| Windows 真实环境 | `real-links.windows`、`real-rename.windows` | 6 条与 5 条，本机未跳过，全部通过 | 无 | 无 |
| 安全 | `npm audit --omit=dev`；代码审查的安全项 | `smol-toml` 一个中等级别公告（GHSA-r4xh-jqrq-34v2） | 无 | `smol-toml` 是改动前就有的依赖，记为 I-010 |
| 性能 | 未单独测 | 新命令都是一次性的本地文件操作；下载与解压有 60 秒超时与 200 MB 上限 | 无 | 未做性能测量 |
| Hook 与 CI | 无 | 项目没有 Hook 与 CI 配置 | — | — |

## 审查

| 意见 | 来源 | 处理 |
|---|---|---|
| 没有 Critical；结论“修复后可合并” | `vr-requesting-code-review`，只读子代理审查 81b3a6f..1e9fa22 | — |
| I1 ZIP 中没有 UTF-8 标志位的中文文件名被当作“本地文件头与目录不一致”拒绝 | 代码审查 | 实测属实（清掉标志位后被拒）。已修复 `18116be`：两处用同一解码规则（UTF-8，失败时 GBK）；`registry-zip` 新增 UTF-8 字节、GBK 字节两条，先失败后通过 |
| I2 Windows 上 `finally` 里删除暂存目录抛 EPERM，会把已成功的安装或更新报成失败 | 代码审查 | 实测属实（以不共享删除方式打开文件时 `rmSync` 抛 EPERM，加重试也一样；Node 自己打开的文件不会挡住删除）。已修复 `18116be`：`removeStaging` 尽力而为；`real-rename.windows` 新增一条用 PowerShell 占住文件，先失败后通过。“改名遇到 EPERM 时短暂重试”属于 D5 的行为变化，未采纳 |
| M3 备份目录已存在时回滚可能删掉另一份备份 | 代码审查 | 核实为不可达：来源索引按“名字@版本”只有一条记录，同一次 `update` 里两个来源组不会落到同一个版本目录。未改 |
| M4 `update` 的新版本分支在目标目录已存在时什么都没装，却报告 `installed-new` | 代码审查 | 实测属实。已修复 `18116be`：内容相同视为无变化，不同则失败并给出目录；`lifecycle-update` 新增一条，先失败后通过 |
| M5 内容相同的重复 install 不补写来源记录，之后 `update` 一直显示“来源未记录” | 代码审查 | 用户 2026-12-11 决定补写。规格“同名同版本已存在时不覆盖”与 D5 已改，**已修复**（任务 9.2）：内容相同仍不换入，索引里没有同一来源的记录时写入本次来源，输出说明“来源记录改为本次来源”；同一来源重复安装不改索引 |
| M6 残留写锁的接管有竞态（两个进程同时判定锁过期） | 代码审查 | 前提是之前有进程崩溃、且两个写入者在同一时刻判定过期；改名后再删也有同样的窗口，彻底解决需要换锁机制。未改，记入未覆盖的范围 |
| M7 拿不到写锁时 `sleepSync` 会阻塞 Electron 主进程，最多 5 秒 | 代码审查 | 只在有竞争时发生，桌面端只有 import 会写索引。未改，记入未覆盖的范围 |
| M8a 本地 ZIP 用 `readFileSync` 读入，没有大小上限 | 代码审查 | 文件由用户自己指定，解压仍受条目数与总量上限约束。未改 |
| M8b 注册表根目录有悬空链接时 `doctor` 崩溃 | 代码审查 | 实测属实，且 `list`、`update` 同样失败；根源是改动前的 `listSkills`。记为范围外问题 I-011 |
| M9 `fixHealth` 重写了一遍 `relinkOrder`；修复成败靠匹配动作句子；`.bak` 子串过滤会误伤 `foo.bakery` | 代码审查 | 前两项不影响行为，未改。`.bak` 的过滤与 `sync --prune` 的保护规则（`materialize.ts:58`）一致，改了反而两边不一致，未改 |
| 建议：`restore <序号> --apply` 提示改用 ID | 代码审查 | 已有：预览输出总会显示 ID 与“执行: skills restore <ID> --apply”，列表末行说明序号会变化 |

## QA

命令行工具，按真实使用方式运行：构建产物 `node dist/index.js --agent claude-code ...`，文字模式（不加 `--json`），在临时目录里，四个用户目录变量指向沙箱。依次运行 29 条命令：无参帮助、`init`、`init --apply`、`import`、`import --apply`、`install` 预览与执行、重复安装、不存在的来源、`list`、`list --scene nope`、`list --effective`、`why qa-a`、`why ghost`、`sync`、`store orphans`、`store prune`、`update`、`update --apply`、`uninstall`（无参、预览、未加 `--force`、加 `--force`）、`restore`（列表、999、序号预览）、`doctor`、`doctor --fix`、未知命令。

- 输出逐条读过：提示完整，路径都在沙箱内，`init --apply` 给出改用 `import` 的提示，安装预览列出 `run.sh` 并提醒，卸载预览列出订阅、视图副本与“其他项目无法检查”，`restore` 预览给出 ID 与执行命令，`store prune` 多一行改名提示。
- 退出码全部为 0，包括业务失败（来源不存在、仍被订阅、备份编号不存在）与未知命令：这是 README 17.1 写明的既有约定，未知命令显示帮助与改动前相同。
- 观察：copy 模式下 `uninstall --force` 之后视图里的副本留下，`doctor` 报为“含 SKILL.md 但不在订阅解析结果里”（警告），符合 D7“副本不动”。
- 桌面端：IPC 不变，由两个特征测试覆盖；本阶段没有启动桌面应用做手工检查。

## 验收条件

| 验收条件 | 证据（测试名、命令输出或可观察结果） | 结论 |
|---|---|---|
| 1. `install` 从本地路径、ZIP、GitHub 装入，记录来源与哈希；失败不留半成品 | `lifecycle-install`：“本地路径：入库到 <名>/<版本>，内容一致，来源记录…”、“ZIP：入库，来源记录为 zip 与子路径”、“GitHub 仓库的子路径…”、“ZIP 地址：下载后与本地 ZIP 同样处理”、“恶意 ZIP：拒绝，主目录不变”、“恶意的仓库包同样被拒绝”、“仓库不存在、子路径不存在…”；来源记录含 `hash`（`src/registry/sources.ts`）；`registry-txn` 的换入失败回滚用例；走查第 3–5 步（本地目录、ZIP、GitHub 本地服务） | 通过 |
| 2. `update` 仅在哈希不同时提示；确认后先备份再替换；未确认不改文件 | `lifecycle-update`：“本地来源：无变化、同版本内容变化、新版本；检查…”、“无变化时执行：什么都不改”、“同版本替换：注册表里是新内容，旧内容与旧来源记…”、“新内容换入时出错：旧目录回到原位…”、“不点名带 --apply：拒绝并提示逐个点名”；走查第 6 步（只检查时注册表哈希不变；`--apply` 后旧内容在更新备份里） | 通过 |
| 3. `uninstall` 未点名版本不执行；被订阅先提示；备份可由 `restore` 恢复 | `lifecycle-uninstall`：“多版本未点名：列出版本，注册表不变”、“被另一个 Agent 订阅：拒绝并列出；--force 执行”、“当前项目的 .skills.toml 订阅：拒绝”、“宽松模式下的空订阅会选中全部技能，也算订阅”、“改名因目录被占用失败：中止…”；`backups-restore`：“卸载后恢复：版本目录回到原位，哈希与卸载前相同…”；`real-rename.windows` 4 条；走查第 8–9 步（不加 `--force` 返回 `subscribed`；恢复后 `why` 再次可见） | 通过 |
| 4. `import` 预览零写入；`--apply` 不改原视图；`init` 不再吸入 | `lifecycle-import`：“预览：列出待复制的技能，主目录零写入”、“执行：技能进入注册表，原视图不变…”、“init --apply 与 init --project 只提示改用 import，不写任何…”；走查第 1–2 步 | 通过 |
| 5. `list` 显示全部技能、生效 Agent 与链接状态；`--orphans` 只列出，无删除路径 | `inventory-list`：“多 Agent 的生效情况与链接状态”、“项目里的生效情况一并给出”；`inventory-orphans`：“store orphans 列出版本、占用空间与目录，注册表不变”、“list --orphans 的输出与 store orphans 相同”、“store prune 是别名…带任…”；`static-guards`：“service/orphans.ts 及它 import 到的全部文件都不调用删除…”及其自检。另做 `grep`（2026-12-11）：`src/service/orphans.ts`、`src/cli/render/registry.ts` 中没有 `rmSync`、`unlinkSync`、`rmdirSync`、`renameSync`、`removeTree`、`removeIfEmpty`；`src/cli/entry.ts` 里 `store orphans`、`store prune`、`list --orphans` 三处都只调用 `orphansOutcome`，它只调用 `registry.orphans()` 与 `renderOrphans` | 通过 |
| 6. `doctor` 检出悬空链接、副本不一致、Agent 目录缺失、投影被外部改动；`--fix` 前后注册表与配置逐字节不变 | `health-check`：“悬空链接与过期副本：取自链接状态查询”、“Agent 目录缺失”、“用户手改了受管的 MCP 条目或模型：报告外部改动”、“只读：视图、注册表、配置在命令前后逐字节不变”；`health-fix`：“重建与刷新…”、“注册表、配置、来源索引、两个锁文件前后逐字节相…”；`real-links.windows` 的 junction 用例；走查第 10 步 | 通过 |
| 7. `restore` 列出并恢复视图与投影；I-001、I-003 不再出现 | `backups-restore`：“backups.list 带序号与 ID…”、“恢复 MCP 投影…”、“恢复模型投影”、“恢复视图：走 restoreView，恢复前先备份当前视图”、“sync --restore、harness restore 与新入口的结果一致”；I-001：`render-restore-output`（逐条打印，无下标与数组）与基线 `17-harness-restore`、三个 `02-init-apply`；I-003：`harness-lock-merge` 的“harness 恢复回到投影前的配置（I-003，方案 A）”、`two-agents-isolation` 的锁模型断言、`legacy-output` 第 24 条的新输出 | 通过 |
| 8. 保留命令的输出与 30 条基线、21 个三 Agent 基线逐字节一致；例外由测试固定并写明原因；桌面端 IPC 特征测试不改即通过 | C6 检查点：`capture.sh`、`capture-agents.sh` 与冻结基线 `diff -r` 无差异；重新冻结的文件与原因见 C1–C6 各检查点（BREAKING 的 `init`、`store prune`、`list`、`why`、`doctor`，无参帮助，I-001、I-003 修复后的恢复输出）；`legacy-output` 对照改动前的夹具，`HELP_CHANGED` 与删除的用例逐条写明原因；`api-characterization`、`api-harness-characterization` 本变更未修改（`git log 81b3a6f..HEAD -- test/api-*characterization.test.ts` 为空）且通过 | 通过 |
| 9. 所有新命令支持 `--json` | `cli-json` 的“--json：registry-foundation 的新命令”5 条：install、update、uninstall、import、store orphans、`list --scene/--agent/--effective`、restore、`doctor --fix` 的成功输出与异常时的 `ok:false`；`doctor --fix` 按设计不抛出，断言损坏作为错误项报告；`health-check`、`health-fix` 的 `--json` 用例 | 通过（`doctor --fix` 无 `ok:false` 情形，见 7.5 行） |
| 10. 沙箱走查：覆盖四个环境变量，不触碰真实 Agent 目录 | `node .viberigor/changes/registry-foundation/evidence/walkthrough.mjs` 退出码 0，10 步 44 条断言全部通过，每步后真实目录 22 处监视位置未变（见 8.1 行）。进程内测试经 `test/_cli.ts` 显式传入临时 `home` 与空的 `env`，`static-guards` 保证只有入口文件读取 `homedir()` 与进程环境，因此不会落到真实目录；四个环境变量只在走查与以子进程运行的测试里覆盖 | 通过 |

## 未覆盖的范围

- **按用户决定记为后续**：30 条命令行基线与 21 个三 Agent 补充基线中，没有重新冻结过的条目不在 `npm test` 里重放，只由 `capture.sh`、`capture-agents.sh` 加 `diff -r` 保证（规格一致性 WARNING 1）。
- 没有验证、也没有改的：
  - 残留写锁接管的竞态（M6）；拿不到写锁时阻塞 Electron 主进程最多 5 秒（M7）。
  - 本地 ZIP 没有读入大小上限（M8a）。
  - 保留清理时某份备份正被占用：代码跳过，留到下次，没有测试。
  - 恢复其他 Agent 的视图备份只用 claude-code 测过；预览对投影文件只给出路径，不给出内容差异。
  - 其他项目的 `.skills.toml` 无法检查（D7、D11 已声明）。
  - 没有启动桌面应用做手工检查；没有性能测量。
  - GitHub 下载只用本地服务模拟，没有访问真实的 api.github.com。
- 范围外问题：I-010（`smol-toml` 安全公告）、I-011（注册表根目录的悬空链接让读取注册表的命令失败）。

## 交付

### 规格同步（2026-12-12，`vr-spec-sync`）

- 新建四份正式规格（增量全部为 ADDED）：`skill-lifecycle` 20 条需求、`skill-inventory` 9 条、`health-check` 8 条、`backup-restore` 8 条。
- `sdk-client` 两条 MODIFIED：“公开表面分稳定与实验两级”加入 `backups` 分组与对应场景；“现有命令行输出不变”写明本变更的例外，增加“旧 list 的输出仍可得到”场景，原有场景按增量改写，其余 6 条需求不变。
- 同步前核对：`backup-restore` 的“harness 恢复回到投影前的配置”原写“锁中的场景、项目根、模型、目标文件与受管条目取最近一次投影的值”，与实现不符（锁不写场景与项目根；切换 harness 时没有投影的一侧保留原记录，见 D9 的实现补充）。增量与正式规格同时改为与实现一致的措辞，行为不变。
- 重新冻结的基线条目（`init --apply`、`list`、`why`、`doctor`、`store prune`、`harness restore`、无参帮助）都在 `sdk-client` 写明的例外之内。
- 自检：没有残留的增量标题；每条需求都有 SHALL/MUST 与带 WHEN、THEN 的场景；同一份规格内没有重名。

### 变更说明

项目没有 CHANGELOG，按流程写在这里。

**改了什么**

- 新命令 `install <来源>`：从本地目录、ZIP 文件或地址、GitHub 仓库（可带子路径）装入技能。默认只预览，`--apply` 才写入；写入是原子的，失败不留半成品；每个版本记录来源与内容哈希（注册表根目录的 `.skills-sources.toml`）。
- 新命令 `update`：重新读取原来源（GitHub、本地路径），按内容哈希判断有无更新；`--apply` 并点名技能才执行，执行前先备份。ZIP 来源只提示重新 `install`。
- 新命令 `uninstall <名>[@版本]`：注册表里有多个版本时必须写版本；任一 Agent 或当前项目仍订阅时拒绝，`--force` 才执行；删除前备份。
- 新命令 `import`：把已有视图里的技能复制进注册表（原 `init --apply` 的吸入功能），原视图不动。
- 新命令 `restore`：无参数列出全部备份（视图、MCP 投影、模型投影、卸载与更新前的技能备份），`restore <序号或 ID>` 先预览，`--apply` 恢复。
- `doctor` 改为健康检查：配置、视图链接与副本、Agent 目录、投影文件是否被外部改动、依赖扫描；`--fix` 只重建悬空链接、刷新过期副本，先备份视图，不删除任何东西，不改配置与注册表。
- `list` 以注册表为主，显示版本、来源、在哪些 Agent 生效与链接状态，支持 `--scene`、`--agent`、`--orphans`；`why` 显示来源、订阅、生效位置与依赖，找不到时说明原因，来源配置显示真实路径（I-008）。
- 修复 I-001：`harness restore`、`sync --restore` 不再打印数组下标与数组。修复 I-003：同一 harness 连续投影后，`harness restore` 回到第一次投影前的配置；目标文件被删除后再投影，不会用过时的备份覆盖。
- SDK：新增实验分组 `backups`；`registry` 分组新增 `install`、`update`、`uninstall`、`import`（`install`、`update` 为异步）；`doctor` 分组新增 `check()`、`fix()`。稳定分组不变。新增运行时依赖 `fflate`。

**对使用的影响（BREAKING）**

- `init` 只做首次引导（建配置、建 `general`、检测 Agent）；`init --apply`、`init --project` 不再吸入技能，只提示改用 `import`。
- `store prune` 改名 `store orphans`（也可用 `list --orphans`），只列出孤立版本，不再提供删除；旧名保留为别名并多一行提示。删除技能只走 `uninstall`。
- `list`、`why`、`doctor`、无参帮助的输出改变。需要原来三组（全局、项目、有效）的列表，用 `list --effective`，输出与原 `list` 相同。SDK 的 `doctor.run()` 结果不变。
- 其余命令（`sync`、`use`、`add`、`remove`、`harness`、`mcp` 等）的参数、输出与退出码不变；桌面端 IPC 名称与返回结构不变。

**升级时注意**

- 视图、MCP 投影与模型投影的备份，每个目标只保留最近 20 份：升级后第一次产生新备份时，更旧的会被删除（`harness.lock` 引用的、本次命令用到的不删）。需要长期保留的旧备份，升级前另行复制。
- `harness.lock` 增加可选字段 `mcp_digest`、`model_digest`，`schema` 仍为 `"1"`，旧版本读取不受影响。升级前写下的锁没有这两个字段，`doctor` 对投影报告“无法判断”，重新执行一次 `harness use` 即可检查。
- 注册表根目录会出现 `.skills-sources.toml`、`.skills-sources.lock`（写入时短暂存在）、`.backups/` 与安装暂存目录；新版本跳过所有点开头的名字。已有的技能没有来源记录，`update` 不会跟踪它们；用 `install` 从来源再装一次（内容相同时只补写来源记录，不动版本目录）。
- 脚本里调用 `init --apply` 吸入技能的，改为 `import --apply`。

### 交付状态

| 步骤 | 状态 | 链接或说明 |
|---|---|---|
| 正式规格已同步 | 已完成 | 见上文“规格同步” |
| 推送 | 已完成 | 用户 2026-12-12 同意，推送到远程分支 `feature/registry-foundation` |
| PR | 已创建 | [Jin-sjh/skill-registry#3](https://github.com/Jin-sjh/skill-registry/pull/3)，由用户在网页上创建（本机没有 `gh`，内置浏览器未登录 GitHub，Claude in Chrome 未连接），描述按 PR 模板 |
| 合并 | 已完成 | 用户合并，合并提交 `854136b`（2026-12-12 核对 `origin/main` 包含 `946c169`） |
| 发布 | 未做 | 项目没有发布流程要求，未经用户要求不发布 |
| 发布后验证 | 未做 | 没有发布 |

本任务记下的范围外问题：I-001、I-003、I-008 已在本变更修复（I-001：任务 7.4；I-003：任务 2.7；I-008：任务 5.3），合并后关闭；I-009 未处理（建议由 `scene-model` 处理）；I-010、I-011 为本任务新记，用户 2026-12-12 决定暂缓，留到下一个任务的阶段 6 再问。
