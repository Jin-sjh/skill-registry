# Design

> 版本：v2（已合并独立工程评审的 15 条意见，处理对照见末尾“Review Resolution”）。

## Context

- **进程级固定**：`src/agent.ts` 在模块加载时读 `--agent`/`SKILLS_AGENT` 并导出 `AGENT_NAME`、`AGENT_PROFILE`；`src/config.ts` 由它导出 `CONFIG_PATH`、`VIEW_DIR`、`LOCK_PATH`、`HARNESS_LOCK_PATH`、`REGISTRY_DIR`、`PROJECT_VIEW_NAME`、`SKILL_MARKER`。除这两个文件外，对这些常量的引用约 45 行（grep，含 import 行：`materialize`、`lock`、`harness`、`registry`、`service/*`、`index.ts`、`api.ts`）；另有不在该计数里的隐性依赖：`loadConfig(path = CONFIG_PATH)` 等默认参数、`registry.migrateLegacyRegistries` 对加载期 `allProfiles()` 的使用、`KNOWN_AGENT_NAMES` 与 `AGENTS_TOML_PATH` 的加载期导出。`profiles.ts` 的 `home = homedir()` 与用户 profile（`USER`）同样在加载时求值。因此一个进程只能有一个 Agent，也无法注入家目录做隔离测试。
- **桌面端为此付出的代价**：切换 Agent 只能重启应用，`main.ts` 必须在静态依赖求值之前确定 Agent，再动态 `import('./api.js')`（归档变更 `2026-12-09-desktop-agent-detection` 的 knowledge.md）。该经验的预防项在本设计里的落点：① 本变更把“选择 Agent”从模块加载期移到运行期（D1），**但 `resolveDefaultAgent` 必须是不经 `sdk` barrel 的叶子模块**（D4），其依赖闭包测试在 C1 改写而不是等到 C6；② 应用写下并被自己继承的环境变量要带标记（`SKILLS_AGENT_BY_APP`）——本变更保留这条规则；③ 两份无法共享的 `--agent` 解析逻辑在 `agent.ts` 删除后合并为一份，一致性测试随之删除（C6）；④ Windows 走查与测试四个环境变量全覆盖，另外清除 `CODEX_HOME`、`CLAUDE_CONFIG_DIR`、`CODEBUDDY_CONFIG_DIR`（D1）。
- **现有服务层**（`src/service/`）只覆盖 sync、订阅、harness use/restore、mcp add/remove、context、agents（桌面端检测）。`init`、`list`、`why`、`doctor`、`store prune`、harness 的增删改、`mcp list`、mode/link/share 设置仍分别写在 `index.ts` 与 `api.ts` 里。
- **链接策略现状**：`materialize.ts` 有 `dir`（整个技能目录一个 symlink，失败回退 `cpSync`）与 `contents`（真实目录加文件级 symlink，失败回退逐文件复制）；`claude-code`、`codex`、`gemini`、`trae`、`copilot` 用 `contents`，`workbuddy`、`codebuddy` 用 `dir`（`profiles.ts`）。`contents` 的依据是 profiles.ts 注释引用的 GitHub #37590/#25367。在没有 symlink 权限的 Windows 上，两种风格实际落地都是复制（29 条基线就是在这样的机器上采集的，输出全是 `copy(symlink 不可用，已复制)`），所以这些用户的视图今天已经是副本，并且在工作。
- **调研结论（2026-12-09，三份原文在 `source/research-*.md`，证据等级逐条标注）**：
  - Claude Code：官方 skills 文档原文称条目可以是指向目录的 symlink；该文档未提 junction，也未说明条目内的文件能否是 symlink。issue 侧的证据混杂且无维护者回复：#41177（Windows 条目级 junction：出现在列表里，首次调用前可能 `Unknown skill`）、#14836（macOS 条目级 symlink：有人报 `/skills` 显示 “No skills found” 而技能仍可用，也有人报正常；**仍 open**）、#38051 与 #34586（无 symlink 也出现不加载/Unknown skill，说明现象不能只归因于链接类型）。**结论：官方文档与社区报告并不一致，“`contents` 假设不成立”只在文档层面成立，实现层面没有确认。**
  - Codex：用户级技能 `~/.agents/skills` 为现行，`~/.codex/skills` 已弃用但仍被扫描（官方源码 `host_roots.rs`）；目录 symlink 官方支持（#8369，据评论者称 0.80.0 起）；Windows junction 未确认；源码 `discovery.rs` 的注释提示文件级 symlink 可能被省略。调研建议“首版优先用复制而非 junction 作兜底”。官方文档站对抓取返回 403，模型名与 profile 形态只有互相冲突的摘要和镜像。
  - CodeBuddy：技能、指令（`CODEBUDDY.md`）、settings `env`、`models.json`、MCP 多候选“取第一个存在”来自官方文档，但**由摘要工具读取而非逐字抓取**；技能 symlink/junction 官方无说法；官方内置模型清单未确认；WorkBuddy 与 CodeBuddy 是否共用 `~/.codebuddy` 未确认。
  - 三者“已安装”的可靠依据都是可执行文件（`claude`、`codex`、`codebuddy`），配置目录存在不可靠。
- **未取得、也不能在本变更里取得的证据**：三个 Agent 在 Windows 上对 junction/symlink 技能条目的实际发现行为。验证需要真实登录的 Agent 与会话，沙箱不能读真实用户目录，也没有这些 Agent 的凭据。设计因此**不把任何未验证的链接方式设为默认**：能力实现但默认关闭，按 Agent 用数据开关，验证后单独启用（D6）。
- **评审实测（Node v24.21.0，本机无 symlink 权限、junction 可建）**：`lstat` 对 junction 返回 `isSymbolicLink() === true`；`rmSync(junction, {recursive:true})` 只删链接、目标内容保留；`cpSync(dir)` 遇到 junction 会解引用成真实目录副本；悬空 junction 的 `existsSync` 为 false 而 `lstat` 成功。Electron 33 自带 Node 20，**以上在 Electron 运行时未验证**，D8 要求在其中复测。

## Goals / Non-Goals

**Goals:**

- 一个进程内可同时持有多个 Agent 的 client，各自的配置、视图、锁路径互不串扰；家目录、环境变量、项目根、平台均可注入。
- 新增 Agent 只靠描述（TS 对象或 `agents.toml`），不改核心代码；首版内置 `claude-code`、`codex`、`codebuddy` 三份描述，每个取值带证据等级。
- CLI 与桌面端的业务只调 SDK，两个入口只剩参数解析与渲染。
- `--json` 输出即 SDK 返回结构。
- 视图链接：能力就位——每技能一个链接、`auto` 模式的 symlink → junction → 复制、复制原子化、链接状态可查、备份不解引用链接。**默认行为不变。**

**Non-Goals:**

- 不做技能安装/更新/删除、场景模型、harness 并入场景、桌面端新页面（后三个变更）。
- 不写 TOML/YAML 的 MCP 投影器、指令文件与环境变量的投影器：本变更只**声明**这些面的位置、格式与证据，写入器随 `scene-model` 实现。Codex 的 MCP 投影在本变更内仍是“未配置，跳过”，与现状一致。
- 不改配置、锁、视图的文件格式；不改 CLI 现有文本输出（唯一例外见 Compatibility）。
- **不改任何内置 Agent 的默认链接风格或默认链接顺序**（`claude-code`/`codex` 仍是 `contents`）；不让 `CODEX_HOME` 等环境变量改变配置或视图位置。
- 不验证、不启用 `workbuddy`、`gemini`、`copilot`、`trae` 的新适配。
- 不处理 I-001、I-002、I-003；不修复共享目录（`copilot` 现用的 `~/.agents/skills`）上 prune 误删别的工具技能的既有问题（见 Risks）。

## Impact Analysis

- **Direct changes**
  - 新增 `src/sdk/`（`index.ts` 对外入口、`context.ts`、`client.ts`、`errors.ts`、`result.ts`）、`src/agents/resolve.ts`（叶子模块，D4）、`src/adapters/`（`schema.ts`、`builtin/{claude-code,codex,codebuddy,legacy}.ts`、`load.ts`、`detect.ts`、`entries/*.ts`）、`src/linking/`（`strategy.ts`、`atomic-copy.ts`、`status.ts`、`backup.ts`）、`src/cli/`（`entry.ts`、`render/*.ts`）、`src/legacy/compat.ts`（兼容包装的唯一落点，C6 删除）。
  - 修改（参数化）：`config.ts`、`lock.ts`、`materialize.ts`（含 `isSkillEntry`、`backupView`、`restoreView`）、`registry.ts`、`harness.ts`、`doctor.ts`、`profiles.ts`（由适配描述派生）、`service/*`。
  - 删除（C6）：`agent.ts` 的加载期副作用、`config.ts` 的路径常量、`src/legacy/compat.ts`。
  - 入口：`index.ts` 瘦身为 `cli/entry.ts` 加渲染；`electron/api.ts` 改为调用 client；`electron/main.ts` 过渡期保留，最后在运行期构造 client。
  - `package.json`：新增 `exports`，`declaration: true`，`files` 排除 `dist/electron/**/*.d.ts`；`main`、`bin` 不动。
- **Upstream / downstream and interfaces**
  - 新对外契约见 D2：只有标注为稳定的部分按 semver 管理；其余标 `@experimental`，允许后两个变更重写。
  - CLI 命令、参数、文本输出、退出码不变；桌面端 IPC 方法名与 `{ ok, data }` 结构不变。
  - 行为变化只有：默认 Agent 按检测选择（含无参帮助文字）、`link = auto` 新增取值（默认值不变）、复制回退原子化与临时目录命名、含链接视图的备份与恢复（原先对 junction 会解引用）。均在 Compatibility 单列。
- **Existing data and state**
  - 用户的 `config.toml`、`.skills.lock`、`harness.lock`、`agents.toml`、视图目录：格式不变。`link = auto` 是配置里新增的**允许值**，旧版本读到会按未知值回退（见 Compatibility）。
  - 不新增用户级状态文件；备份目录内新增一个点开头的清单文件（D6），旧版本恢复时忽略它。

## Decisions

### D1 `AgentContext`：把“进程常量”改为“按实例的上下文”

`buildContext({ agent, projectRoot?, home?, env?, platform? })` 是纯函数，返回只读对象：

```ts
interface AgentContext {
  adapter: AgentAdapter;          // 解析后的描述（用户 > 内置 > 模板）
  home: string;                   // 默认 os.homedir()
  env: Record<string, string|undefined>;  // 默认 process.env 的拷贝
  platform: NodeJS.Platform;      // 默认 process.platform
  projectRoot?: string;           // 调用方显式给出；不从 cwd 推断
  paths: { configDir; configFile; lockFile; harnessLockFile; viewDir; registryDir; sharedRegistryDir; agentsToml };
}
```

- `config.ts` 等的函数改为接受 `ctx`（或其 `paths` 子集）。旧的“无参 + 模块常量”签名在迁移期作为薄包装**集中放在 `src/legacy/compat.ts` 一个文件里**，内部用惰性的 `defaultContext()`（首次调用时按 `process.argv`/`process.env` 求值，等价于旧行为）。**包装只给尚未转换的调用方和旧测试用；从 C4 起运行期代码（`cli/*`、`electron/*`、`sdk/*`、`service/*`）不得 import 它**，用 grep 与 import 闭包测试守住，所以不会出现“client 用检测到的 Agent、旧签名用 `agent.ts` 的 workbuddy”这样的双重真相（C4–C6 之间包装只在测试里被引用）。
- **路径不随环境变量改变**：`buildContext` 只读取 `env` 里的 `SKILLS_AGENT`、`SKILLS_AGENT_BY_APP`、`PATH`、`PATHEXT`（可执行文件探测）。`CODEX_HOME`、`CLAUDE_CONFIG_DIR`、`CODEBUDDY_CONFIG_DIR` 只在 `agent.info()` 里作为告警出现（“检测到自定义配置目录，当前版本不跟随”），不改变任何路径。测试与基线采集脚本一律清除这三个变量。
- `findProjectRoot(cwd)` 保留为独立工具函数，只由入口调用，结果以 `projectRoot` 传入 client；服务层任何函数不得读 `process.cwd()`。
- **进程全局的读取位置（C6 定稿，`test/static-guards.test.ts` 守住）**：`process.cwd()`、`homedir()`、`process.env`、`process.argv` 只在入口文件读取（`index.ts`、`cli/entry.ts`、`electron/main.ts`、`electron/api.ts`）；其余文件只能作为公开函数可选参数的缺省值读取（`opts.x ?? 缺省值` 或参数缺省值），目前是 `config.ts` 的 `findProjectRoot`、`sdk/context.ts`、`sdk/index.ts`、`agents/resolve.ts`、`adapters/detect.ts`；任何非入口文件都不在模块加载时读取。
- `profiles.ts` 的 `p()`、`home`、`USER`、`AGENTS_TOML_PATH` 改由 `ctx.home` 派生：`loadUserAdapters(ctx)` 在 `buildContext` 内调用。
- 备选：保留全局常量，只用 `vi.resetModules()` 隔离。否决：无法在同一进程持有两个 Agent。
- 备选：做成持有可变状态的类。否决：无状态函数加显式上下文更易测，也避免两个 client 共享隐式缓存；每次调用读磁盘，与现状一致。

### D2 SDK 表面：`createClient` 与结构化结果

```ts
createClient(opts: { agent: string; projectRoot?: string; home?: string; env?: ...; platform?: ... }): Client
detectAgents(opts?: { home?; env?; platform? }): AgentDetection[]
resolveDefaultAgent(opts?: { argv?; env?; choiceFile?; home?; platform? }): { name; source }   // 叶子模块，D4
```

`Client` 按能力分组，每个方法同步返回，**不输出文字，不读 `process.cwd()`**：

| 分组 | 方法（本变更覆盖） | 稳定性 |
|---|---|---|
| `client.agent` | `info()`（名称、路径、适配、各面证据状态与告警）、`detect()` | **稳定** |
| `client.sync` | `run(opts)`、`restore(path, scope)` | **稳定** |
| `client.links` | `status()`（D6；`registry-foundation` 的 `list`/`doctor` 复用它，不得另造状态语义） | **稳定** |
| `client.settings` | `get()`、`set({mode?, link?, shareRegistry?})` | **稳定** |
| `client.scene` | `use`、`setActive`、`add`/`remove`、`list`、`effective`、`why` | `@experimental`（`scene-model` 会重写） |
| `client.registry` | `listSkills`、`init`、`orphans` | `@experimental`（`registry-foundation` 的 `init`→`import`、`store prune`→`store orphans` 为 BREAKING） |
| `client.harness` | `use`、`restore`、`list`、`add`、`remove`、`setScene`、`setModel`、`addMcp`、`removeMcp` | `@experimental`（并入场景） |
| `client.mcp` | `list`、`add`、`remove` | `@experimental` |
| `client.doctor` | `run()`（仍是依赖扫描） | `@experimental`（升级为健康检查） |

约定：
- **业务结果**用可判别联合 `{ status: 'ok'|'missing'|'duplicate'|'blocked'|… , … }`，沿用现有服务层写法；`index.ts` 里“先查重名再校验参数”的错误优先级保留在服务函数内。
- **动作条目**：现有输出的整句文字（`[dry-run] 将移除 …`、`(未 prune，保留) …`、`copy(symlink 不可用，已复制) …`、`已写入 N 个 MCP server`）由 `materialize` 与 `harness` 生成，枚举式的 `kind` 无法无损承载它们。因此 SDK 的动作条目是 `{ code, message, path? , label? }`：`code` 是稳定的机器标识（`link.symlink`、`link.junction`、`link.copy`、`prune.removed`、`prune.kept`、`backup.created`……），`message` 是与现状逐字相同的中文句子，渲染器**原样输出 `message`**（带 `label`/`path` 的两参数形式保持，防止路径里的 `%` 被当格式符）。`--json` 同时输出 `code` 与 `message`；对外契约以 `code` 为准，`message` 文案不承诺稳定。
- **I-001 留在渲染器里**：`harness restore`、`init --apply`、`sync --restore` 的“多输出下标与数组”缺陷属于 CLI 渲染（`forEach(log)`），SDK 结果是干净的 `actions[]`；`cli/render` 里保留带注释的 `forEach(log)` 以维持逐字节一致，将来修复只改渲染器，不构成契约破坏。
- **错误**：预期的业务失败用 `status`；I/O 与程序错误抛 `SdkError`（`code`：`CONFIG_PARSE`、`LOCK_CORRUPT`、`PATH_UNSAFE`…）。**非 `--json` 路径不捕获**，与现状一样作为未捕获异常（退出码 1 加堆栈，现有 `index.ts` 没有 `try`/`process.exit`，业务失败打印后退出码为 0）；**`--json` 路径**捕获并输出 `{ ok:false, error:{ code, message } }`，退出码 1。对 29 条基线的“全为 `exit=0`”不外推到异常路径，退出码语义写成：业务失败 0（同现状）、未处理异常 1。
- 校验（空名称、场景名非法等）属于新业务规则，**不在本变更**；桌面端走查发现的“空名称写坏配置”由 `scene-model`/`registry-foundation` 在重写写入路径时修复。

### D3 适配描述（Adapter）：声明式数据加代码兜底，取值带证据

证据等级：`verified`（本机实测）、`documented`（官方文档原文，直接取得）、`source`（官方源码或 schema）、`secondary`（官方文档的镜像、摘要或经摘要工具读取，**待复核**）、`unverified`（第三方或推断）、`absent`（该 Agent 没有此能力）。规则：**只有 `verified`/`documented`/`source` 的取值可以驱动默认行为；`secondary` 与 `unverified` 只在 `agent.info()` 里显示“待复核/待验证”**。本变更里驱动行为的取值全部来自现有代码，描述不改变现有行为，证据等级是信息，不是开关。

```ts
interface AgentAdapter {
  name; aliases; displayName;
  detect: { dirs: string[]; executables: string[] };      // 缺省时 dirs 由 viewDir 的上级目录推导
  skills: { user; project; marker: 'SKILL.md';
            link: { style: 'dir'|'contents';
                    auto: Partial<Record<Platform|'default', LinkKind[]>>;   // 仅 link=auto 时使用
                    evidence; note? } };
  mcp?:   { file: { user: Path[]; project: Path[] }; format: 'json'|'jsonc'|'toml'|'yaml';
            rootKey; entry; writer: 'json'|'none'; evidence };
  model?: { kind: 'file'|'ui-only'|'none'; shape?; user?; project?; field?; evidence };
  instructions?: { user: Path[]; project: Path[]; evidence };    // reserved：只声明，无消费者
  env?:   { file: Path[]; key: string; evidence };                // reserved：只声明，无消费者
  homeEnv?: { name: string; evidence };                           // 仅用于告警，不改路径（D1）
  extra?: Record<string, unknown>;
}
```

- **`reserved` 面的约束**：`instructions`、`env`、以及 `mcp.format` 为 toml/yaml 的取值，在本变更里没有使用者。为了防止误填，每个内置值都必须带 `evidence` 与 `source`（URL 或文件:行），由测试校验“内置描述的每个面都有证据与来源、`secondary`/`unverified` 项没有被默认行为引用”。
- **内置三份描述（现有取值保持不变，新增声明按证据标注）**
  - `claude-code`：技能 `~/.claude/skills`、`.claude/skills`（documented），`link.style = 'contents'`（**现状保持**），`auto.win32 = [symlink, junction, copy]`（unverified）；检测 `executables: ['claude']`、`dirs: ['~/.claude']`；MCP 项目 `.mcp.json`（documented）、用户 `~/.claude.json`（路径 documented，顶层 `mcpServers` 精确结构 unverified，沿用现有投影行为），`type` 取值 `stdio|http|sse`、有 `url` 必须写 `type`（documented，供后续写入器用）；模型 `settings.json` 的 `model`（documented）；指令候选 `~/.claude/CLAUDE.md`、`~/.claude/rules/<tool>.md`、项目 `.claude/rules/<tool>.md`、`CLAUDE.local.md`（documented；“哪个最合适”是推断，留给 `scene-model`）；环境变量 `settings.json` 的 `env`（documented，不展开 `~`、只增不删）；`homeEnv = CLAUDE_CONFIG_DIR`（documented，子路径 unverified）。
  - `codex`：技能 `~/.codex/skills`、`.codex/skills`（source：官方源码确认仍扫描但标为已弃用），`link.style = 'contents'`（**现状保持**），`auto.win32 = [symlink, copy]`（**不含 junction**，采纳调研建议）；`alternatives: ~/.agents/skills`（source，不启用，见 D7）；MCP `~/.codex/config.toml`、`.codex/config.toml`（仅受信任项目）、toml、表名 `mcp_servers`（source，字段全集见调研原文），`writer: 'none'`；模型顶层 `model`（source）；profile 形态 unverified 不使用；指令 `AGENTS.override.md` 优先于 `AGENTS.md`、项目向下逐目录、上限 32 KiB（secondary：来自镜像，源码另有佐证的部分标 source）；环境变量：config.toml 无“给 Codex 进程自身设 env”的键（absent，来自 schema 未见），只有 `shell_environment_policy.set` 与 MCP `env`；`homeEnv = CODEX_HOME`（source：必须是已存在目录）。检测以 `codex` 可执行为准，目录为弱信号。
  - `codebuddy`：技能 `~/.codebuddy/skills`、`.codebuddy/skills`（secondary），`link.style = 'dir'`（现状），`auto.win32 = [symlink, junction, copy]`（unverified）；MCP 用户候选 `[~/.codebuddy/.mcp.json, ~/.codebuddy/mcp.json, ~/.codebuddy.json]`、项目候选 `[.mcp.json, mcp.json]`、“取第一个存在”（secondary，摘要读取）、jsonc；模型 `models.json` 的 `models[]` 加 `availableModels`（secondary；即现有投影行为）；指令 `~/.codebuddy/CODEBUDDY.md`、`./CODEBUDDY.md`、`.codebuddy/rules/*.md`（secondary；`AGENTS.md` 仅无 `CODEBUDDY.md` 时作回退，`CLAUDE.md` 未确认不假定）；`env`（secondary）；`homeEnv = CODEBUDDY_CONFIG_DIR`（secondary）。官方内置模型清单、IDE 路径、`mcp add --scope` 默认行为：unverified，不填默认值。
- **声明与行为分离**：`mcp.writer` 与现有 `harness.ts` 的投影器一一对应；`entry`、`shape` 是闭集枚举，对应 `src/adapters/entries/*.ts` 的小函数，格式差异超出枚举时新增一个映射函数即可，不动核心。
- **兼容旧 profile**：`AgentProfile` 保留为描述的派生视图 `toLegacyProfile(adapter)`；`allProfiles()`/`resolveProfile()` 对全部内置 Agent 的输出逐字段不变，由新增的“字段快照测试”守住。
- **`agents.toml` 扩展**：现有键继续识别并映射到描述；新增可选键（`detect_exe`、`auto_order_windows`、`mcp_format`、`mcp_root_key`、`instructions_user`、`env_file`…），全部可省略，已有文件无需修改。同名覆盖内置，与现状一致。
- **检测的单一真源**：`detect` 是唯一定义。内置描述的 `detect.dirs` 显式写成与旧规则（视图目录的上级存在，含主目录/磁盘根特例）逐 Agent 等价的值，由测试对全部内置与自定义 Agent 断言“新检测结果 = 旧 `isInstalled` 结果”；自定义 Agent 未写 `detect` 时由 `view_dir` 推导，与现状一致。`installed` 保持 `desktop-agent-selection` 现行规则；`executables` 只产生 `evidence.executable`（在注入的 `env.PATH`/`PATHEXT` 里查文件是否存在，**不执行任何程序**）。哪个应作为“作用于全部检测到的 Agent”的判据留给 `scene-model`（Open Questions）。

### D4 默认 Agent 与来源；叶子模块

`resolveDefaultAgent` 就是 `service/agents.ts` 里已有的 `resolveStartupAgent`，移到**叶子模块 `src/agents/resolve.ts`**：它只依赖适配描述数据（`src/adapters/builtin/*`、`schema.ts` 的类型）与 Node 内置模块，**不得**经 `sdk/index.ts`、`config.ts`、`agent.ts`、`client.ts` 引入。`sdk/index.ts` 把它 re-export 给外部使用者，而 `main.ts`、`cli/entry.ts` 直接 import 叶子文件，不走 barrel。

- 顺序：显式（`--agent`、`SKILLS_AGENT`）> 记住的选择 > 第一个已检测到 > 兜底。`SKILLS_AGENT_BY_APP` 标记规则原样保留。CLI 没有记住的选择文件，传 `choiceFile: undefined` 跳过该层。
- **边界测试在 C1 改写**：现有 `test/service-agents-boundary.test.ts` 断言 `service/agents.ts` 的闭包恰为 `profiles.ts` 与自身。C1 之后 `profiles.ts` 会依赖适配描述，该测试在 C1 就失败，所以 C1 的任务里包含把它改写为“`agents/resolve.ts` 的闭包只能落在 `adapters/builtin/*`、`adapters/schema.ts`、Node 内置”，并保留故意引入 `agent.js`/`config.js`/`sdk/client` 时必须失败的负向检查。`main.ts` 的静态闭包测试同理维持。
- 兜底仍是 `workbuddy`（`desktop-agent-selection` 规格第 4 层），不在本变更改。基线夹具显式 `--agent workbuddy`（`capture.sh` 加 `export SKILLS_AGENT=workbuddy`，并清除上述三个环境变量）。
- **对老用户的影响（核实后的结论）**：每个 Agent 的 `configDir` 不同（workbuddy 是 `~/.config/skills`，claude-code 是 `~/.config/skills-claude-code`），改默认可能让用户“看不到”原来的订阅。但检测规则是“视图目录的上级存在”，而任何一次默认 workbuddy 的 `sync` 都会 `mkdir` 视图目录（`materialize.ts:70`），内置顺序又把 workbuddy 放第一，所以**用过默认行为的机器上检测结果仍是 workbuddy，行为不变**；只有从没成功 sync 过的机器（以及只 `init` 预览过的）才会改选，且那时没有旧数据可丢。残余风险：有 `~/.config/skills/config.toml` 但没有 `~/.workbuddy` 目录（手工建过配置）。处理：`agent.info()` 的告警里列出“存在另一个 Agent 的配置”，不改 CLI 文本输出；发布说明写明用 `--agent`/`SKILLS_AGENT` 固定。
- 无参帮助文字里的“（默认 workbuddy）”改为“（默认按检测选择，兜底 workbuddy）”，列入 Compatibility 的唯一文本变化；C0 把无参帮助输出加入基线，使这处变化可见而不是悄悄发生。

### D5 `--json` 与渲染分层

- 全局选项 `--json`，与 `--agent` 同级由入口剥离。有 `--json` 时只向 stdout 输出 SDK 结果的 JSON，警告与错误进结果的 `warnings`/`errors`；不带时走原渲染，文本逐字节不变。
- 渲染函数放 `src/cli/render/*.ts`，每个命令一个；`cli/entry.ts` 只剩参数解析、调用 client、选择渲染器。
- 结果类型定义在 `src/sdk/result.ts`，用“结果结构快照”测试固定字段名。含绝对路径的字段沿用现有值，不做归一化。
- 备选：`--json` 只输出 `{ lines: string[] }`。否决：对脚本没有价值，也无法让桌面端渲染自己的界面。

### D6 视图链接：能力就位，默认行为不变

- **默认不变**：配置 `link` 取值 `symlink` 的语义保持“按各 Agent 现有 `link.style` 创建 symlink，失败回退复制”，**不引入 junction**；`copy` 保持。新增**可选取值 `auto`**：按适配描述的 `link.auto[platform]` 顺序依次尝试（`symlink` → `junction` → `copy`），只在用户把 `link` 设为 `auto` 时生效。新建配置的默认值保持 `symlink`。把默认改为 `auto`、把 `claude-code`/`codex` 的 `link.style` 由 `contents` 改为 `dir`，**是验证通过后的单独数据变更**（改描述的一行取值），不在本变更的行为里（Open Questions 3）。基线因此不变：基线机器上 `symlink` 失败仍回退复制，输出保持 `copy(symlink 不可用，已复制) …`。
- **junction**：`fs.symlinkSync(src, dst, 'junction')`，不需要管理员权限，`src` 为绝对路径；仅 `platform === 'win32'` 且 `link = auto` 且描述的 `auto.win32` 含 `junction` 时尝试。动作条目 `code` 为 `link.junction`。
- **原子复制与原子换入**（适用于 `dir` 风格在默认 `symlink` 下的链接与复制回退、`auto` 的每一种落地方式：都先在临时名下准备好再换入，所以链接或复制失败时保留原条目；`contents` 风格在默认 `symlink` 下的逐文件链接与回退不变，仍是先删后建）：复制到**点开头的临时目录** `.<name>.tmp-<pid>-<seq>`，成功后把旧条目改名为 `.<name>.old-<pid>-<seq>`，再把临时目录改名为目标，最后删除旧目录；失败回滚（删临时目录、旧目录改回），错误作为该技能的一条失败动作（`link.copy.failed` / `link.failed`）返回，不抛出中断整次 sync，也不进入 `SyncResult.errors`（后者表示解析失败、未同步）。**点开头保证现有 `isSkillEntry`（排除以 `.` 开头的名字）与各 Agent 的技能扫描（至少 Codex 跳过隐藏目录）都不会把残留当成一个重复技能**；`materialize` 在重建开头清理符合我方精确命名模式 `^\.[^/]+\.(tmp|old)-\d+-\d+$` 的残留，不动其他隐藏项。Windows 上目录被占用导致改名失败（EPERM/EBUSY）时：保留旧条目、记录 `link.copy.failed` 错误并继续其他技能，不做第二次尝试。已知保留的窗口：`contents` 风格在默认 `symlink` 下重建仍是“先删后建”，期间 Agent 看不到该技能，与现状一致，不在本变更解决。
- **`contents` 风格下的 `auto`**：symlink 一步保持“真实目录 + 内部逐文件链接”（任一文件链接失败即整步失败）；junction 与复制按整个技能目录一个条目落地。这样 symlink 可用时不改变该 Agent 现有的风格。
- **备份与恢复保留链接**（评审发现 `cpSync` 会把 junction 解引用成整份副本）：`backupView` 改为 `lstat` 感知——真实目录与文件照常复制，符号链接与 junction 不复制内容，而是把“条目名 → 目标路径”记入备份目录内的点开头清单 `.skills-links.json`；`restoreView` 先还原真实内容，再按清单用当前策略重建链接：配置 `link = copy` 时复制，`symlink` 时 symlink → 复制，`auto` 时按适配描述的顺序（如 `codex` 不用 junction）；junction 只在 Windows 且目标为目录时尝试；配置无法读取时按 `symlink`。目标已不存在则记为悬空并给出警告。没有链接的视图，备份内容与旧格式完全一致；旧备份可照常恢复；清单文件对旧版本不可见（点开头）。测试：含 junction 的视图备份后体积不随目标增大、恢复后仍是链接。
- **状态查询** `client.links.status()`：对解析集中每个技能返回 `link | copy | copy-stale | dangling | missing | foreign`。`link`：`lstat` 为符号链接（Windows 上 junction 也被报告为符号链接，实测，**不区分 symlink 与 junction**）且 `realpath` 落在注册表该版本目录；`dangling`：链接存在但目标不存在；`copy`：真实目录且与注册表版本哈希一致（哈希沿用 `crypto.ts`）；`copy-stale`：哈希不一致，且该技能记录在视图对应的 lock 里（由本系统写入过）；`foreign`：同名但不是我们建的——链接指向别处、不是目录、没有技能标记文件，或内容不一致且 lock 里没有它（没有 lock 视为没有记录；lock 损坏抛出 `LOCK_CORRUPT`）；`missing`：无条目。这是链接状态语义的单一定义，`registry-foundation` 的 `list` 与 `doctor` 复用。
- **删除安全**：prune 与重建用 `rmSync(target, {recursive:true})`，Node 24 实测对 junction 只删链接。Electron 33 的 Node 20 未测，**D8 要求把该用例也在 Electron 运行时里跑**；`isSkillEntry` 用 `statSync` 跟随链接，悬空链接会被判为“非目录”而被跳过（不会被 prune，保持现状），测试固定这一点。
- **验证门禁（仅管“启用”，不管“合并”）**：要把某个 Agent 的 `link.style` 改为 `dir`、或把默认 `link` 改为 `auto`，需要真机证据：用户在自己的机器上对一个临时命名的无害技能（如 `zz-link-probe`）分别用 symlink、junction、复制放进真实技能目录，在该 Agent 新会话里确认能否列出并调用，结果记入 verification.md。这一步会触碰用户真实目录，**必须由用户亲自做或明确授权，工具不自动做**。本变更合入不依赖该验证。

### D7 Codex 技能目录：保持 `~/.codex/skills`

`~/.agents/skills` 是现行位置，但 Gemini、Copilot 也读它（`copilot` 的视图目录本来就是它，该共享目录上 prune 会删掉别的工具技能的问题**今天就存在**，见 Risks，不是本变更引入）。要让 Codex 改用它，必须先有“只删自己建的条目”（以 `.skills.lock` 为准）的 prune，属于 `registry-foundation`。所以描述里把 `~/.agents/skills` 记为 `alternatives`，首版仍用 `~/.codex/skills`（官方源码确认仍扫描，但标为已弃用，将来可能被移除）。**需用户确认的取舍。**

### D8 回归守卫：基线与特征测试先行

- **C0 先冻结**：CLI 基线 29 条（显式 `--agent workbuddy`，清除三个配置目录环境变量）重采，与旧基线逐字节一致；**无参帮助输出加入基线**；`AgentProfile` 全部内置字段快照；`config.ts` 路径常量与 `buildContext` 派生值对照测试（每个内置 Agent 与一个自定义 Agent，断言新旧相等）；新旧检测结果等价测试。
- **补充文本守卫**：基线只覆盖“symlink 不可用 → `copy(…)`”变体，其余分支文本（`symlink …`、`copy(contents，…)`、`(未 prune，保留)`、`[dry-run] …`）无字节级守卫。C0 新增 `materialize` 与 `harness` 的**逐分支文本快照测试**（用可注入的 `fsOps` 驱动每个分支），渲染器改动与动作条目结构化都由它们守住。
- **补充基线**：对 `claude-code`、`codex`、`codebuddy` 各采一组最短命令序列（`init --apply`、`add`、`sync`、`list`、`harness use --dry-run`）。由于默认行为不变，三组在 C6 前必须与首次采集逐字节一致，无需“差异逐行解释”。基线脚本把绝对路径写死为 `C:/Users/018720/...` 且结果取决于本机有没有 symlink 权限，基线头部注明这一点；比对只在同一环境内进行。
- **真实 Windows 链接测试**（在沙箱临时目录，不用注入）：junction 创建、`lstat`/`realpath`、悬空 junction、`rmSync` 不穿透目标、含 junction 的备份与恢复、`auto` 链回退；同一组用例**再用 Electron 自带运行时跑一遍**（`ELECTRON_RUN_AS_NODE=1` 运行测试脚本，沙箱四个环境变量全覆盖）。注入式 `fsOps` 测试补充覆盖失败分支（symlink EPERM、junction 失败、复制中途失败、改名失败）。
- **其余新增测试**：双 client 隔离（两个 `home`、两个 Agent，交错调用 sync/add/harness，断言文件只落在各自目录）；`agents.toml` 自定义 Agent 仅靠描述接入；`--json` 结构快照与 `SdkError` 的 `--json` 渲染；`exports` 烟雾测试。
- **跳过用例**：现有 2 个依赖真实 symlink 权限的用例在本机必然跳过，验收 1 的“跳过数不增加”以 2 为基数；真实 symlink 路径（尤其 `dir` 链接与 `auto` 的 `symlink` 分支）需要一台有 symlink 权限的 Windows（开发者模式）跑一次，结果记入 verification.md，不作为合入门禁。
- **静态守卫**：C3 起 `src/service/*`、`src/sdk/*` 不得 import `legacy/compat.ts` 或 `config.ts` 的路径常量；C4 起 `cli/*`、`electron/api.ts` 只允许从 `../sdk/index.js` 与 `../agents/resolve.js` import 业务能力（验收 8 判定为“经由对外入口”，由测试读取 import 语句核对）；C6 起 `process.cwd()`、`homedir()`、对 `process.env` 的直接读取**只允许出现在两个命名文件**：`src/cli/entry.ts` 与 `src/electron/main.ts`（以及它们调用的 `findProjectRoot` 默认参数），其余零例外。

### D9 迁移顺序、兼容窗口、停止条件

迁移顺序（每步保持构建与测试全绿，每步单独可回退）：

1. **C0 冻结基线**（D8）。不改业务代码。
2. **C1 上下文与适配描述（纯加法）**：`buildContext`、`AgentAdapter`、三份内置描述、`toLegacyProfile`、`agents/resolve.ts` 叶子模块；`profiles.ts` 由描述派生；`agent.ts`、`config.ts` 常量仍在，值与新派生值由对照测试证明一致；边界测试按 D4 改写。
3. **C2 低层参数化**：`config`、`lock`、`materialize`、`registry`、`harness`、`doctor` 增加接受 `ctx` 的实现，旧签名挪到 `legacy/compat.ts`。双 client 隔离测试在此检查点通过。
4. **C3 服务层与 client**：`service/*` 改接 `ctx`，补齐未覆盖的流程（`init`、`list`、`why`、`doctor`、`store`、harness 增删改、`mcp list`、设置），建立 `src/sdk/`；`index.ts`、`api.ts` 仍走旧路径，基线、IPC 特征测试与逐分支文本快照证明服务层补齐没有改行为。
5. **C4 入口切换**：拆出 `cli/render`，所有命令走 client，加 `--json`，默认 Agent 检测接入 CLI；`api.ts` 的 `dispatch` 走 client。此后运行期代码不再 import `legacy/compat.ts`。基线 29 条逐字节一致，IPC 特征测试通过，验收 6、7、8 的测试加入。
6. **C5 链接能力**（D6）：`linking/*`（含 `auto`、junction、原子复制、链接感知的备份恢复、状态查询）；默认行为不变，基线与补充基线逐字节一致；真实 Windows 链接测试（含 Electron 运行时）通过，证据写入 verification.md。**此检查点不包含任何默认值变更**。
7. **C6 收尾**：删除 `agent.ts` 的加载期副作用、`config.ts` 常量、`legacy/compat.ts`；`main.ts` 在运行期构造 client（保留“选择后重启”的产品行为，因为桌面端的切换方式在 `desktop-ui-v2` 才改）；删除已无意义的闭包与一致性测试，保留 `SKILLS_AGENT_BY_APP` 自锁测试；加 `exports`、类型声明、烟雾测试；静态守卫收紧；`probe-startup.mjs` 复测。

**兼容窗口**：C1 至 C4 期间，旧签名与新签名并存，旧签名只在 `legacy/compat.ts`，窗口内两条路径行为不得分叉（对照测试逐项比较）；C4 起运行期不再触达旧路径，C6 关闭窗口。窗口不对外开放（SDK 入口在 C6 才导出），不存在对外弃用期。

**停止条件**（出现任一项即停下，回到设计或向用户报告）：
- CLI 基线（含无参帮助以外的 29 条与三组补充基线）出现未解释的字节差异，或逐分支文本快照失败，或 `npm test` 新增失败、跳过数超过基数 2；
- 双 client 隔离测试发现任何文件写入了另一个 client 的路径；
- 任何测试或走查触碰了用户真实的 `~/.claude`、`~/.codex`、`~/.codebuddy`（发现即停，并把触碰范围写进执行记录）；
- Electron 运行时里“删除 junction 不穿透目标”的用例失败（整个设计里数据丢失后果最重的一环）；
- C3 发现为得到统一的结构化结果必须改变现有输出，说明渲染分层需要重议。

## Compatibility

- **CLI**：命令、参数、文本输出、退出码不变；`--json` 是新增选项。**唯一的文本变化**：无参帮助里“默认 workbuddy”那句话。业务失败退出码仍为 0，未处理异常仍为 1（`--json` 下异常输出 JSON 且退出码 1）。
- **默认 Agent**：按检测选择（D4）。用过默认行为的机器因 `~/.workbuddy` 已存在而结果不变；只有从未成功同步过的机器会改选，且无旧数据可丢。可用 `--agent`/`SKILLS_AGENT` 固定。属于预期变化，写进发布说明。
- **桌面端**：IPC 方法名与返回结构不变；Agent 识别与重启切换的产品行为不变，`desktop-agent-selection` 规格不改。
- **配置与数据**：`config.toml`、`.skills.lock`、`harness.lock`、`agents.toml` 格式不变。`link` 新增允许值 `auto`：旧版本读到未知的 `link` 值时按其现有逻辑处理（`copy` 之外一律当 `symlink`），所以回退到旧版本仍可用；新建配置默认仍写 `symlink`。
- **视图**：默认情况下所有 Agent 的条目形态不变；只有用户把 `link` 设为 `auto` 才可能出现 junction。复制回退改为原子（临时目录改名），对用户可见的差别只有：失败时不再留下半成品。备份目录内可能多一个点开头的 `.skills-links.json`（仅当视图里有链接）。
- **库的对外契约**：`createClient` 等是新增导出；`exports` 只暴露入口，`main` 与 `bin` 不动保证 Electron 与 CLI 启动。此前包里没有 `exports`，深层 import `dist/*` 理论可用但文档没有承诺。

## Regression Scope

- 全量：`npm run build`、`npm test`；CLI 基线 29 条与无参帮助；三个 Agent 的补充基线；`materialize`/`harness` 的逐分支文本快照。
- 桌面端：`api-characterization`、`api-harness-characterization`、`api-agents` 三组特征测试；`probe-startup.mjs` 9 个情形（真实 Electron，沙箱环境变量全覆盖）；`npm run app:dev` 冒烟（`exports` 不得影响 Electron 入口）；`tsconfig.preload.json` 构建与声明文件生成互不影响。
- 链接与备份：`materialize.test.ts` 全部现有用例（含 2 个因无权限而跳过的）；真实 Windows 链接测试；视图重建前备份与 `--restore`（含旧格式备份）。
- 自定义 Agent：`profiles-custom-case.test.ts`、`profiles.test.ts`。
- 范围外缺陷 I-001、I-002、I-003：不修复，其回归用例保持“仍复现”（I-001 的复现位置移到 `cli/render`）。

## Rollback

- 每个检查点一次提交，可单独 `git revert`。默认行为不变，所以 C1 至 C6 都不改变用户数据格式，回退即回到旧代码，用户无需任何操作。
- 若用户已把 `link` 设为 `auto` 并产生 junction：旧版本读到 `auto` 按 `symlink` 处理，下一次 `sync` 会按旧逻辑重建条目（旧版会先备份视图）；`sync --restore <path>` 可还原备份（旧版不识别 `.skills-links.json`，链接条目在旧版还原后需再次 `sync` 重建）。
- 启用门禁后的数据变更（把某 Agent 的 `link.style` 改为 `dir`、默认 `link` 改为 `auto`）单独提交，失败时 revert 该提交即可，无需动代码。
- 沙箱走查与测试产生的临时目录由走查者删除；任何一步触碰了真实目录，则以对应 `.bak.*` 备份还原并如实记录。

## Checkpoints

L4：每个检查点处停下，由用户确认再进入下一个。

| 检查点 | 内容 | 通过条件 |
|---|---|---|
| C0 | 冻结基线、逐分支文本快照、对照测试 | 29 条与无参帮助重采一致；快照与对照测试在旧代码上通过；`npm test` 基数记录（含 2 个跳过） |
| C1 | `AgentContext`、适配描述、三份内置描述、`agents/resolve.ts`、边界测试改写 | 旧常量与 `buildContext` 派生值一致；profile 字段快照与新旧检测等价；边界负向检查有效；build 与 test 不新增失败 |
| C2 | 低层参数化 + 双 client 隔离 | 验收 3 的测试通过；基线一致；低层模块除 `legacy/compat.ts` 外不读常量 |
| C3 | 服务层与 `createClient`，补齐流程 | 特征测试、基线与文本快照一致；每个 client 方法有返回结构测试；`service/*`、`sdk/*` 不 import 兼容层 |
| C4 | 入口切换、`--json`、默认 Agent 检测 | 基线 29 条一致；验收 6、7、8 的测试通过；IPC 特征测试一致；运行期代码不再引用兼容层 |
| C5 | 链接能力、原子复制、链接感知备份、状态查询 | 默认行为下基线与补充基线逐字节一致；真实 Windows 链接测试在 Node 24 与 Electron 运行时通过；验收 5 的证据（`link = auto` 的回退链）记入 verification.md；验证门禁的真机步骤只管后续“启用”，不阻塞合入 |
| C6 | 删除兼容层、`exports`、探针复测 | 验收 1 至 8 全部有证据；`probe-startup` 9 个情形通过；静态守卫零例外（命名文件除外） |

## Risks / Trade-offs

- [动作条目保留原句 `message`，SDK 并非完全“无文字”] → 对外契约以 `code` 为准，`message` 声明不稳定；换来渲染逐字节不变与最小改动。
- [结构化后渲染偏差] → 逐分支文本快照 + 29 条基线；停止条件已列。
- [默认行为不变意味着 `claude-code`/`codex` 仍用 `contents`，其在 Windows 上的有效性没有被本变更改善] → 这是有意的：官方文档与社区报告不一致，不拿用户当前能工作的形态去换未验证的；启用路径与门禁见 D6。
- [共享的 `~/.agents/skills`（`copilot` 现用）上 prune 会删别的工具的技能；`isSkillEntry` 把任何含 SKILL.md 的目录都当受管] → 既有问题，不由本变更引入也不修复；D7 避免让 Codex 也进入该目录；`registry-foundation` 做“只删自己建的条目”。建议另记一条范围外问题（待用户决定是否记入 `issues.md`）。
- [`mcp` 候选文件“取第一个存在”：CodeBuddy 同时有 `mcp.json` 与 `.mcp.json` 时，写 `.mcp.json` 会遮蔽旧文件] → 本变更不扩展现有投影行为；`registry-foundation` 的健康检查加入“被遮蔽候选”告警。
- [`secondary`/`unverified` 取值被误当事实] → 证据等级随字段存放，测试校验每个内置值有来源，且默认行为不引用这两档；落地前人工复核原页，复核结论回填描述与 verification.md。
- [一次改动贯穿约 45 处引用加若干隐性依赖，容易漏改导致两个 client 串扰] → C2 的隔离测试交错调用所有写入路径；兼容层集中单文件；停止条件第二项。
- [`exports` 与声明文件可能影响 Electron/tsx 入口、打包体积] → `main`/`bin` 不动，`files` 排除 `dist/electron/**/*.d.ts`，C6 跑 `app:dev` 冒烟与探针。
- [Electron 内置 Node 20 与测试用 Node 24 的文件系统行为差异] → D8 在 Electron 运行时复跑链接用例。

## Open Questions

1. **“已检测到”的判据**：本变更保持“视图目录的上级存在”（规格不变），另给可执行文件探测。`scene-model` 的“作用于全部检测到的 Agent”应采用哪个？调研显示只看目录会把仅装了桌面端/IDE 插件的机器误判为装了 CLI。建议：目录存在或可执行文件找到即“已检测到”，仅目录存在时标“弱”，不创建视图目录以外的东西。可在 `scene-model` 设计时再定。
2. **没有检测到任何 Agent 时的兜底**：仍为 `workbuddy`，还是改为报错并提示 `--agent`？建议报错，但这会改变 `desktop-agent-selection` 规格，需要单独的规格变更。
3. **何时、由谁启用链接默认值**：验证门禁通过后，（a）把 `claude-code`/`codex` 的 `link.style` 改为 `dir`，（b）把新建配置的默认 `link` 改为 `auto`。这两项是数据变更，建议放在 `registry-foundation` 合入之后，或作为 `agent-adapter-sdk` 之后的一个独立小变更；需要用户决定。
4. **档位映射预设放在哪个变更**：proposal 把它列在适配描述里；设计推迟到 `scene-model`（档位是场景概念，`extra` 预留了位置）。已同步改 proposal 的相应一句，等用户确认。

## Review Resolution

| 评审条目 | 处理 |
|---|---|
| 1 junction 优先改变基线 | 默认不引入 junction；`auto` 为可选取值，默认值不变；补充基线与逐分支快照（D6、D8、Compatibility） |
| 2 备份解引用 junction | `backupView`/`restoreView` 链接感知，`.skills-links.json` 清单，测试（D6） |
| 3 `.tmp/.old` 被当作技能 | 改为点开头临时名，精确模式清理；改名失败的降级行为（D6） |
| 4 unverified 当默认 | 默认行为全部不变，`auto` 与链接风格切换由数据开关加门禁；Codex 的 `auto` 顺序去掉 junction；补全 #14836 等反例（Context、D3、D6） |
| 5 ESM 加载顺序 | `agents/resolve.ts` 叶子模块；边界测试 C1 改写；兼容层集中且 C4 起运行期不得引用（D1、D4、D9） |
| 6 默认 Agent 影响 | 核实：用过默认的机器因 `~/.workbuddy` 存在而不变；`detect` 为单一真源并有等价测试；帮助文字变化纳入基线（D3、D4、Compatibility） |
| 7 退出码与日志结构 | 改写退出码描述；动作条目保留原句 `message` 加稳定 `code`；I-001 留在渲染器（D2） |
| 8 检查点条件矛盾 | 兼容层放一个文件；零例外限定两个命名入口文件；更正引用计数与隐性依赖（Context、D8） |
| 9 环境变量改路径 | 不改路径，只告警；测试清除三个变量（D1、D3） |
| 10 验收 5 与删除安全 | 真实 Windows 链接测试加 Electron 运行时复跑；跳过基数与验证环境说明（D8、D9） |
| 11 稳定面与范围 | 稳定/`@experimental` 分级；`links.status` 与 `agent.info` 的归属；`reserved` 面加证据来源测试；proposal 同步（D2、D3） |
| 12 数量与共享目录 | 本版不改 `contents`，该条随之消解；共享目录既有问题写入 Risks（D7、Risks） |
| 13 证据过度 | 新增 `secondary` 档，CodeBuddy、镜像来源项降级，证据随字段保存（D3） |
| 14 `exports` 判定 | 验收 8 以“只经 `sdk/index.js` 与叶子模块 import”判定，声明文件范围写明（D8、Impact） |
| 15 原子复制范围 | 只覆盖 `dir`/`auto` 的复制；`contents` 回退不变；先删后建窗口保留并写明（D6） |
