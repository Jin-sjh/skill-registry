# Design

> 版本：v2（已合并独立工程评审的 17 条意见，处理对照见末尾“Review Resolution”）。

## Context

- **注册表现状**（`src/registry.ts`）：
  - 目录是 `<registry>/<name>/<version>/SKILL.md`；`share_registry = true`（默认）时用 `~/.skills-registry`，否则用 Agent 自己的注册表目录。
  - `listSkills` 遍历两层目录，只要求版本目录里有 `SKILL.md`；它不跳过点开头的目录，版本号以 frontmatter 的 `version` 为准，目录名只作缺省。
  - `getSkill` 选最高版本时用的是字符串比较（`a.version < b.version`），`1.10.0` 会排在 `1.9.0` 之前。这是既有问题，本变更不改（见 Risks）。
  - 注册表没有任何元数据文件，来源与安装时间都没有记录。
- **入库方式只有一种**：`init --apply` 把视图里的技能复制进注册表（`planMigrate` 加 `runMigrate`，目标已存在就跳过），顺带建全局配置、把各 Agent 旧的专属注册表并入共享注册表。`init` 不带 `--apply` 只做预览。
- **哈希**：`crypto.ts` 的 `hashSkillDir` 按 `readdirSync` 的顺序拼接文件内容，不含文件名和相对路径。`.skills.lock` 的 `hash` 字段和 `links.status()` 判断 `copy`/`copy-stale` 都用它。它适合比较同一目录前后两次的内容；但比较两个不同目录时，结果取决于两边的文件系统返回的顺序，文件改名也检测不到。
- **备份现状**：
  - 视图备份：`<viewDir>.bak.<ISO 时间戳>`，与视图目录同级（`linking/backup.ts`）；含链接时，备份内另有 `.skills-links.json` 清单。
  - MCP 与模型投影的备份：`<file>.bak.<时间戳>`（`harness.ts` 的 `backupFile`），路径记在 `harness.lock` 的 `mcp_backup`、`model_backup`。
  - 没有统一的列表，也没有保留上限，备份只增不减。
  - 恢复入口有两个：`sync --restore <path>` 和 `harness restore <名>`。
- **已知缺陷**：
  - I-001：`cli/render/` 里四处 `forEach(log)`（`harness.ts:109`、`sync.ts:8`、`registry.ts:31-32`）会多输出下标和数组，覆盖 `harness restore`、`sync --restore`、`init --apply`，基线第 17、24 条固定了这种输出。
  - I-003：`harness.ts` 的 `mergeLock` 对全部字段（`harness`、`scene`、`projectRoot`、`mcpFile`、`mcpBackup`、`modelFile`、`modelBackup`、`model`）都是 `prev ?? patch`，只有 `managedMcp` 取本次的值。于是目标文件被删除后再投影，`harness restore` 会用过时的备份覆盖当前文件（基线第 23、24 条）；切换到另一个 harness 后，锁里的名字和模型仍是旧的（评审指出，C0 用测试确认）。
- **健康检查现状**：`doctor` 只做依赖扫描（`doctor.ts`：找出正文里提到、却没有在 `depends_on` 里声明的技能）。`links.status()`（agent-adapter-sdk 新增，稳定接口）已经能报告视图条目的 `link`、`dangling`、`copy`、`copy-stale`、`foreign`、`missing`。
- **桌面端**：IPC `init` 调用 `client.registry.init`，`storePrune` 调用 `client.registry.orphans`，`listSkills` 调用 `client.scene.overview`，`why` 调用 `client.scene.why`，`doctor` 调用 `client.doctor.run` 并返回 `{ findings }`（`electron/api.ts:243-272`）。按用户的确认，这些 IPC 的名称与返回结构在本变更内不变。
- **订阅是每个 Agent 一份，注册表默认共享**：`config.toml` 在各 Agent 的配置目录里（`sdk/context.ts`），注册表默认是共享的 `~/.skills-registry`。现在的 `findOrphans` 只看当前 Agent 的订阅，所以在一个 Agent 上算出的“孤立版本”可能正被另一个 Agent 使用。
- **`links.status()` 只覆盖解析出来的技能**（`service/links.ts`）：注册表里没有的技能不会出现在结果里，严格模式解析失败时结果为空。按 `view-linking` 规格，`sync` 对悬空链接是跳过、不 prune 的，所以悬空链接不会被下一次 `sync` 清掉。
- **正式规格的冲突**：`sdk-client` 的“现有命令行输出不变”要求全部命令的文本输出与基线逐字节一致。本变更的 `init`、`store prune`、`list`、`why`、`doctor` 是 BREAKING，所以要把它改为 MODIFIED，排除这几个命令；`view-linking` 的“备份与恢复保留链接”不需要改，保留上限与统一列表放在新能力 `backup-restore` 里。proposal.md 的 Capabilities 要同步改（见 Open Questions 之前的“提案修订”）。
- **相关经验**（`archive/2026-12-11-agent-adapter-sdk/knowledge.md`）。本设计的落点：
  - 基线先行、每个检查点逐字节比对：沿用；BREAKING 命令的基线在 C0 先补“新命令的特征测试”，在对应检查点重新冻结，并写明原因。
  - 基线要覆盖名字归一化：`uninstall`、`why`、`list --agent` 的测试都包含别名与大小写不同的 Agent 名。
  - 模拟文件系统函数要模拟可观察效果：安装与卸载的事务以 `linking/fs-ops.ts` 的 `FsOps` 为注入点，失败测试注入“在第 N 步抛错”，其余步骤用真实临时目录执行。
  - 进程全局只在入口读取：下载用的 `fetch` 通过参数注入，测试用本地 HTTP 服务；不在服务层读 `process.env` 里的代理或令牌。

## Goals / Non-Goals

**Goals:**

- 技能可以从本地路径、ZIP、GitHub 仓库安装；`update` 能检查 GitHub 与本地路径来源的变化并在确认后更新；`uninstall` 先备份、可恢复；导入已有视图改由 `import` 负责，`init` 只做首次引导。
- 注册表记录每个版本的来源与内容哈希；安装、更新、卸载对注册表是原子的，失败不留半成品。
- `list`、`why` 以注册表为主，能回答“在哪些 Agent 生效、链接状态如何”；孤立版本只读。
- `doctor` 能检出悬空链接、过期副本、Agent 目录缺失、投影被外部改动；`--fix` 只重建链接和刷新副本。
- 统一的 `restore`：列出视图、MCP、模型、卸载四类备份，预览后恢复；每个备份目标保留最近 20 份。
- I-001、I-003 在新旧恢复路径上都不再出现；I-008 随新的 `why` 解决。

**Non-Goals:**

- 不做场景模型、指令文件与环境变量的投影、桌面端页面（`scene-model`、`desktop-ui-v2`）。
- 不支持私有 GitHub 仓库、令牌、代理配置、GitHub 以外的托管平台。
- 不自动更新、不自动删除任何技能版本；`store orphans` 不提供删除。
- 不修复 `getSkill` 的版本排序（字符串比较）和 I-002（TOML 转义）；不改 `.skills.lock`、`config.toml`、`.skills.toml` 的格式；`harness.lock` 只增加两个可选字段（D13），`schema` 不变。
- 不改变 `links.status()` 的状态语义（稳定接口）。

## Impact Analysis

- **Direct changes**
  - 新增 `src/registry/`：`sources.ts`（来源索引）、`hash.ts`（稳定的树哈希）、`txn.ts`（注册表写入事务）、`fetch/`（`local.ts`、`zip.ts`、`github.ts`）。`src/registry.ts` 保留，`listSkills` 增加“跳过点开头的名字”。
  - 新增 `src/backups/`：`scan.ts`（按已知位置与命名规则列出备份）、`retention.ts`（保留上限）、`restore.ts`（统一恢复）。
  - 新增服务：`service/lifecycle.ts`（install、update、uninstall、import、init）、`service/inventory.ts`（新的 list、why、orphans）、`service/health.ts`（新的 doctor）、`service/backups.ts`。
  - 修改：`harness.ts` 的 `mergeLock`（I-003）与摘要字段（D13）、`lock.ts`（`harness.lock` 读写两个可选字段）、`cli/entry.ts` 与 `cli/render/`（新命令、BREAKING 命令、I-001）、`sdk/client.ts`（`registry`、`doctor` 实验分组；新增实验分组 `backups`）、`electron/api.ts`（IPC 不变的适配）、`README.md` 第 4、6、12 节。
  - `package.json`：新增运行时依赖 `fflate`（D3）。
- **Upstream / downstream and interfaces**
  - 命令行：新增 `install`、`update`、`uninstall`、`import`、`restore`、`store orphans`；`init`、`list`、`why`、`doctor`、`store prune` 为 BREAKING（Compatibility 逐条列出）。所有命令沿用 `--json`。
  - SDK：只改实验分组（`registry`、`doctor`），新增实验分组 `backups`；稳定分组 `agent`、`sync`、`links`、`settings` 不改。
  - 桌面端 IPC：名称与 `{ ok, data }` 结构不变（D10）。
  - 正式规格：`sdk-client` 的“现有命令行输出不变”改为 MODIFIED；新增 `skill-lifecycle`、`skill-inventory`、`health-check`、`backup-restore`。
- **Existing data and state**
  - 注册表根目录新增 `.skills-sources.toml`（来源索引，D2）与 `.backups/`（卸载备份，D7）。旧版本的 `listSkills` 遍历时会把 `.backups` 当成技能名、但其下的子目录没有 `SKILL.md`，所以不会被当成技能；新版本显式跳过点开头的名字。
  - 视图与投影的备份命名不变；新增的保留上限会删除超过 20 份的旧备份（D8），这是行为变化，写进变更说明。
  - `harness.lock` 增加可选字段 `mcp_digest`、`model_digest`（D13）。
  - 已有的注册表内容没有来源记录：`list` 显示来源“未知”，`update` 对其提示“来源未记录，请重新 install”。不做迁移。

## Decisions

### D1 命令形态：默认预览，`--apply` 执行

与 `import`、`sync --dry-run` 的现有习惯一致，命令行不做交互式确认：

| 命令 | 不带 `--apply` | 带 `--apply` |
|---|---|---|
| `install <来源> [--skill <名>]… [--all]` | 解析来源，列出将入库的技能、版本、文件数、脚本文件，以及已存在的同名版本 | 执行入库 |
| `update [<名>]` | 检查有来源记录的技能，列出“有更新”“无变化”“来源不可达”“来源未记录”“ZIP 来源请重新 install” | 对点名的技能执行更新；不点名时拒绝，提示逐个点名 |
| `uninstall <名>[@版本]` | 列出将删除的版本、备份位置、订阅它的场景（全部 Agent）、指向它的视图链接 | 执行；被订阅时拒绝，加 `--force` 才执行 |
| `import [--project]` | 等同现在的 `init` 预览 | 等同现在的 `init --apply`：建配置（全局）、吸入、并表、建 `.skills.toml`（项目） |
| `restore [<编号或 ID>]` | 无参数：列出备份；有参数：预览将被覆盖的内容 | 执行恢复 |

- **“预览零写入”的定义**：注册表目录（含索引与 `.backups/`）、全部 Agent 的配置与视图、投影文件逐字节不变，注册表下不出现任何新条目。`install` 与 `update` 的预览把来源解到系统临时目录（由调用方注入，默认 `os.tmpdir()`，命令结束时删除）；只有 `--apply` 才解到注册表内的临时目录，以保证同卷改名。测试按这个定义对比命令前后的目录快照。
- 理由：安装、更新、卸载都会改变 Agent 实际读到的技能，先预览可以拦住装错来源、删错版本；不引入交互提示，`--json` 与桌面端调用都不需要处理“等待输入”。
- 备选：默认执行、加 `--dry-run` 预览。否决：与 `import` 的约定相反，卸载与覆盖类操作默认执行风险高。

### D2 来源索引：注册表根目录的 `.skills-sources.toml`

```toml
schema = "1"

[[skills]]
name = "demo"
version = "1.2.0"
kind = "github"            # github | zip | local | import
location = "owner/repo"    # github：owner/repo；zip：文件路径或 URL；local：绝对路径；import：来源视图目录
ref = "main"               # 仅 github；未指定时记 "HEAD"
subpath = "skills/demo"    # 来源内技能目录的相对路径，根目录为 ""
hash = "tree:sha256:…"     # D4 的树哈希，入库时计算
installed_at = "2026-12-11T…Z"
```

- 写入用临时文件加改名（与 `lock.ts` 相同），字符串用 `lock.ts` 的 `q()` 转义。
- 并发（桌面端与命令行可能同时运行）：写索引前以 `O_EXCL` 创建 `.skills-sources.lock`，在锁内重新读取、合并本次改动、写入、删除锁；锁文件超过 10 分钟视为残留，可接管。拿不到锁时等待最多 5 秒，超时报错、不写入。
- 读取损坏时抛 `SdkError('REGISTRY_INDEX_CORRUPT')`，不当作“没有记录”（与 `harness.lock` 的规则一致）。
- `share_registry = false` 时，每个 Agent 的注册表各有一份索引。
- 一次安装多个技能（`--all`）时，每个技能版本各记一条，`subpath` 各不相同。
- 备选：在版本目录内放 `.skill-source.toml`。否决：它会成为技能内容的一部分，被链接进视图、计入 `hashSkillDir`，使 `links.status()` 的副本比较与旧 lock 的哈希都发生变化。
- 备选：记进 `.skills.lock`。否决：锁属于视图，一个注册表对应多个视图；且锁的格式是对外契约。

### D3 ZIP 与 GitHub：用 `fflate` 解 ZIP，GitHub 下载仓库 ZIP 包（用户 2026-12-11 确认新增依赖）

- **ZIP**：用 `fflate`（MIT，零依赖，0.8.4）的流式 `Unzip`：逐个条目解压，按实际解出的字节计数（不信任条目头里声明的大小），超限立即中止。
- **GitHub**：来源写法 `github:owner/repo[/subpath][@ref]`，或 `https://github.com/owner/repo[/tree/<ref>/<subpath>]`。下载 `https://codeload.github.com/<owner>/<repo>/zip/<ref>`（未指定 ref 时用 `HEAD`），与 ZIP 走同一条解压路径；包内顶层目录是 `<repo>-<ref>/`，`subpath` 相对于这个顶层目录。只支持公开仓库，不读令牌。下载使用 Node 自带的 `fetch`，由调用方注入，测试替换为本地 HTTP 服务；超时 60 秒，响应体超过 200 MB 中止。
- 端点、`HEAD` 与顶层目录命名在 C3 开始前用官方文档核实（`vr-source-driven-development`），核实结果与证据等级记入 verification.md；不可用时改用 `api.github.com/repos/<owner>/<repo>/zipball/<ref>`，接口不变。
- 核实结果（C3，任务 4.1，2026-12-11）：`codeload.github.com/.../zip/<ref>`、`HEAD` 作为 ref、包内顶层目录的命名在官方文档里都没有写明。改用有文档的 `GET https://api.github.com/repos/<owner>/<repo>/zipball/<ref>`：返回 302，需要跟随重定向；省略 `<ref>` 时取默认分支，所以未指定 ref 时不再传 `HEAD`，而是不带 ref。顶层目录的名字不作假设：解压后若只有一个顶层目录，就以它为根，`subpath` 相对它。来源记录里未指定的 ref 不写。详见 verification.md“GitHub 下载端点核实”。
- **备选**
  - 自写 ZIP 读取（Node `zlib.inflateRawSync` 加中央目录解析，约 150 行）：不加依赖，但要自己维护一个安全敏感的解析器（ZIP64、数据描述符、编码标志都要处理）。作为第二选择。
  - 调用系统工具（`git clone`、`tar -xf`）：Windows 自带的 `tar` 能解 ZIP，Linux 上的 GNU tar 不能；`git` 不一定安装。平台差异大，否决。
- 实现时补充（阶段 5 审查）：ZIP 条目名的解码，中央目录与本地文件头用同一个函数。设置了通用标志位 11（UTF-8）的按 UTF-8；没有设置的先按严格 UTF-8（macOS 访达等工具这样写），不是合法 UTF-8 时按 GBK（中文 Windows 资源管理器按系统代码页写）。此前中央目录总按 UTF-8、`fflate` 对无标志的名字按 latin1，含中文文件名的 ZIP 被当作“本地文件头与目录不一致”拒绝。西文 CP437 的非 ASCII 名字会被按 GBK 解成别的字，但两处一致，路径检查照常生效。
- **影响**：项目规则“运行时依赖只有 `smol-toml`”改为“运行时依赖只有 `smol-toml` 与 `fflate`”，用户确认新增依赖时一并同意，在 C0 随依赖一起提交。

### D4 稳定的树哈希，只用于来源比较

- 新增 `hashTree(dir)`：按相对路径（统一为 `/`）排序，对每个文件写入“相对路径、NUL、长度、内容”，结果前缀 `tree:sha256:`，取完整 64 位十六进制。
- 只用于来源索引与 `update` 的比较；`.skills.lock` 与 `links.status()` 继续用 `hashSkillDir`，格式和语义都不变。
- `install` 与 `hashTree` 用同一套排除规则：跳过 `.git/` 目录；来源里有符号链接或 junction 时拒绝安装并列出这些条目（不跟随、不复制）。
- 理由：比较“来源目录”和“注册表目录”是两个不同的目录，`hashSkillDir` 依赖目录遍历顺序、不含文件名，可能误报或漏报。
- 备选：直接修改 `hashSkillDir`。否决：会改变 `.skills.lock` 里已有的哈希，所有副本都会被判为过期。

### D5 安装事务：临时目录准备、校验、改名换入

1. 把来源取到注册表根目录下的 `.tmp-install-<pid>-<seq>/`（本地路径复制；ZIP 和 GitHub 解压）。
2. 在临时目录中找技能：含 `SKILL.md` 的目录；找到后不再向它的子目录递归。只有一个时直接用；有多个时，不带 `--skill`/`--all` 就列出全部、不执行。
3. 校验每个技能：`SKILL.md` 的 frontmatter 能解析；名字取 frontmatter 的 `name`，缺省用目录名；名字只允许 `[A-Za-z0-9._-]`、不能以点开头或结尾；版本必须是 `数字.数字.数字`，可带 `-` 后缀，缺省为 `0.0.0`。
4. 目标 `<registry>/<name>/<version>/` 已存在时：树哈希相同记为“已存在，跳过”；此时若索引里没有该版本的记录、或记录的来源（类型、位置、ref、子路径）与本次不同，执行时把记录改为本次来源（阶段 5 用户 2026-12-11 决定，使先 `import` 再 `install` 的技能能被 `update` 跟踪）；同一来源重复安装不改索引。不同则拒绝，提示用 `update`。
5. 逐个技能把临时目录改名到目标位置；全部成功后写来源索引；任一步失败，删除本次已换入的版本目录和临时目录，索引不写。
6. 带 `--apply` 的命令开始时清理匹配 `^\.tmp-install-\d+-\d+$`、且最后修改时间早于 1 小时的残留（避免删掉另一个进程正在使用的临时目录）。预览不清理，保持 D1 的零写入（阶段 5 用户 2026-12-11 决定；此前预览也清理，与 D1 冲突）。

- **改名失败**：Windows 上目录被占用时 `rename` 会报 `EPERM`/`EBUSY`。此时整体中止并回滚、提示关闭占用的程序后重试；不回退为“复制加删除”。真实 Windows 测试覆盖“目标目录内有打开的文件句柄”。
- **ZIP 与路径安全**：拒绝绝对路径、盘符、`..` 段（正斜杠与反斜杠都检查）、符号链接条目（外部属性标记为链接）；Windows 上另外拒绝 `:`、保留名（`CON`、`PRN`、`AUX`、`NUL`、`COM1`–`COM9`、`LPT1`–`LPT9`，含扩展名形式）、以点或空格结尾的名字、只有大小写不同的重名条目。限制条目数 5,000、解压后总量 200 MB、单个文件 50 MB，超限中止并清理。写前用 `path.resolve` 核对仍在临时目录下。恶意 ZIP 夹具逐条覆盖。
- 实现时补充（阶段 5 审查）：命令结束时删除本次暂存目录是尽力而为的（短暂重试 3 次）。Windows 上杀毒软件或索引服务以不共享删除的方式打开其中的文件时，`rmSync` 会抛 EPERM；以前这个异常会盖过已经成功的结果，现在忽略，残留由第 6 步在一小时后清理。改名失败仍按上一条中止，不重试。
- 实现时补充（阶段 5 审查）：`update` 的新版本分支在目标目录已存在时不再报告“已安装新版本”。内容与来源相同视为无变化；不同则报告失败并给出目录（常见原因是 `SKILL.md` 的版本与目录名不一致），注册表不变。
- **内容提示**：预览列出技能里的可执行脚本（扩展名 `.sh`、`.ps1`、`.py`、`.js`、`.mjs`、`.cmd`、`.bat`，或带可执行位），提醒用户这些内容会被 Agent 读取或执行；不做内容审查。

### D6 `update`：重新取来源，比较树哈希

- 支持 `github` 与 `local` 来源；`zip` 来源提示重新 `install`；`import` 与没有记录的版本提示“来源未记录”。
- **比较对象**：一个技能可能有多个版本、各有来源记录。按来源（`kind`、`location`、`ref`、`subpath` 相同）分组，每组取 `installed_at` 最新的一条与来源比较；来源里的版本号决定结果：
  - 与某个已装版本相同：比较树哈希，不同即“有更新（同版本内容变化）”。
  - 与所有已装版本不同：“有新版本 <版本>”。
- **检查**：按 D1 把来源解到系统临时目录，按记录的 `subpath` 找到技能，计算树哈希。
- **执行**（`--apply`，必须点名）：
  - 新版本：按 D5 作为新版本入库，旧版本保留（“旧版本不会被自动删除”）。
  - 同版本内容变化：
    1. 来源解到注册表内临时目录并校验；
    2. 旧版本目录改名移入 `.backups/update/<name>@<version>.<时间戳>/content/`，旧索引条目写到同级的 `source.toml`；
    3. 新目录改名换入；
    4. 更新索引的 `hash` 与 `installed_at`；
    5. 第 3、4 步失败时，把旧目录改名移回、删除新目录、索引不变。
- 网络失败、仓库不存在、`subpath` 不存在：报告“来源不可达”及原因，不改任何文件。
- 实现时补充（C3，任务 4.3–4.5）：
  - **异步形态**（用户 2026-12-11 确认）：`registry.install` 与 `registry.update` 返回 Promise，其余 SDK 方法保持同步。下载在服务层先完成并读进内存，之后的解压、校验、换入仍是同步的。命令行入口的 `run` 对这两个命令返回 Promise；`runCli` 保持同步签名，另有 `runCliAsync`。
  - 同版本比较用已装目录当前的树哈希，不用索引里记录的哈希，所以用户手改过注册表里的内容也会报告为“有更新”。
  - 来源里的技能名与记录不同时，报告为来源不可达并提示重新 install。
  - 从 ZIP 地址安装的版本，来源类型同样记为 `zip`，`update` 对它提示重新 install。
  - 更新备份与卸载备份一样带 `backup.toml`。
  - `update <名> --apply` 处理该技能的全部来源分组；中途失败时，已经完成的分组不回滚，结果里列出已完成的部分。

### D7 `uninstall`：点名、检查全部 Agent、备份、再删除

- **定位**：一律用 `listSkills` 返回的 `SkillMeta.dir`，不用 `name/version` 拼路径（目录名可能与 frontmatter 版本不同）。同一 `name@version` 对应多个目录时，列出这些目录、不执行。
- **版本选择**：只写名字且注册表只有一个版本时执行；有多个版本时列出版本、不执行（用户 2026-12-11 确认）。
- **订阅检查覆盖全部共享该注册表的 Agent**：对每个已知 Agent（`allAdapters`），若它的 `config.toml` 存在、且按其 `share_registry` 解析出的注册表与当前相同，就读取它的全部场景，用解析器判断哪些场景会选中该版本；当前项目的 `.skills.toml` 一并检查。其他项目的 `.skills.toml` 无法枚举，预览写明这一点。被任何一处订阅时，不带 `--force` 不执行。`scene-model` 之后改为读新模型。
- **视图链接**：同样对这些 Agent 的全局视图与当前项目视图，找出链接目标正是该版本目录的条目。`--apply` 时先对含这类条目的视图执行 `backupView`，再删除这些链接条目（只删链接本身，`view-linking` 的规则）；视图里的副本不动、只在结果中报告。这样卸载后不会留下悬空链接。
- **备份布局**：`<registry>/.backups/uninstall/<name>@<version>.<时间戳>/content/` 是改名移入的版本目录（同一卷上是改名，不复制）；同级的 `source.toml` 保存该版本的来源索引条目（没有记录时不写）。恢复只把 `content/` 改名回去，不会把元数据带进技能内容。测试：卸载后恢复，前后 `hashSkillDir` 相同。
- **恢复**：把 `content/` 改名回 `SkillMeta.dir` 原位置，恢复索引条目；原位置已存在时拒绝。被删除的视图链接用对应的视图备份恢复，或下一次 `sync` 重建。
- 改名失败的处理同 D5。
- 实现时补充（C2，任务 3.4）：
  - 备份目录里多一个 `backup.toml`，记录技能名、版本、版本目录相对注册表的路径与创建时间。原因：目录名可能与 frontmatter 版本不同，恢复时需要知道原位置，只凭 `<名>@<版本>` 推不出来。
  - 执行顺序是：版本目录改名移入备份 → 写 `backup.toml`、`source.toml` 并从索引删除 → 备份视图并删除链接。视图放在最后，是为了改名因占用失败时注册表、索引、视图都还没动；索引写入失败时把目录移回。视图清理出错不回滚，记为警告（版本已在备份里）。
  - 宽松模式下订阅列表为空的场景会选中全部技能，按“被订阅”处理，结果里标出 `implicit`。默认配置（宽松、`general` 为空）下卸载因此总是需要 `--force`。
  - “视图里的同名副本”指同名的真实目录且含标记文件，不比较内容。

### D8 备份：按位置扫描列出，按目标保留 20 份

- **列出不靠新索引**，按已知位置和命名规则扫描，旧备份同样能列出：
  - 视图：所有已知 Agent（`allAdapters`）的全局视图目录，以及当前项目的项目视图目录，匹配同级的 `<viewDir>.bak.<时间戳>`。
  - MCP 与模型：适配描述与 `harness.lock` 给出的投影文件，匹配 `<file>.bak.<时间戳>`。
  - 卸载与更新：`<registry>/.backups/{uninstall,update}/`。
- **ID**：`<类型>:<目标的短名>:<时间戳>`，例如 `view:claude-code:2026-12-11T10-15-00-000Z`；列表同时给出当次的序号。`restore` 接受序号或 ID；序号会随新备份变化，所以预览里总是显示 ID。
- **恢复**：
  - 视图调用现有的 `restoreView`（保留链接，按当前策略重建）。
  - MCP 与模型复制回目标文件。
  - 卸载备份见 D7。更新备份：先把当前版本目录按 D6 的方式备份，再把备份的 `content/` 换入；即“恢复”本身也可撤销。
  - 视图、MCP、模型恢复前，同样先给当前内容做一份备份。
- **保留**：每个目标（同一视图目录、同一文件、同一技能名）只保留时间戳最新的 20 份。规则：
  - 在命令的全部写入完成之后才执行（恢复命令在恢复完成之后）。
  - 排除本次命令读取或创建的备份，以及 `harness.lock` 的 `mcp_backup`、`model_backup` 引用的路径。
  - 只删除完全匹配命名规则、时间戳可解析的条目；删除视图备份时，对其中的链接与 junction 只删链接本身（复用 `view-linking` 的删除规则），不跟随进入注册表。
  - 测试：恢复最旧的一份、`harness.lock` 引用的备份、含 junction 的旧格式备份，三种情况各一个。
- 备选：为备份写一个统一的索引文件。否决：索引会和磁盘脱节（用户手动删备份、旧版本产生的备份），扫描更可靠，且能列出本变更之前的备份。
- 备选：全局只保留 20 份。否决：MCP 备份频繁时会挤掉视图备份。
- 实现时补充（C6，任务 7.1–7.3）：
  - ID 的目标短名：全局视图与投影为 Agent 名；项目级加 `@project`；只出现在 `harness.lock` 里、不在适配描述位置上的投影文件加 `@lock`；技能备份为 `名@版本`。
  - 卸载与更新备份须有 `content/` 与可解析的 `backup.toml`，其中的 `dir` 不接受跳出注册表的写法，否则不列出、也不清理。
  - 恢复卸载备份成功后，备份目录删除（内容已移回）；恢复更新备份成功后同样删除，被换出的当前版本在一份新的更新备份里。
  - 受保护的备份（本次命令读取或创建的、`harness.lock` 引用的）既不删除、也不占 20 份的名额，所以该目标可能暂时多于 20 份。
  - 卸载备份与更新备份按“类型加技能名”分开计数。
  - 某个 Agent 的 `harness.lock` 损坏时，无法知道它引用了哪份备份，投影备份整体跳过清理。
  - `harness restore` 不产生新备份，不调用清理；`sync --dry-run`、`update` 不带 `--apply` 等只读命令也不调用。

### D9 I-001 与 I-003：新旧恢复路径都修复（用户 2026-12-11 选择方案 A）

- **I-003（`mergeLock`）**，提前到 C1，因为 C5 的“投影被外部改动”依赖锁内容正确：
  - `harness`、`scene`、`projectRoot`、`model`、`mcpFile`、`modelFile`、`managedMcp` 一律取本次投影的值。
  - 备份路径有两种语义，用户选择方案 A：
    - **方案 A（建议）**：同一 harness 连续投影时保留最早的备份，使 `restore` 回到“投影前的原始配置”；本次投影时目标文件不存在（因此没有备份）则清空备份路径；切换到另一个 harness 时重新开始。这修复了 I-003 的场景，又保留了“回到原始配置”的能力。
    - 方案 B：始终记录本次投影的备份（`issues.md` 里 I-003 的“预期”原文）。连续投影两次后，`restore` 只能回到第一次投影后的状态。
  - 实现时补充（C1，任务 2.7）：MCP 与模型两侧各自由自己的投影更新。切换 harness 而某一侧这次没有投影时，那一侧的目标文件、受管条目与模型仍照旧保留（它们描述的是文件里仍然存在的内容，丢掉受管条目记录会让下次投影无法清理它们），只有备份路径不沿用。同一 harness 但目标文件变了，也按重新开始记录备份。`scene` 与 `projectRoot` 目前没有调用方写入，锁里仍然没有这两项。
- **I-001**：`cli/render/` 的四处 `forEach(log)` 改为逐条输出文本。
- **影响基线**：第 17、24 条（`harness restore`），以及三 Agent 补充基线里的 `init --apply`（本来就因 `init` 拆分而重新冻结）。第 23、24 条的行为变化按所选语义写入测试。
- 备选：旧命令保持原输出，只在新 `restore` 里修复。否决：保留已知错误输出没有使用价值，而 I-003 是数据层的问题，只修一个入口会让两条恢复路径的结果不同。

### D10 桌面端 IPC 保持不变

| IPC | 现在调用 | 本变更后 |
|---|---|---|
| `init` | `client.registry.init({ apply, projectOnly })` | 调用新的 `client.registry.import({ apply, projectOnly })`，返回结构与现在的 `InitResult` 相同，含 `applied.createdConfig`、`createdProjectConfig`，以及 `--project` 时新建 `.skills.toml` 的步骤；新的 `client.registry.init()` 是命令行 `init` 用的引导方法 |
| `storePrune` | `client.registry.orphans()` | 方法名与返回结构不变；结果改为按全部共享注册表的 Agent 计算（D7 的订阅检查），比现在更少误报 |
| `listSkills` | `client.scene.overview()` | 不变 |
| `why` | `client.scene.why(name)` | 不变 |
| `doctor` | `client.doctor.run()`，返回 `{ findings }` | 不变：`doctor.run()` 继续返回依赖扫描结果；健康检查是新方法 `client.doctor.check()`，桌面端在 `desktop-ui-v2` 接入 |

- 由桌面端 IPC 特征测试守住（不修改即通过）；`storePrune` 的结果变化若触及特征测试的夹具（单 Agent），在 C4 说明。

### D11 新命令与 BREAKING 命令的输出

- `init`：建全局配置与 `general` 场景（已存在则跳过并说明），列出检测到的 Agent，提示“导入已有技能用 `skills import`”。`init --apply` 与 `init --project` 仍被接受，分别提示改用 `import --apply`、`import --project`，不执行吸入。
- `list`：默认以注册表为主，每行 `名@版本  来源  场景  Agent: claude-code(link), codex(copy-stale)…`；`--scene <名>`、`--agent <名>` 过滤；`--orphans` 等同 `store orphans`；`--effective` 输出与旧 `list` 逐字节相同。
- “在哪些 Agent 生效”：对检测到的 Agent（`detectAgents`）各建一个 client，读其订阅解析结果和 `links.status()`；未检测到的 Agent 不列。
- `why <名>`：注册表里的版本与来源；订阅它的场景（全部 Agent 的全局场景与当前项目）；生效的 Agent 与链接状态；它的依赖与依赖它的技能。找不到时区分“注册表没有”“注册表有、没有场景订阅”“订阅了、但当前 Agent 的视图里不是 `link`/`copy`”。显示来源配置的真实路径，一并解决 I-008（用户 2026-12-11 确认）。
- `doctor`：命令行改为调用 `doctor.check()`，逐项输出 `✓`/`⚠️`/`❌`；`--fix` 见 D12。
- `store orphans`：按全部共享注册表的 Agent 计算；`store prune` 作为别名，输出相同，并多一行“`store prune` 已改名为 `store orphans`，从不删除”。
- 实现时补充（C4，任务 5.1–5.3）：
  - 孤立版本的计算在 `src/service/orphans.ts`，不在 `inventory.ts`：静态守卫按文件检查整条 import 链不含删除或改名函数，而 `list`、`why` 要读的来源索引模块里有删除锁文件的调用。
  - `list` 与 `why` 的“在哪些 Agent 生效”：只看检测到、且与当前 Agent 共用注册表的 Agent；用各自的上下文调用服务层的链接状态查询，没有各建一个 client。`why` 总是包含当前 Agent。
  - `list --agent <名>` 点名时不要求该 Agent 已检测到；只有命令行上写的 `--agent` 才作为过滤，环境变量 `SKILLS_AGENT` 只决定当前 Agent。
  - `list` 每行的“场景”只含当前 Agent 的全局场景与当前项目的场景；别的 Agent 的订阅在 `why` 里看。
  - `why` 的未生效原因比规格多一种：有场景订阅、但不在当前 Agent 的激活场景里（只被别的 Agent 或非激活场景订阅）。
  - `why` 把视图里的 `copy-stale` 算作未生效（规格只把 `link` 与 `copy` 算生效），输出“已订阅，视图中为 copy-stale”。
  - `--json` 的数据结构变化：`list` 由解析结果改为清单（旧结构在 `list --effective`）；`why` 由命中数组改为对象；`store` 去掉 `dryRun`，孤立版本每项多 `bytes`。SDK 的 `scene.effective`、`scene.why` 与桌面端 IPC 不变。

### D12 健康检查项与 `--fix`

| 检查 | 依据 | `--fix` |
|---|---|---|
| 全局配置、项目配置、来源索引、`harness.lock` 能解析 | 读取时抛出的 `SdkError` | 否 |
| 当前 Agent 的视图目录的上级目录存在 | 适配描述的视图目录 | 否 |
| 订阅的技能：悬空链接、过期副本 | `links.status()`（不另造状态语义） | 见下 |
| 视图里的全部条目 | 另做一次目录扫描：链接目标不存在、链接指向注册表之外、含 `SKILL.md` 但不在解析结果里的条目 | 否，只报告 |
| 投影被外部改动 | D13 | 否 |
| 依赖扫描 | 现有 `doctor.ts`（即 `doctor.run()` 的结果） | 否 |
| 注册表里版本目录名与 frontmatter 版本不一致 | `listSkills` | 否 |

- **`--fix` 的范围**：
  - 先对要修改的视图执行 `backupView`（纳入 `restore` 列表），再动手。
  - 只处理“在解析结果里、注册表版本目录存在”的条目：`dangling` 按当前链接策略重建；`copy-stale` 重新复制。都走现有的 `placeEntry`。
  - 其余条目只报告。`copy-stale` 可能是用户直接改过视图里的副本，所以预览与结果都写明“将被注册表内容覆盖，原内容在备份 <路径>”。
  - 不改 `.skills.lock`（锁记录的是注册表版本的哈希，刷新副本后两者重新一致）、不删除任何条目、不改配置与注册表。
  - 完成后再跑一次检查并输出结果。
- 实现时补充（C5，任务 6.1–6.3）：
  - 每个检查项有稳定的 `id`（如 `config.global`、`view.dangling`、`harness.mcp`）、级别与说明；`doctor.check()` 返回 `{ items, findings, summary }`，`findings` 与 `doctor.run()` 相同。
  - 全局配置无法解析时，注册表、视图、依赖扫描跳过并用一条警告说明（注册表位置与订阅都在配置里）；配置文件、`harness.lock`、Agent 目录照常检查。项目配置无法解析时只扫描视图条目。
  - 比表中多一项：已订阅但尚未同步到视图的技能合并成一条警告，提示执行 `skills sync`。
  - 解析结果里的悬空链接只由链接状态查询报告，全视图扫描不重复报。
  - `--fix` 没有单独的预览步骤：不带 `--fix` 的 `doctor` 就是预览，可修复的项在说明里写明“--fix 会先备份视图，再用注册表内容覆盖它”。
  - 过期副本一律重新复制（不按链接策略改成链接）；悬空链接按链接策略重建。
  - 全局配置无法解析时 `--fix` 什么都不修，只输出复查结果。
  - 备份用的是与 `sync` 相同的 `backupView`（`<视图目录>.bak.<时间戳>`），可用 `skills sync --restore <路径>` 恢复。`restore` 列表在 C6 才有，届时核对这类备份出现在其中。

### D13 投影被外部改动：`harness.lock` 增加可选摘要字段（用户 2026-12-11 确认）

- 比较“当前定义应有的投影”和“文件实际内容”会把“配置里改了 MCP 定义、还没重新投影”误报为外部改动。所以在投影时记录写入内容的摘要：`harness.lock` 增加两个可选字段 `mcp_digest`（受管条目按名称排序后序列化的 sha256）、`model_digest`（写入的模型字段的 sha256）。
- `doctor.check()` 读取目标文件，重新计算同样的摘要并比较：不同即“投影被外部改动”；锁里没有摘要（旧锁）时报告“无法判断，重新执行 `harness use` 后可检查”。
- 兼容：只增加可选字段，`schema` 仍为 `"1"`；`readHarnessLock` 本来就只取已知字段，旧版本读新锁不受影响。
- 备选：不改锁，只比较当前定义。否决：会误报，验收 6 要求能准确检出外部改动。
- 这改变了 `harness.lock` 的内容（格式向后兼容），用户已确认。

## Compatibility

- **BREAKING（命令行）**：
  - `init` 不再吸入技能；`init --apply`、`init --project` 改为提示。
  - `list` 默认输出改变；旧输出用 `list --effective`。
  - `why` 输出改变（内容更多，来源配置显示真实路径）。
  - `doctor` 输出改变（命令行改用健康检查，依赖扫描是其中一项）；SDK 的 `doctor.run()` 不变。
  - 无参帮助（基线第 30 条）列出新命令。
  - `store prune` 改名 `store orphans`，旧名保留为别名并多一行提示。
  - `harness restore`、`sync --restore` 的输出不再带下标和数组（I-001）；`harness restore` 在目标被删除后不再恢复过时备份（I-003）。
- **行为变化（非命令输出）**：视图、MCP、模型的备份每个目标只保留最近 20 份，更旧的会被删除。
- **不变**：`sync`、`use`、`add`、`remove`、`harness`（除 `restore`）、`mcp` 的输出；`.skills.lock`、`config.toml`、`.skills.toml` 的格式；`harness.lock` 除 D13 的可选字段外不变；SDK 稳定分组；桌面端 IPC。
- **SDK**：`client.registry.init` 的语义改变（只做引导），新增 `import`、`install`、`update`、`uninstall`、`list`、`why`；`client.doctor.run` 不变，新增 `client.doctor.check`；新增 `client.backups.list/restore`。这些都在实验分组内。
- **兼容窗口**：`sync --restore <路径>`、`harness restore <名>`、`store prune` 保留，至少到 `desktop-ui-v2` 完成；之后是否移除另行决定。
- **旧版本读取新数据**：旧版本不认识 `.skills-sources.toml` 与 `.backups/`，`listSkills` 遍历到 `.backups` 时找不到 `SKILL.md`，会跳过；不影响旧版本使用。

## Regression Scope

- 30 条命令行基线与 21 个补充基线：未列入下表的逐字节一致；表中条目在对应检查点重新冻结，差异与原因写入 verification.md。

  | 基线文件 | 原因 | 检查点 |
  |---|---|---|
  | `out/01-list-empty`、`05-list`、`26-list-project`、`29-list-final` | `list` 默认输出改变；旧输出改由 `list --effective` 比对 | C4 |
  | `out/02-store-prune-preview` | 别名多一行提示 | C4 |
  | `out/08-why-alpha` | `why` 重做 | C4 |
  | `out/09-doctor` | `doctor` 改为健康检查 | C5 |
  | `out/17-harness-restore`、`24-harness-restore-no-backup` | I-001、I-003（D9） | C1（I-003）、C6（I-001） |
  | `out/30-help-noargs` | 帮助列出新命令 | C2 起逐步更新，C6 定稿 |
  | `out-agents/*-01-init-preview`、`*-02-init-apply`（6 个） | `init` 拆分 | C2 |
  | `out-agents/*-05-list`（3 个） | `list` 默认输出改变；改由 `list --effective` 比对 | C4 |

- 验收 5 的守卫：静态测试扫描 `src/` 与命令表，确认不存在删除孤立版本的路径（`store`、`list --orphans` 不调用任何删除函数）。
- 桌面端 IPC 特征测试不修改即通过。
- `links.status()`、`sync` 的备份与恢复、`harness use/restore` 的全部现有测试。
- 真实 Windows 链接测试（`real-links.windows`）与 `scripts/real-links-electron.mjs`：恢复与 `doctor --fix` 会经过 `placeEntry`。
- 静态守卫：新模块不读进程全局，`fetch` 与临时目录注入。
- 沙箱走查（验收 10）：四个用户目录变量（USERPROFILE、HOME、APPDATA、LOCALAPPDATA）指向临时目录，三个 Agent 目录变量清除，走一遍 install、update、uninstall、restore、doctor --fix。

## Rollback

- 每个检查点一次提交，可单独 `git revert`。
- 数据层面：
  - `.skills-sources.toml` 与 `.backups/` 是新增文件，旧版本忽略；回退后可以手动删除，不影响注册表内容。
  - 已卸载的技能在 `.backups/uninstall/` 里，旧版本没有 `restore` 命令，可手动把目录移回 `<registry>/<name>/<version>/`。
  - 被保留上限删除的旧备份无法找回：这是唯一不可逆的部分，在变更说明中写明；保留上限只在 C6 合入，前面的检查点不会删除备份。
- 依赖：回退 `fflate` 只需 revert 对应提交并重新安装依赖。

## Checkpoints

| 检查点 | 内容 | 停下确认的内容 |
|---|---|---|
| C0 | 基线与特征测试：为 BREAKING 命令的旧输出补特征测试；I-001、I-003（含切换 harness）的复现测试；本地 HTTP 服务、正常与恶意 ZIP 夹具；`fflate` 依赖，项目规则的依赖条目同步修改 | 基线与夹具 |
| C1 | 底座：`hashTree`、来源索引与写锁、安装事务（`FsOps` 注入失败）与残留清理、ZIP 安全解压、`listSkills` 跳过点开头的名字；`mergeLock` 修复（D9）与摘要字段（D13） | 事务、解压、锁的测试；第 24 条基线的变化 |
| C2 | `install`（本地路径、ZIP）、`import`、新 `init`、`uninstall`（全部 Agent 的订阅检查、链接清理、卸载备份）；桌面端 `init` IPC 适配 | BREAKING 的 `init` 输出与 IPC 测试 |
| C3 | GitHub 来源（核实端点后）与 `update`（含同版本替换与回滚） | 端点核实记录 |
| C4 | `list`、`why`、`store orphans` 与多 Agent 汇总 | 新输出与重新冻结的基线 |
| C5 | `doctor.check()` 与 `--fix` | `--fix` 前后注册表与配置逐字节不变、视图已备份的证据 |
| C6 | 统一 `restore`、保留上限、I-001、README 与 `--json` 覆盖、Windows 真实改名测试、沙箱走查 | 全量回归、沙箱走查 |

## Risks / Trade-offs

- [新增运行时依赖] → `fflate` 零依赖、MIT；锁定次版本；若用户不同意，改用自写解析器（D3 备选），接口不变。
- [下载内容可能含恶意脚本] → 只支持公开 GitHub 仓库与用户自己给的文件；预览列出脚本文件；默认不执行；不自动更新。
- [ZIP 炸弹与路径穿越] → 条目数与大小上限、路径校验、只写临时目录，失败清理；专门的恶意 ZIP 夹具测试。
- [保留上限删除备份] → 只删完全匹配命名、时间戳可解析的条目；只在新备份成功后执行；变更说明写明。
- [多 Agent 汇总变慢] → 只对检测到的 Agent 计算；每个 Agent 一次配置读取与一次解析；视图条目的哈希只在状态为真实目录时计算（沿用 `links.status()`）。
- [`getSkill` 版本排序是字符串比较] → 本变更不改；`update` 新增的版本可能因此不被选为“最高版本”。写进 Open Questions 与 issues.md（新问题 I-009）。
- [卸载影响别的 Agent 或其他项目] → 订阅检查覆盖全部共享注册表的 Agent 与当前项目；其他项目的 `.skills.toml` 无法枚举，预览写明；卸载可由 `restore` 撤销。
- [`doctor --fix` 覆盖用户在视图副本里的改动] → 先备份视图；预览与结果写明备份位置。
- [并发运行的桌面端与命令行] → 来源索引写锁；残留清理只清一小时前的临时目录。
- [GitHub `HEAD` 与 codeload 端点未核实] → C3 前核实，不可用时换 API 端点。

## Open Questions

- `getSkill` 的版本排序修复归哪个变更：已记为 I-009，建议由 `scene-model` 在重写解析时处理；不影响本变更的实现。

## Review Resolution

独立工程评审（子代理，只提问题）17 条：必须解决 9、建议解决 5、存疑 3。逐条核对代码后处理如下。

| # | 级别 | 问题 | 处理 |
|---|---|---|---|
| 1 | 必须 | 卸载备份把来源元数据写进版本目录，恢复后成为技能内容 | D7：`content/` 加同级 `source.toml`，补哈希前后一致的测试 |
| 2 | 必须 | 共享注册表下订阅检查与 orphans 只看当前 Agent | D7、D10、D11：覆盖全部共享该注册表的 Agent，写明其他项目无法枚举 |
| 3 | 必须 | 卸载后的悬空链接 `links.status()` 看不到，`sync` 也不清 | D7：卸载时备份视图并删除指向该版本的链接；D12：新增全视图扫描 |
| 4 | 必须 | `--fix` 刷新副本会覆盖用户改动、无备份；目标不存在无法重建 | D12：先备份视图，只处理解析结果中且注册表目录存在的条目，写明不改锁 |
| 5 | 必须 | D10 描述的现状不对，`doctor` IPC 结构会变 | D10 按实际调用重写；`doctor.run()` 不变，新增 `doctor.check()` |
| 6 | 必须 | `mergeLock` 的问题还包括 `harness`、`model`；修复排在依赖它的 C5 之后 | D9 扩大修复范围并提前到 C1；D13 用摘要字段避免“配置已改未投影”的误报 |
| 7 | 必须 | 保留上限可能删掉正在恢复或锁引用的备份 | D8：保留在写入完成后执行，排除本次读取的备份与锁引用的路径，补三种测试 |
| 8 | 必须 | 预览“零写入”与解压到注册表临时目录冲突 | D1：定义零写入，预览解到系统临时目录，只有 `--apply` 写注册表 |
| 9 | 必须 | 基线影响清单不全（帮助、补充基线的 list） | Regression Scope 逐个列出文件与检查点 |
| 10 | 建议 | 并发：残留清理与索引写入 | D5 只清一小时前的残留；D2 索引写锁 |
| 11 | 建议 | `update` 的替换、回滚与多版本比较未写清；更新备份无法恢复 | D6 写出步骤与比较对象；D8 写明更新备份的恢复方式 |
| 12 | 建议 | 删除路径应取 `SkillMeta.dir`，处理歧义 | D7 |
| 13 | 建议 | ZIP 流式计数、下载上限与超时、Windows 文件名、顶层目录、递归、`.git` 与链接 | D3、D4、D5 |
| 14 | 建议 | Windows 改名失败 | D5：整体中止、不回退为复制，加真实 Windows 测试 |
| 15 | 建议 | 测试策略缺项 | 相关经验一节改用 `FsOps` 注入；Regression Scope 加验收 5 守卫与沙箱走查；D8 加旧格式备份测试 |
| 16 | 存疑 | I-003 的语义取舍 | D9 列出方案 A、B，交用户选择 |
| 17 | 存疑 | I-001 的处数；I-008 未经确认就修；`init` IPC 漏了建项目配置 | Context 改为四处；D11 把 I-008 交用户确认；D1、D10 补上建 `.skills.toml` |

## 用户确认的取舍（2026-12-11）

- D3：新增运行时依赖 `fflate`。
- D9：I-003 采用方案 A（同一 harness 连续投影时保留最早的备份，目标文件不存在时清空，切换 harness 时重新开始）。
- D13：`harness.lock` 增加可选字段 `mcp_digest`、`model_digest`。
- D11：新的 `why` 显示来源配置的真实路径，一并解决 I-008。

## 提案修订（随设计确认一并生效）

- Capabilities 的 Modified 从 None 改为 `sdk-client`（“现有命令行输出不变”排除 BREAKING 命令）。
- 验收 8：`harness restore`、`sync --restore` 的输出随 I-001、I-003 修复而改变；无参帮助列出新命令。
- 存量数据：`harness.lock` 增加可选摘要字段。
- 依赖：新增 `fflate`，项目规则的依赖条目同步修改。
- 范围：I-008 由新的 `why` 一并解决。
