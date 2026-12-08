# 范围外问题

提交方式：未设置
提交位置：未设置

## I-001 恢复视图与配置时，CLI 多打印出数组下标和原始数组

- 状态：待提交
- 严重程度：低
- 发现于：2026-12-08，前置阶段 3（测试基线），阶段 3；提交 516dc6b
- 位置：`src/index.ts:93`、`src/index.ts:196`、`src/index.ts:198`、`src/index.ts:611`、`src/index.ts:615`（均为 `.forEach(log)`）
- 现象：`harness restore dev` 的输出为 `0 [ '已恢复 … ' ]`，行首多出数组下标 `0`，后面跟着整个数组。原因是 `forEach` 把 (元素, 下标, 数组) 三个参数都传给了 `log`。恢复本身成功。
- 预期：每条动作单独一行，只输出文本，与 `sync` 的其他输出一致。
- 复现：在基线夹具中执行 `harness restore dev`（基线采集脚本第 17 条，`.viberigor/artifacts/project/context/baseline-cli/out/17-harness-restore.txt`）。
- 影响：所有用 `forEach(log)` 输出动作的路径都会出现，包括 `sync --restore`、`init --apply` 与 harness 恢复。不影响数据，只影响输出可读性。
- 范围外的原因：抽取共享服务层的任务要求输出逐字节不变，这一修复会改变输出，应单独做。
- 补充：无。

## I-002 写入 config.toml 与 .skills.toml 时字符串没有转义

- 状态：待提交
- 严重程度：低
- 发现于：2026-12-08，前置阶段 3（测试基线），阶段 3；提交 516dc6b
- 位置：`src/config.ts`（`saveConfig` 对 `active_scene`、`mode`、`link`、`active_harness`、场景名、harness 的 `scene` 直接拼接；`saveProjectConfig` 对 `name` 与项目订阅直接拼接）
- 现象：这些值含反斜杠或双引号时，写出的 TOML 无效，之后 `loadConfig` 会失败。`lock.ts` 的 `q()` 已做完整转义，`config.ts` 的 MCP 字段使用了 `tomlStr`，两处都没有覆盖这些字段。
- 预期：所有字符串字段统一转义，与 `lock.ts` 一致。
- 复现：未核实。推断：`skills add x --scene 'a\b'` 之类的名字会写出无效文件，需要在测试中确认。
- 影响：名字里含特殊字符的用户，配置文件会损坏，所有命令都会失败，直到手工修复。触发条件少见。
- 范围外的原因：与当前前置阶段的任务无关，修复需要单独的任务和测试。
- 补充：无。
