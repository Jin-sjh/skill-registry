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
