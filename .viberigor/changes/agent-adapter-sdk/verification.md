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
