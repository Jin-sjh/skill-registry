# Verification

## C0 冻结基线（2026-12-10）

环境：Windows 11，Node v24.21.0，本机**没有创建 symlink 的权限**（junction 可建），所以基线输出里的链接落地全是 `copy(…，symlink 不可用，已复制)`。基线脚本的路径写死在 `C:/Users/018720/...`，比对只在同一环境内进行。沙箱：USERPROFILE、HOME、APPDATA、LOCALAPPDATA 全部覆盖到临时目录，并清除 `CODEX_HOME`、`CLAUDE_CONFIG_DIR`、`CODEBUDDY_CONFIG_DIR`、`SKILLS_AGENT_BY_APP`；未触碰真实的 `~/.claude`、`~/.codex`、`~/.codebuddy`。

### 1.1 基线脚本
- `capture.sh` 加固：固定 `SKILLS_AGENT=workbuddy`，覆盖四个 profile 变量，清除三个配置目录变量；末尾新增第 30 条“无参帮助”（放在最后，原 01–29 的文件名不变）。
- 改动前的旧脚本在未改代码上重采，与已提交的 29 条逐字节一致（`diff -r` 为空）；新脚本重采，01–29 仍与已提交基线一致，仅多出 `30-help-noargs.txt`，已加入 `out/`。

### 1.2 / 1.3 / 1.5 特征测试（在未改动的业务代码上通过）
- `test/profiles-snapshot.test.ts`：内置 7 个 Agent 与含自定义、同名覆盖的 `agents.toml` 的 profile 全字段快照。
- `test/config-paths-contract.test.ts`：9 个 Agent（含自定义与未知名）下 `config.ts` 路径常量快照，并断言 `CODEX_HOME` 不改变路径。
- `test/materialize-text-branches.test.ts`、`test/harness-text-branches.test.ts`：`materialize`/`restoreView`/`projectMcp`/`projectModel`/`harnessRestore` 每个输出分支的整句文字快照。业务代码尚无 `fsOps`，用 `vi.mock('node:fs')` 控制 `symlinkSync` 来驱动成功与失败分支。
- `test/detect-equivalence.test.ts`：七种主目录布局下“已检测到”结果的写死期望（C1 把 `detect` 换成新实现后须仍成立）。

### 1.4 补充基线与测试基数
- `capture-agents.sh`（`out-agents/`，21 个文件）：`claude-code`、`codex`、`codebuddy` 各 7 条（`init` 预览、`init --apply`、`add`、`sync`、`list`、`harness add`、`harness use --dry-run`）。连续采两次，逐字节一致。其中 `init --apply` 的输出带有已知的 I-001 缺陷（多出下标与数组），按现状冻结。
- `npm run build` 通过。`npm test`：19 个文件，170 通过、2 跳过、0 失败（其中 31 个是本检查点新增的，改动前为 139 通过、2 跳过）。**跳过数基数 = 2**，两个都是依赖真实 symlink 权限的 `materialize.test.ts` 用例。

## C1 上下文与适配描述（2026-12-10）

纯加法：新增 `src/adapters/{schema,evidence,load,detect}.ts`、`src/adapters/builtin/*`、`src/agents/resolve.ts`、`src/sdk/context.ts`；`profiles.ts` 改为由适配描述派生，`service/agents.ts` 改为转发加单例状态。`agent.ts`、`config.ts` 的常量仍在，值与新派生值由对照测试证明一致。

- **profile 派生等价**：`profiles-snapshot` 的 12 条快照（内置 7 个 + 含自定义与同名覆盖的 `agents.toml`）与 `config-paths-contract` 在改造后**未更新任何快照**即通过，即输出逐字段不变。
- **buildContext**：`test/context-paths.test.ts` 在 9 个 Agent（含自定义与未知名）下与 `config.ts` 常量逐项相等；`CODEX_HOME` 等三个变量不改变路径；`projectRoot` 只来自参数。
- **检测等价**：`detect-equivalence` 在 5 种布局下对全部内置与自定义 Agent 断言新 `isDetected` = 旧 `isInstalled`；内置描述显式写的 `detect.dirs` 与旧规则推导目标逐 Agent 一致；可执行文件只作附带证据（PATH 里有 `claude` 而无 `.claude` 时仍未检测到，且不执行任何程序）。
- **证据校验**：`adapter-evidence` 校验每个已声明的面有证据与来源、`workbuddy/gemini/copilot/trae` 全为未验证、`codebuddy` 新增声明全为二手来源（待复核）、`codex` 的 `auto` 不含 junction 且 `~/.agents/skills` 仅作 `alternatives`、默认链接风格与改动前一致。
- **叶子模块边界（D4）**：`service-agents-boundary.test.ts` 已改写——`agents/resolve.ts` 的闭包只能落在 `agents/resolve.ts` 与 `adapters/*`（外部依赖只能是 `node:*` 与 `smol-toml`）；负向检查：故意引入 `agent.js`、`config.js`、`sdk/client.js`、`profiles.js` 时必须被发现；`main.ts` 静态闭包含 `agents/resolve.ts` 且不含 `sdk/index.ts`。`main.ts` 已改为直接 import 叶子文件。
  - 与设计的一处差异：设计写“只依赖 `adapters/builtin/*`、`schema.ts`”，实际还需要 `adapters/load.ts`（读 `agents.toml`）与 `adapters/detect.ts`，这两者同样不依赖 `config.ts`/`agent.ts`/`profiles.ts`，边界测试按 `adapters/*` 整体放行。为避免依赖 `profiles.ts`，`AgentProfile` 等类型定义移到 `adapters/schema.ts`，`profiles.ts` 重新导出。
- **基线**：重采 30 条基线与三个 Agent 的 21 个补充基线，与 C0 逐字节一致（`diff -r` 为空）。
- **探针**：`probe-startup.mjs` 9 个情形通过，失败 0（真实 Electron，沙箱四个环境变量覆盖）。
- **测试**：`npm run build` 通过；`npm test` 21 个文件，210 通过、2 跳过（基数不变）、0 失败。
  - 新增 `vitest.config.ts`（`testTimeout`/`hookTimeout` 30 秒）：刚构建完的冷启动下，`vi.resetModules()` 后重新加载模块链的用例偶发超过默认 5 秒而失败（观察到一次 4 条超时，复跑与放宽后全部通过）；只放宽判定，不改断言。

## C2 低层参数化与双上下文隔离（2026-12-10）

- **低层模块改为显式路径**：`config.ts` 不再 import `agent.ts`，路径常量删除；`loadConfig`/`saveConfig` 的路径、`resolveRegistryDir(dirs, cfg)`、`projectViewDir(root, projectViewName)` 改为显式参数。`lock.ts`、`materialize.ts`（视图目录必填，`marker` 默认 `'SKILL.md'` 字面量）、`harness.ts`（`lockPath` 必填）、`registry.ts`（全部函数显式接收 registry 目录，`migrateLegacyRegistries(dryRun, cfg, shared, profiles)`）、`doctor.ts`（`doctor(registryDir)`）、`resolver.ts`（技能列表改为必传，不再自己读 registry）同样处理。
- **兼容层**：新增 `src/legacy/compat.ts`，旧的路径常量与无参签名全部集中在此，按 `agent.ts` 解析出的 Agent 构造一个默认上下文（首次调用时构造并缓存）。`index.ts`、`electron/api.ts`、`service/*` 把这些名字的 import 改到兼容层，调用代码本身没改。兼容层的常量仍是加载时求值（由 `agent.ts` 决定 Agent，与改造前一致），所以没有做“惰性求值”的测试，改为测试常量与默认上下文逐项相等、默认上下文只构造一次。
- **守卫**：`grep` 核对 `config/lock/registry/doctor/materialize/harness/resolver` 七个低层文件不再引用任何路径常量、`agent.ts`、`allProfiles` 或兼容层（唯一命中是一行注释）。
- **快照未更新**：`config-paths-contract`、`context-paths`、`profiles.test` 改为从兼容层取常量，C0 的 9 条路径快照**未更新即通过**。
- **新增测试**：`legacy-compat`（5）、`registry`（4，registry 与 doctor 此前没有专门测试；旧的专属 registry 为扁平结构 `<name>/SKILL.md`，测试按实际结构写）、`two-agents-isolation`（1，验收 3：`claude-code` 与 `codex` 两个主目录，交错四轮调用配置、registry、视图备份与物化、锁、MCP 与模型投影、harness.lock 的全部写入路径，每轮前后对另一个主目录做内容指纹比对，完全不变）。
- **基线**：30 条基线与 21 个补充基线与 C0 逐字节一致。
- **探针**：`probe-startup.mjs` 9 个情形通过，失败 0。
- **测试**：`npm run build` 通过；`npm test` 24 个文件，220 通过、2 跳过（基数不变）、0 失败；IPC 特征测试（`api-characterization`、`api-harness-characterization`、`api-agents`）全部通过。

## C3 服务层与 client（2026-12-10）

- **结果类型与错误**：新增 `src/sdk/result.ts`（动作条目 `{ code, message, path?, label? }` 与句式归类）、`src/sdk/errors.ts`（`SdkError`：`CONFIG_PARSE`、`PROJECT_CONFIG_PARSE`、`LOCK_CORRUPT`、`PATH_UNSAFE`、`INTERNAL`）。`loadConfig`、`loadProjectConfig` 解析失败与 `readHarnessLock` 损坏时改抛 `SdkError`，`message` 与改造前逐字相同，所以桌面端返回给界面的错误文字不变。
- **服务层改接上下文**：`service/{sync,subscriptions,harness,mcp,context}.ts` 全部改为第一个参数接收 `AgentContext`，路径来自 `ctx.paths`，项目根来自 `ctx.projectRoot`，不再 import 兼容层与 `agent.ts`。
- **补齐流程**：新增 `service/registry.ts`（init、list、why、孤立版本、doctor）、`service/harness-admin.ts`（harness 增删改查）、`service/settings.ts`（mode/link/share 与状态概览）；`service/mcp.ts` 加 `listDefinitions`，`service/subscriptions.ts` 加场景增删。`index.ts` 与 `electron/api.ts` 里对应的配置读写全部搬入服务层，入口只剩参数解析与渲染。两端的现有差异用参数保留：
  - harness 加入未注册的 MCP：命令行提示后照样加入，桌面端拒绝且不写配置（`requireDefined`）；
  - why：桌面端显示来源配置，命令行显示 `(未知)`（`withSource`，记为 I-008，不修）；
  - 删除订阅：桌面端总是写回（`alwaysSave`，沿用 C0 前的服务层参数）。
  I-001（`forEach(log)` 多输出下标与数组）在入口保留，I-002、I-003 未动。
- **createClient**：新增 `src/sdk/client.ts` 与 `src/sdk/index.ts`。分组：`agent`、`sync`、`settings` 标“稳定”；`scene`、`registry`、`harness`、`mcp`、`doctor` 标 `@experimental`；`links` 在 C5 加入。`agent.info()` 返回名称、路径、各面证据状态与告警（自定义配置目录不跟随；存在其他 Agent 的 `config.toml`）。`sdk/index.ts` 未加入 `package.json` 的 `exports`（C6）。
- **静态守卫**：`test/static-guards.test.ts` 检查 `service/*`、`sdk/*` 的传递 import 闭包不含 `legacy/compat.ts`、`agent.ts`、`profiles.ts`，且不读 `process.cwd()`、不调用 `console`。守卫第一次运行就报出 `harness.ts` 对 `profiles.ts` 的类型 import（运行时会被擦除），改为从 `adapters/schema.ts` 引入；测试里另用虚拟违规 import 验证守卫会失败。
- **测试**：新增 `sdk-result-shape`（38，含“C0 逐分支快照中每个动作句子都有归类”）、`sdk-client`（8，含全部 client 方法依次调用的返回结构快照、两个 client 交错调用互不串扰）、`static-guards`（3）。
- **基线**：30 条基线与 21 个补充基线与 C0 逐字节一致；C0 逐分支文本快照未更新即通过。
- **探针**：`probe-startup.mjs` 9 个情形通过，失败 0。
- **整体**：`npm run build` 通过；`npm test` 27 个文件，269 通过、2 跳过（基数不变）、0 失败。

**与 tasks / design 的出入**

1. 动作条目的 `code` 不是由 `materialize`、`harness` 生成，而是 `sdk/result.ts` 按句式归类，低层模块仍返回句子。这样低层返回类型和 C0 的逐分支快照都不用动；代价是新增句式时要同步归类表，由上述“每个句子都有归类”测试守住（未归类得到 `other`，测试失败）。
2. doctor 的服务函数放在 `service/registry.ts`，没有单独建 `service/doctor.ts`。
3. 新服务函数的返回结构测试通过 client 快照覆盖（每个 client 方法都调用了对应的服务函数），没有为每个服务函数另写测试。
4. `service/agents.ts` 没有改：它只剩重新导出与桌面端单例状态，没有路径依赖。
5. 命令行在配置损坏时的未捕获异常，堆栈第一行从解析器的错误名变为 `SdkError`，消息文字不变。基线不含此路径；退出码仍为 1。

## C4 入口切换、--json、默认 Agent 检测（2026-12-10）

- **命令行渲染层**：`src/index.ts` 只剩一行调用 `cli/entry.ts` 的 `runCli`；`cli/entry.ts` 只做参数解析、确定 Agent、调用 client、选择渲染器或输出 JSON；`cli/render/{io,sync,registry,harness,mcp}.ts` 负责文字，句子从改造前的 `index.ts` 逐字搬来，动作原样输出 `message`（带 `label` 的用两参数形式）。I-001 的 `forEach(log)` 在 `renderSync`（恢复视图）、`renderInit`（`--apply`）、`renderHarnessRestore` 里保留并带注释；I-008 的“来源配置: (未知)”改为在 `renderWhy` 里固定输出，SDK 结果与 `--json` 里有真实来源。
- **默认 Agent**：命令行调用叶子模块的 `resolveDefaultAgent`（不传选择文件）：显式（`--agent`、`SKILLS_AGENT`）> 按内置顺序第一个已检测到 > `workbuddy`；`SKILLS_AGENT_BY_APP` 规则不变。命令行与桌面端的运行期闭包都不再包含 `agent.ts`。无参帮助改为“默认按检测选择，兜底 workbuddy”，`out/30-help-noargs.txt` 随之更新（diff 只有这一行）。
- **--json**：全局选项，与 `--agent` 同样在入口剥离。成功输出 `{ ok: true, agent: { name, source }, command, data }`，`data` 是 SDK 返回值；业务失败（不存在、重名、用法错误 `status: 'usage'`、参数无效 `status: 'invalid'`）也在 `data` 里，退出码 0；未处理异常输出 `{ ok: false, error: { code, message } }`，退出码 1，stderr 为空。不带 `--json` 时异常照旧抛出。
- **桌面端改走 client**：`electron/api.ts` 的 `dispatch` 全部经 client 调用，IPC 方法名与 `{ ok, data }` 结构不变（三组 IPC 特征测试未改即通过）。当前 Agent 取 `main.ts` 设置的启动结果，没有时（测试）与改造前的 `agent.ts` 同规则；client 与 Agent 列表各在首次使用时构造一次并缓存（与改造前相同，进程内只解析一次 `agents.toml`）。桌面端启动状态（启动结果、选择文件路径）移到叶子模块 `agents/resolve.ts`，`service/agents.ts` 只重新导出，`main.ts` 未改。
- **client 增补**：`withProjectRoot(root)`（同一个 Agent 换项目根，不重读 `agents.toml`）、`settings.overview()`（`@experimental`，桌面端首页状态）、`scene.remove` 的 `alwaysSave`（桌面端现有行为）；harness 投影结果保留低层的 `target`、`backup` 等字段（桌面端原先就把它们传给界面），`sdk-client` 快照因此多出 4 行 `target`，已核对后更新。
- **静态守卫收紧**：`index.ts`、`cli/*`、`electron/api.ts` 的直接 import 只能来自 `sdk/index.ts`、`agents/resolve.ts`、命令行渲染层、`types.ts`（仅类型）与 Node 内置；三个运行期入口（含 `main.ts` 动态 import 的 `api.ts`）的传递闭包不含兼容层与 `agent.ts`；`src` 下除兼容层自身外没有文件 import 兼容层（只剩测试引用）。每条守卫都用虚拟违规 import 验证过会失败。验收 8 的 grep 核对：入口文件没有底层模块 import。
- **新增测试**：`cli-default-agent`（9：兜底、只有 `.claude`、已有 `.workbuddy`、显式两种写法、`SKILLS_AGENT_BY_APP`、无选择文件一级、检测结果决定读写路径、别名原样显示、无参帮助）、`cli-json`（5：38 条命令依次带 `--json` 运行、`data` 与 SDK 返回值一致、`sync --dry-run` 的动作都有 `code`、配置损坏输出 `CONFIG_PARSE` 且退出码 1、不带 `--json` 时照旧抛出）、`static-guards` 增加 4 条。
- **基线**：30 条基线（含更新后的无参帮助）与 21 个补充基线逐字节一致。
- **探针**：`probe-startup.mjs` 9 个情形（真实 Electron）通过，失败 0。
- **整体**：`npm run build` 通过；`npm test` 29 个文件，287 通过、2 跳过（基数不变）、0 失败。

**与 tasks / design 的出入，以及发现的问题**

1. **C3 引入、C4 修复的回归**：C3 让命令行 `list` 的第一行与桌面端 `getState` 的 `agent` 改为输出规范名（`--agent claude` 显示 `claude-code`，改造前显示 `claude`；大小写不同的写法同理）。基线不含别名，所以 C3 检查点没有发现。C4 的入口改为显示请求的名字，`cli-default-agent` 增加了别名与大小写两条回归测试。`4a67cb6` 单独回退时会带回这个问题。
2. 文字输出改为命令执行完后一次渲染（改造前边执行边输出）。正常路径输出相同；只有命令中途抛出未处理异常时，改造前已打印的前半段现在不会打印。基线不含此路径。
3. 无参帮助没有加入 `--json` 的说明：规格要求无参帮助只有“默认 Agent”一句变化。`--json` 的说明留给文档（C6 的 7.5）。
4. `main.ts` 仍 import `profiles.ts` 与 `service/agents.ts`（过渡形态，C6 的 7.2 改为运行期构造 client）。

## C5 链接能力（2026-12-10）

- **链接策略（6.1）**：新增 `src/linking/{fs-ops,atomic-copy,strategy}.ts`。配置 `link` 新增取值 `auto`（`types.ts` 的 `LinkMode`、`config.ts` 读取；未知值仍按 `symlink`，新建配置默认仍是 `symlink`）。`auto` 按适配描述 `link.auto[platform]`（缺省 `default`，再缺省 `symlink → copy`）依次尝试，junction 只在 `win32` 上尝试；顺序由 `sync` 服务按 `ctx.adapter` 与 `ctx.platform` 计算后传给 `materialize`。新动作句式与 code：`junction …`（`link.junction`）、`copy(symlink、junction 不可用，已复制) …`（沿用 `link.copy-fallback`）、`复制失败 …（保留原条目）`（`link.copy.failed`）、`链接失败 …`（`link.failed`）、`已清理残留 …`（`view.residue-cleaned`）。
- **原子复制（6.2）**：先在 `.<name>.tmp-<pid>-<seq>` 下准备，旧条目改名为 `.<name>.old-<pid>-<seq>`，再换入并删除旧条目；任一步失败回滚、保留原条目、记一条失败动作并继续其他技能。`materialize` 开头只清理匹配 `^\.[^/\]+\.(tmp|old)-\d+-\d+$` 的残留。`contents` 风格在默认 `symlink` 下的逐文件回退、`link = copy` 的路径均未改动。
- **链接感知的备份与恢复（6.3）**：`src/linking/backup.ts`，`materialize.ts` 重新导出原名。视图没有链接时仍用 `cpSync` 整体复制（格式与改动前相同）；有链接时真实内容照常复制，链接记入备份内的 `.skills-links.json`；恢复时先还原真实内容，再按 symlink → junction（仅 win32、目标为目录）→ 复制重建，目标不存在时输出 `悬空链接未恢复 …`（`link.dangling`）且不建链接。没有清单的旧备份按旧逻辑恢复。
- **链接状态（6.4）**：`src/linking/status.ts` 的 `linkStatus` 与 `service/links.ts`；`client.links.status(scope?)`（稳定分组）返回 `{ scope, viewDir, entries, errors }`，每项 `{ name, version, path, source, state, target? }`。`contents` 风格的真实目录、内部全是指向该版本目录的链接时也报告为 `link`。
- **真实 Windows 链接（6.5，验收 5）**：`test/real-links.windows.test.ts`（Node，5 项）与 `scripts/real-links-electron.mjs`（同一组 6 项检查分别在 Node 24.21.0 与 Electron 33.4.11 自带的 Node 20.18.3 中运行，`ELECTRON_RUN_AS_NODE=1`，子进程四个用户目录变量指向临时目录，三个 Agent 目录变量已清除）。结果：两个运行时各 6 项全部通过，包括“`rmSync` 与 prune 删除 junction 不穿透目标”。本机无 symlink 权限，`auto` 实际落地为 junction。完整输出见同目录 `evidence-real-links.txt`。
- **新增测试**：`link-strategy`（10）、`atomic-copy`（5）、`link-backup`（5，真实 junction）、`link-status`（3，含六种状态与 client）、`real-links.windows`（5）。
- **默认值未变**：`git diff HEAD -- src/adapters` 为空（各 Agent 的 `link.style` 与 `auto` 顺序未改）；`defaultConfig().link` 仍为 `symlink`（测试固定）。
- **基线**：30 条基线与 21 个补充基线逐字节一致。探针 9/9。
- **整体**：`npm run build` 通过；`npm test` 34 个文件，315 通过、2 跳过（基数不变）、0 失败。

**与 tasks / design 的出入**

1. **原子换入的范围比设计宽一点**：默认 `symlink` 下 `dir` 风格的链接本身也改为“在临时名下建好再改名换入”（设计只要求复制回退原子化）。句子不变，好处是链接或复制失败时保留原条目，不再“先删后建”。`contents` 风格在默认 `symlink` 下仍是先删后建（设计已记录的保留窗口）。
2. **`contents` 风格下的 `auto`**：symlink 一步保持“真实目录 + 内部文件链接”，任一文件链接失败则整步失败；junction 与复制按整个技能目录一个条目落地。设计没写明，这里取“symlink 成功时不改变现有风格”的解释。
3. **复制失败记为动作，不进 `SyncResult.errors`**：`errors` 非空在现有渲染里表示“解析失败、未同步”，单个技能的落地失败放在动作列表（`link.copy.failed`），不阻断其他技能。
4. **恢复时的重建顺序固定**为 symlink → junction → 复制，不读当前配置的 `link`（恢复入口没有可靠的“当前策略”，且恢复目标是回到备份时的状态）。
5. **`copy-stale` 与 `foreign` 的区分**按“目录里是否有技能标记文件”：有标记但哈希不同为 `copy-stale`，没有标记、不是目录、或链接指向别处为 `foreign`。没有借助锁文件判断“是否由本系统创建”。
6. **C0 特征测试 `materialize-text-branches` 调整了模拟**：原模拟的 `symlinkSync` 成功时什么也不建，新的“改名换入”会因 ENOENT 失败；改为在目标处放一个占位目录。快照期望一行未改。
7. **桌面端设置接受 `auto`**：IPC `setSettings` 现在会原样保存 `auto`（原先会被改写为 `symlink`）；界面没有新增选项。
8. 命令行没有新增 `links` 命令（任务未要求）；`client.links.status` 可经 SDK 调用。

**真机验证门禁（不阻塞合入）**：要把默认 `link` 改为 `auto`，或把 `claude-code`/`codex` 的 `link.style` 改为 `dir`，仍需用户在自己的机器上对 `zz-link-probe` 一类的临时技能做 symlink、junction、复制三种落地，并在该 Agent 新会话中确认能列出和调用。本变更没有做这一步，也不修改任何默认值。

## C6 收尾（2026-12-10）

- **删除加载期副作用与兼容层（7.1）**：删除 `src/agent.ts`、`src/profiles.ts`、`src/legacy/compat.ts`。`profiles.ts` 也删了，因为它在模块加载时读取 `homedir()` 与 `agents.toml`；需要旧 `AgentProfile` 形态的地方改用 `adapters/load.ts` 新增的 `profileFor(name, home)` 与 `agents/resolve.ts` 的 `knownProfiles(home)`、`builtinOrder()`。测试迁移：
  - `legacy-compat` 整个删除；`service-agents-boundary` 删除“与 agent.ts 解析一致”的对照（`explicitAgent` 规则含 `SKILLS_AGENT_BY_APP` 自锁仍由 `service-agents` 覆盖）；`context-paths` 删除“与旧常量逐项相等”的对照。
  - `config-paths-contract` 改由 `buildContext` 取同一组路径，**C0 冻结的快照未改即通过**，说明九个 Agent 的路径契约不变；“CODEX_HOME 等不改变路径”改为向 `buildContext` 注入这三个变量。
  - `profiles-snapshot`、`profiles-custom-case`、`detect-equivalence` 改为显式 home 的等价调用，**快照未改即通过**；`profiles` 改在临时 home 下计算（原先 `loadConfig()` 会读取真实配置文件，只读）。
  - `harness`、`harness-text-branches`、`lock` 用 `profileFor(name, homedir())`，与原 `resolveProfile` 等价。
  - 核对：`grep -rn "AGENT_PROFILE\|AGENT_NAME\|CONFIG_PATH\|VIEW_DIR" src` 无命中。
- **`main.ts` 运行期确定 Agent（7.2）**：改为 `resolveDefaultAgent({ argv, env, choiceFile })`，结果交给 `api.ts`，`api.ts` 首次调用时构造 client。没有模块在加载时读取 Agent 之后，`main.ts` 不再写 `SKILLS_AGENT` / `SKILLS_AGENT_BY_APP` 环境变量；旧版本留下的标记仍按原规则识别。“选择后重启”不变。探针 9/9 通过，包括 (c2) 用户自己设置的 `SKILLS_AGENT`、(e) 界面切换后重启生效并可再次切换。
- **对外导出（7.3）**：`package.json` 新增 `exports`（`.` → `dist/sdk/index.js` 与 `.d.ts`）、`types`，`files` 排除 `dist/electron/**/*.d.ts`；`main`、`bin` 未动；`tsconfig.json` 开启 `declaration`，预加载脚本的构建（`tsconfig.preload.json`）通过。`test/sdk-exports-smoke`（4）：入口字段、导出函数、稳定性标注、经包名自引用调用 `createClient`。仓库根目录 `node -e "import('skill-registry-cli')"` 得到 11 个导出。桌面端冒烟：探针真实启动 Electron 9 次均正常。
- **静态守卫（7.4）**：`static-guards` 新增四条并改写两条。src 与 test 都不再 import 已删除的模块；进程全局（`process.cwd()`、`homedir()`、`process.env`、`process.argv`）只在入口文件读取，其他文件只能作为可选参数的缺省值读取，且任何非入口文件都不在模块加载时读取；每条都有虚拟违规的反向检查。
- **文档（7.5）**：README 补充 `link = auto` 与原子复制、链接感知备份；多 Agent 一节改为内置七个、默认按检测选择及用 `--agent`/`SKILLS_AGENT` 固定；新增第 17 节 `--json` 与 SDK。
- **检查点（7.6）**：`npm run build` 通过（先清空 `dist`，确认没有旧产物残留）；`npm test` 34 个文件，297 通过、2 跳过、0 失败；30 条基线与 21 个补充基线逐字节一致；探针 9/9；真实链接脚本两个运行时各 6 项通过。

**与 tasks 的出入**

1. **7.4 的允许范围比任务文字宽**：任务写的是只允许 `cli/entry.ts`、`electron/main.ts` 与 `findProjectRoot` 的缺省参数。实际允许读取的入口文件还包括 `index.ts`（一行把 `process.argv` 交给 `runCli`）和 `electron/api.ts`（桌面端主进程的接口层：项目根缺省用 `process.cwd()`、测试时没有启动结果的兜底、Agent 来源显示）。作为缺省参数读取的还有 `sdk/context.ts`、`sdk/index.ts`、`agents/resolve.ts`、`adapters/detect.ts`：它们是公开函数，调用方不传 `home`/`env` 时需要一个缺省值。守卫保证这些读取只出现在 `?? 缺省值` 或参数缺省值的位置，且不在加载时发生。
2. **规格校验没有单独运行 `vr-spec-verify`**：按下表逐条核对了验收 1 至 8 的证据，没有另起一轮独立的规格校验。

**验收 1 至 8 的证据汇总**

| 验收 | 证据 |
|---|---|
| 1 构建与测试 | 每个检查点 `npm run build` 通过；C6 为 297 通过、2 跳过（基数不变）、0 失败 |
| 2 CLI 基线 | 30 条基线（C4 起无参帮助一句已更新）与 21 个补充基线在 C1 至 C6 每个检查点逐字节一致 |
| 3 两个 client 互不串扰 | `sdk-client`“两个 client 交错调用互不串扰”、`two-agents-isolation`、`context-paths`“两个 context 互不影响” |
| 4 适配描述与自定义 Agent | `adapters/builtin/{claude-code,codex,codebuddy}.ts`；`adapter-evidence`、`profiles-snapshot`（快照未变）、`profiles-custom-case` 与 `context-paths`（只靠 `agents.toml` 接入的 `MyAgent`） |
| 5 链接 | C5：`link-strategy`、`atomic-copy`、`link-backup`、`real-links.windows`，以及 `scripts/real-links-electron.mjs` 在 Node 与 Electron 运行时的输出（`evidence-real-links.txt`）；默认 `symlink` 下基线不变 |
| 6 `--json` | `cli-json`：38 条命令都输出合法 JSON，`data` 与 SDK 返回值一致 |
| 7 默认 Agent | `cli-default-agent`：只有 `.claude` 时为 `claude-code`，来源为 `detected`（`--json` 的 `agent.source`） |
| 8 导出入口与入口文件 | `exports` 与类型声明（`sdk-exports-smoke`）；`grep -n "materialize\|lock\|harness" src/index.ts src/electron/api.ts` 没有 import 命中；`static-guards` 守住入口只经 SDK |

**未做项**

- **真机验证门禁**：把默认 `link` 改为 `auto`，或把 `claude-code`/`codex` 改为整目录链接之前，需要用户在自己的机器上确认对应 Agent 能识别。本变更不修改默认值。
- **Codex 实机验证**：Codex 的技能目录与 junction 支持仍按文档与推断标注。
- **CodeBuddy 原页复核**：新增声明的证据为二手来源，标为待复核。
- **推送与 PR**：未推送，等用户明确同意。

## 规格一致性（2026-12-10，vr-spec-verify）

### Verification Report: agent-adapter-sdk

| 维度 | 状态 |
|---|---|
| 完整性 | 任务 42/42 完成；三份增量规格共 22 条需求（全部为 ADDED），22 条都找到实现 |
| 正确性 | 22/22 条需求有对应实现与测试；46 个场景中 43 个有测试覆盖，3 个有出入（见 WARNING 1、2、3） |
| 一致性 | 设计决策基本遵循；2 处实现与规格字面不一致（WARNING 4、5），3 处设计文字需要补齐（SUGGESTION） |

本节只读文档、检索代码，没有重跑测试；运行证据见 C0 至 C6 各节。另做了一次补充核对：在临时的“另一个项目”里经 junction 引用本包，`tsc --strict --moduleResolution nodenext` 类型检查通过，并实际调用了 `createClient`、`links.status`（对应“入口可被引用”场景）。

### CRITICAL

无。

### WARNING

1. **场景未覆盖：新增 Agent 只写描述（agent-adapters）**。现有测试覆盖了自定义 Agent 的识别、检测、路径与大小写（`profiles-custom-case`、`context-paths`、`detect-equivalence`），但没有一条测试用 `--agent <自定义名>` 实际完成一次同步。建议在 `test/cli-default-agent.test.ts` 增加一例：写入只含 `view_dir` 的 `agents.toml`，运行 `--agent MyAgent sync`，断言视图目录出现技能。
2. **场景未覆盖：设置了 CODEX_HOME（agent-adapters）**。实现对三个变量一视同仁（`src/sdk/client.ts:90`），但告警测试只用了 `claude-code` 与 `CLAUDE_CONFIG_DIR`（`test/sdk-client.test.ts:82`）；`CODEX_HOME` 只验证了路径不变（`test/config-paths-contract.test.ts`），没有验证 `codex` 的告警。建议在 `test/sdk-client.test.ts` 增加 `codex` + `CODEX_HOME` 一例。
3. **实现可能偏离规格：业务失败不抛出（sdk-client）**。场景写的是“对不存在的技能执行移除 → 返回 status 为不存在”；实际 `scene.remove` 对未订阅的技能返回 `status: 'ok'`（`src/sdk/client.ts:169-171`、`src/service/subscriptions.ts:45`），这是为了保持改动前的命令行输出（照样打印“已从…移除”）。其他业务失败（`harness use` 不存在、`mcp remove` 不存在、重名、用法错误）都按 `status` 返回且不抛出（`test/cli-json.test.ts:88-99`）。建议二选一：给结果加一个不影响文字输出的标记（如 `removed: false` 或 `status: 'not-subscribed'`，渲染层仍输出原句），或把规格场景改为“对不存在的 harness 执行 use”。
4. **实现可能偏离规格：恢复时“按当前策略”重建链接（view-linking）**。`src/linking/backup.ts` 的 `relink` 固定按 symlink → junction（仅 win32、目录）→ 复制重建，不读配置的 `link`，也不看适配描述的 `auto` 顺序（例如 `codex` 本不应使用 junction）。建议在 `service/sync.ts` 的恢复路径把 `autoOrderFor(ctx.adapter, ctx.platform)` 传给 `restoreView`，或把规格改为“按固定顺序重建”。
5. **实现可能偏离规格：`foreign` 的判定（view-linking）**。规格定义 `foreign` 为“同名但不是本系统创建”；`src/linking/status.ts` 用“目录里是否有技能标记文件”区分，用户自己放的、含 `SKILL.md` 的同名目录会被报告为 `copy-stale` 而不是 `foreign`。建议用锁文件（`.skills.lock` 记录了本系统写入的条目）判断是否由本系统创建，或在规格里写明这一近似。

### SUGGESTION

1. `design.md` D6 写的是“原子复制只用于复制回退”；实现把默认 `symlink` 下整目录风格的链接本身也改成了“临时名下建好再换入”（`src/linking/strategy.ts`、`src/materialize.ts`）。行为更安全、输出不变，建议把 D6 的文字改为实际范围。
2. `design.md` 没有写明 `contents` 风格在 `link = auto` 下的处理（symlink 一步保留逐文件链接，junction 与复制按整个目录）。建议在 D6 补一句，与 `src/linking/strategy.ts` 顶部注释一致。
3. 任务 7.4 的文字只允许入口文件读取进程全局；实际守卫（`test/static-guards.test.ts` 的 `PROCESS_GLOBAL_ENTRIES` 与 `PROCESS_GLOBAL_DEFAULTS`）还允许 `index.ts`、`electron/api.ts`，以及四个公开函数的缺省参数。建议在 `design.md` D1 写明这条规则，让后续变更有据可依。

### Assessment

无 CRITICAL。有 5 条 WARNING、3 条 SUGGESTION。WARNING 1、2 只需补测试；WARNING 3、4、5 要么改代码，要么改规格的字面，需要决定方向后再归档。

### 规格一致性问题的处理（2026-12-10）

用户决定 5 条 WARNING 都按建议改代码、3 条 SUGGESTION 都补进设计。

1. **自定义 Agent 只写描述**：补测试（`test/spec-gaps.test.ts`）。`agents.toml` 只写 `name` 与 `view_dir`，用 `--agent MyAgent --json sync` 完成同步，两个技能出现在视图目录，该 Agent 也出现在 `agent.detect()` 列表里。
2. **CODEX_HOME**：补测试。`codex` 设置 `CODEX_HOME` 后路径与未设置时相同，`agent.info()` 的告警里有“当前版本不跟随”一条；未设置时没有。
3. **移除未订阅的技能**：`removeGlobal` / `removeProject` 返回原先是否在订阅里；`scene.remove` 此时返回 `status: 'not-subscribed'`（字段与 `ok` 相同，配置照旧保存、视图照旧同步）。命令行文字不变（仍打印“已从全局场景 general 移除 ghost”），`--json` 带出新状态；桌面端只用日志，界面不变。
4. **恢复按当前策略重建链接**：`restoreView(bak, view, order)` 改为接收尝试顺序；`sync` 服务按配置给出：`copy` → 复制（新句式“已按复制策略恢复 …”），`symlink` → symlink、复制，`auto` → 适配描述的顺序（`codex` 不含 junction）；配置无法读取时按 `symlink`，恢复本身仍不依赖配置。新增测试：`link = copy` 恢复为复制、`codex` 在 `auto` 下恢复不出现 junction、只给 `['symlink','copy']` 时不建 junction。
5. **`foreign` 判定**：`links.status` 读取视图对应的 lock（全局 `.skills.lock`、项目 `<root>/.skills.lock`，新增 `lock.ts` 的 `readLockedNames`）。含标记文件但内容不一致的目录，lock 里有它为 `copy-stale`，没有（或没有 lock）为 `foreign`；lock 无法解析时抛出 `LOCK_CORRUPT`。新增测试：同步过的副本被改动 → `copy-stale`，用户自己放的同名目录 → `foreign`，lock 损坏 → `LOCK_CORRUPT`。
6. **设计补齐**：`design.md` D1 写明进程全局的读取位置；D6 写明原子换入的实际范围、`contents` 风格在 `auto` 下的处理、恢复时的策略、`copy-stale` 与 `foreign` 的 lock 依据，以及单技能失败记为动作而不进 `SyncResult.errors`。

复核：`npm run build` 通过；`npm test` 35 个文件，308 通过、2 跳过、0 失败；30 条基线与 21 个补充基线逐字节一致；探针 9/9；真实链接脚本两个运行时通过。5 条 WARNING 与 3 条 SUGGESTION 均已关闭，无 CRITICAL。

## 交付（2026-12-11）

### 规格同步

三份增量规格全部为 ADDED，正式规格里原来没有这三个能力，同步时新建（`vr-spec-sync`）：

- `.viberigor/specs/agent-adapters/spec.md`：6 条需求（适配描述、只靠描述接入自定义 Agent、证据等级、位置只声明不写入、检测规则不变、自定义配置目录只告警）。
- `.viberigor/specs/sdk-client/spec.md`：8 条需求（按 Agent 与项目创建 client、结构化结果、稳定与实验两级、入口只经 SDK、命令行输出不变、`--json`、按检测选择默认 Agent、提示其他 Agent 的配置）。
- `.viberigor/specs/view-linking/spec.md`：7 条需求（默认链接行为不变、可选 `auto`、原子复制、备份恢复保留链接、删除链接不触及目标、链接状态查询、启用新默认值需要真机验证）。

自检：没有残留的增量标题；每条需求都有 SHALL/MUST 与至少一个带 WHEN、THEN 的场景；同一份规格内没有重名。现有的 `desktop-agent-selection` 不受影响：它的“应用自己写入的环境变量不算显式指定”仍由 `explicitAgent` 的标记规则保证；桌面端从 C6 起不再写该变量，这个场景照样成立。

### 变更说明

项目没有 CHANGELOG，按流程写在这里。

**改了什么**

- 命令行与桌面端改为经同一个进程内 SDK 调用业务。包入口（`import { createClient } from 'skill-registry-cli'`）可供其他程序使用：`agent`、`sync`、`links`、`settings` 为稳定接口，`scene`、`registry`、`harness`、`mcp`、`doctor` 为实验性接口。
- 所有命令支持 `--json`，输出机器可读的结果。
- 配置 `link` 新增可选值 `auto`：Windows 上依次尝试 symlink、junction（不需要管理员权限）、复制。
- 视图里有链接时，自动备份只记录链接、不复制目标内容，恢复时按当前配置重建链接。

**对使用的影响**

- **默认 Agent**：不带 `--agent`、也没有 `SKILLS_AGENT` 时，命令行改为按检测选择：按内置顺序取第一个在本机检测到的 Agent，都没有时用 `workbuddy`。已有 `~/.workbuddy` 的机器结果不变。要固定目标，用 `--agent` 或 `SKILLS_AGENT`。
- 无参帮助里的默认 Agent 说明随之改变；其余命令的参数、输出文字与退出码不变。
- `link` 默认值仍是 `symlink`，各 Agent 的链接方式不变。

**升级时注意**

- 没有 `~/.workbuddy`、但装有其他 Agent 的机器，升级后命令行会作用于检测到的 Agent。若 `~/.config/skills/config.toml` 里有原来的订阅，`agent.info()` 会给出提示；想继续用原来的配置，加 `--agent workbuddy`。
- 设置了 `link = auto` 之后若退回旧版本，旧版本把 `auto` 当 `symlink` 处理；含链接的新格式备份在旧版本中恢复后，需要再 `sync` 一次重建链接。

### 交付状态

- 推送：已推送到远程分支 `feature/agent-adapter-sdk`（用户 2026-12-11 同意）。
- PR：[Jin-sjh/skill-registry#2](https://github.com/Jin-sjh/skill-registry/pull/2)，由用户在网页上创建（本机没有 `gh`，内置浏览器未登录 GitHub）。
- 合并：已合并，合并提交 `308ccd3`（2026-12-11 核对 `origin/main` 包含 `555c7df`）。
- 发布：未做（项目没有发布流程要求，未经用户要求不发布）。

### 范围外问题

- I-008（命令行 `why` 的“来源配置”总是显示 (未知)）：本任务记录；2026-12-11 用户决定暂缓，留到下一个任务的阶段 6 再问。
- I-001、I-002、I-003：按提案由 `registry-foundation` 与 `scene-model` 处理。

### 留给阶段 7 的文档更新

以下文档仍描述已删除的 `agent.ts`、`profiles.ts`，归档时用决策记录一并更新：

- `.viberigor/rules/project.md` 第 54 行（Agent 差异的维护位置，应改为 `src/adapters/`）。
- `.viberigor/artifacts/project/architecture/architecture.md` 的模块表与依赖说明。

ADR-0001、ADR-0005 与 `docs/` 下的 RFC 是历史记录，不改。
