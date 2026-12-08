# 测试基线

记录日期：2026-12-08　基于提交：516dc6b（检查时 HEAD；本次新增的文件尚未提交）　环境：Windows 11 Pro 10.0.26300，Node.js v24.21.0，npm 12.2.3，Git Bash 作为脚本运行环境

## 检查结果

| 类别 | 命令 | 结果 | 备注 |
|---|---|---|---|
| 构建 | `npm run build` | 通过（退出码 0） | `tsc` 严格模式，输出 `dist/` |
| 类型检查 | 同构建（`tsc`） | 通过 | 没有单独的类型检查命令 |
| Lint | 不适用 | 不适用 | `package.json` 未配置 lint 脚本 |
| 单元测试 | `npm test` 中的 `config`、`yaml`、`version`、`profiles`、`resolver`、`lock` | 通过 | 见下方汇总 |
| 集成测试 | `npm test` 中的 `harness`、`materialize`、`api-characterization` | 通过 | 使用临时目录，不触碰真实用户目录；`materialize` 中 2 个 symlink 用例跳过（本机无 symlink 权限） |
| 端到端测试（CLI） | `bash .viberigor/artifacts/project/context/baseline-cli/capture.sh <目录>` | 29 条命令全部退出码 0 | 在固定的临时 HOME 下运行，输出保存在 `baseline-cli/out/`（输出中已把备份时间戳归一化为 `<ts>`） |
| 端到端测试（桌面端） | 未运行 | 未运行 | 需要 `npm run app:dev` 并手工走查，未做 |
| CI | 不适用 | 不适用 | 仓库内没有 CI 配置 |

`npm test` 汇总（2026-12-08，C0 之后）：10 个文件，84 个用例通过，2 个跳过。

> 注：本节原先的汇总为 9 个文件、62 个用例，是在新增 `api-harness-characterization.test.ts`（22 个用例）之前记录的。

## 本次新增的测试与基线产物

- `test/api-characterization.test.ts`（12 个用例）：固定桌面端 API 当前的可观察行为，供“抽取共享服务层”重构前后比对。覆盖 `getAgents`、`setScene`（只写配置，不同步）、`addScene`、`setMode`、`setLink`、`addSkill`（全局订阅会立即同步）、`sync`（dry-run 不写文件和锁；实际运行建立链接并写锁；同名多版本取最高版本）、`listSkills`、`storePrune`（只预览，不删除）。
- `baseline-cli/capture.sh` 与 `baseline-cli/out/`：29 条 CLI 命令的标准输出与退出码。包括 `list`、`add`、`use`、`sync --dry-run`、`why`、`doctor`、`mcp`、`harness use`（dry-run、实际运行、缺场景、无备份）、`harness restore`（有备份、无备份、未找到）、`store prune`、`add --project`、`remove --project`。脚本在沙箱的 `proj/` 目录中运行（带 `.git` 作为项目根标记），不会把文件写进仓库。同一台机器上重复采集两次，结果完全一致。
- `test/api-harness-characterization.test.ts`（22 个用例）：固定桌面端 harness、MCP 定义、项目订阅与 sync 的 summary 与恢复分支的当前行为。其中 `mcpAdd` 重复名的返回结构是 `{ ok: true, data: { error } }`，这是现状。

## 已知失败

无。当前没有失败的用例。

已知的输出缺陷（测试未覆盖，基线保留现状）：

| 用例或检查 | 现象 | 原因（已知的话） | 处理计划 |
|---|---|---|---|
| `harness restore dev`（基线第 17 条，及第 24 条） | 行首多出 `0 [ … ]` | `forEach(log)` 把下标与数组传给了 `log`，见 I-001 | 范围外问题，不在本基线修复；重构时保持输出一致 |
| `harness restore dev`（基线第 24 条，删除目标文件并重新投影之后） | 恢复的是第一次投影留下的旧备份，而不是“没有可恢复的备份” | `mergeLock` 保留了旧的备份路径，见 I-003 | 范围外问题，不在本基线修复；基线按现状固定 |

## 环境差异（影响基线解读）

- 本机没有 symlink 权限，CLI 基线里全部视图条目都是 `copy(symlink 不可用，已复制)`。也就是说，基线采集的是**复制模式**，没有覆盖真实的 symlink 路径。
- 在有 symlink 权限的环境中，同一脚本的输出会变为 `symlink …`。重构后的比对应在同一环境下进行。

## 覆盖缺口

| 模块或行为 | 当前保护 | 缺口 |
|---|---|---|
| `src/index.ts`（CLI，约 840 行） | 仅 `capture.sh` 的 20 条命令，靠人工比对输出 | 没有自动化断言；`use`、`init`、`remove`、`harness` 的多数分支、各类错误提示未覆盖 |
| `src/electron/api.ts`（桌面端，约 570 行） | `api-characterization.test.ts` 的 12 个用例 | 未覆盖 `init`、`why`、`doctor`、`removeSkill`、`removeScene`、`harness*`、`mcp*`；桌面端界面未覆盖 |
| `src/registry.ts` | 没有直接测试，只经 API 间接覆盖 | `planMigrate`、`runMigrate`、`migrateLegacyRegistries` 未覆盖 |
| `src/config.ts` 的 TOML 写入 | `config.test.ts` 覆盖读写的正常路径 | 字符串转义未覆盖，见 I-002 |
| symlink 模式（`dir` 与 `contents`） | `materialize.test.ts` 的 2 个用例在本机跳过 | 本机无法验证真实 symlink 行为 |
| 桌面端界面（`public/`） | 无 | 全部未覆盖，需要 `npm run app:dev` 手工走查 |

## 行为差异（待确认，不是缺陷记录）

以下是 `api.ts` 与 `index.ts` 在相同操作上的行为差异，由 `api-characterization.test.ts` 固定下来。重构时必须保持，或由用户决定统一的方向：

- CLI 的 `use <scene>` 会切换场景并同步；桌面端的 `setScene` 只写配置，不同步。
- 桌面端的 `addSkill`（全局）会立即同步；CLI 的 `add` 也会同步，两者一致。
- 桌面端的 `storePrune` 把空订阅的场景视为引用所有技能的最高版本，CLI 的 `store prune` 使用同样的解析，结果一致（基线第 2 条：`demo-alpha@1.0.0` 为待移除）。

## 对提案的修正

`proposal.md` 的验收条件 3 写了 `use <scene> --dry-run`，但 `use` 命令没有 `--dry-run` 选项（`src/index.ts` 的 `cmdUse` 只接受场景名）。基线采集改用 `use work` 在临时 HOME 下执行。这个修正需要用户确认后再改提案。
