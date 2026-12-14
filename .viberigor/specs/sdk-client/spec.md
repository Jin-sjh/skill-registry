# sdk-client Specification

## Purpose

提供按 Agent 与项目实例化的进程内库，使命令行与桌面端共用同一套业务入口，业务结果结构化返回，并让命令行支持机器可读的 JSON 输出。

## Requirements

### Requirement: 按 Agent 与项目创建独立的 client
系统 SHALL 提供 `createClient`，接收 Agent 名，可选的项目根、家目录、环境变量与平台。同一进程内 SHALL 能同时持有多个 client；各自的配置、锁、视图与注册表路径 MUST 只由各自的参数决定，MUST NOT 互相影响。client 的方法 MUST NOT 读取进程当前目录，也 MUST NOT 输出文字。

#### Scenario: 同一进程两个 Agent
- **WHEN** 为 `claude-code` 与 `codex` 各创建一个 client，交错调用同步、添加订阅、harness 操作
- **THEN** 文件只写入各自 Agent 的配置与视图目录，另一个 Agent 的目录内容不变

#### Scenario: 注入家目录
- **WHEN** 创建 client 时传入一个临时目录作为家目录
- **THEN** 所有读写都在该目录之下，用户真实的 Agent 目录不被读取或修改

#### Scenario: 项目根必须显式给出
- **WHEN** 未传项目根而进程当前目录位于某个项目内
- **THEN** client 仍只做全局范围的操作，不自行推断项目根

### Requirement: 业务结果是结构化的
client 的每个方法 SHALL 返回结构化结果：预期的业务失败（不存在、重名、被阻止等）用带 `status` 的结果表示，不抛出；动作记录为 `{ code, message, path?, label? }`，`code` 是稳定的机器标识，`message` 是与改动前输出逐字相同的中文句子。I/O 与程序错误 SHALL 抛出带稳定错误码的 `SdkError`。

#### Scenario: 业务失败不抛出
- **WHEN** 对不存在的技能执行移除
- **THEN** 返回 `status` 为“不存在”的结果，不抛出异常

#### Scenario: 配置损坏抛出带错误码的异常
- **WHEN** `config.toml` 无法解析
- **THEN** 抛出 `SdkError`，其 `code` 为 `CONFIG_PARSE`

### Requirement: 公开表面分稳定与实验两级
系统 SHALL 把 `agent`、`sync`、`links`、`settings` 分组与 `createClient`、`detectAgents`、`resolveDefaultAgent` 标为稳定接口，其签名与语义在 `scene-model` 中不变；`scene`、`registry`、`harness`、`mcp`、`doctor`、`backups`、`projects`、`config` 分组与多 Agent 入口 SHALL 标注为实验性，允许后续变更重写。`harness` 分组 SHALL 另标为过期，方法名保留，内部改为对场景的封装。包 SHALL 通过 `exports` 暴露入口与类型声明，`main` 与 `bin` 保持不变。

#### Scenario: 实验性接口有标注
- **WHEN** 查看 `scene` 分组的类型声明
- **THEN** 声明带有实验性标注

#### Scenario: 新分组同样标注为实验性
- **WHEN** 查看 `projects` 分组的类型声明
- **THEN** 声明带有实验性标注

#### Scenario: harness 分组标为过期
- **WHEN** 查看 `harness` 分组的类型声明
- **THEN** 声明带有过期标注，方法名与改动前相同

#### Scenario: 入口可被引用
- **WHEN** 从另一个项目引用包的入口并调用 `createClient`
- **THEN** 类型检查通过且可正常调用

### Requirement: 命令行与桌面端只经入口调用业务
命令行入口与桌面端接口 SHALL 只通过 SDK 入口与默认 Agent 解析模块调用业务能力，MUST NOT 直接引用物化、锁、harness 等底层模块。命令的文本输出由命令行的渲染层负责。

#### Scenario: 静态核对
- **WHEN** 检查命令行入口、渲染层与桌面端接口文件的 import 语句
- **THEN** 业务能力只来自 SDK 入口与默认 Agent 解析模块

### Requirement: 现有命令行输出不变
系统 SHALL 保持现有命令的参数、文本输出与退出码不变：业务失败退出码为 0，未处理的异常退出码为 1。以下例外由 `registry-foundation` 引入：无参帮助的默认 Agent 说明改为“默认按检测选择，兜底 workbuddy”，并列出新命令；`init`、`list`、`why`、`doctor`、`store prune` 的输出按各自的新规格改变；`harness restore` 与 `sync --restore` 不再输出数组下标与数组。以下例外由 `scene-model` 引入：`use`、`sync` 在未显式指定 Agent 时按 Agent 分段输出；`use` 的收窄与投影输出、`add` 的校验与覆盖提示、`mcp add` 与 `mcp remove` 的新提示、`import --apply` 与 `install --apply` 的订阅相关输出、`harness` 命令的过期提示；空订阅不再表示全部技能所导致的结果变化；无参帮助列出 `scene`、`config`、`agent`、`migrate`。其余输出 MUST 与改动前逐字节一致。

#### Scenario: 基线命令输出逐字节一致
- **WHEN** 在固定 Agent 与沙箱下运行基线命令，不带 `--json`
- **THEN** 除上述例外对应、已重新冻结的条目外，输出与改动前逐字节一致

#### Scenario: 旧 list 的输出仍可得到
- **WHEN** 在基线沙箱中运行 `skills list --effective`，且该条目不受空订阅变化影响
- **THEN** 输出与改动前 `skills list` 的基线逐字节一致

#### Scenario: 分支文本一致
- **WHEN** 触发同步中的每个输出分支（链接、复制、未 prune 保留、dry-run 预览等），恢复类输出除外
- **THEN** 每条输出句子与改动前逐字相同

### Requirement: 所有命令支持 --json
命令行的所有命令 SHALL 支持全局选项 `--json`：此时只向标准输出写一份合法 JSON，内容为 SDK 返回结构，警告与错误进入结果；业务失败退出码为 0。出现未处理异常时 SHALL 输出 `{ ok: false, error: { code, message } }` 且退出码为 1。不带该选项时输出不受影响。

#### Scenario: 同步的 JSON 输出
- **WHEN** 运行 `skills sync --dry-run --json`
- **THEN** 标准输出是合法 JSON，包含动作列表，每项有 `code` 与 `message`

#### Scenario: 配置损坏时
- **WHEN** 配置无法解析，运行带 `--json` 的命令
- **THEN** 输出 `ok` 为 false 的 JSON，`error.code` 为 `CONFIG_PARSE`，退出码为 1

### Requirement: 命令行按检测选择默认 Agent
命令行 SHALL 与桌面端共用同一套取值顺序：显式指定（`--agent`、`SKILLS_AGENT`）、按内置顺序第一个已检测到的 Agent、`workbuddy`；命令行没有“记住的选择”这一级。最终取值的来源 SHALL 可被查询。应用自己写入的 `SKILLS_AGENT` 标记规则保持不变。

#### Scenario: 只有 .claude
- **WHEN** 没有任何指定，主目录下只有 `.claude`
- **THEN** 默认 Agent 为 `claude-code`，来源为“已检测到”

#### Scenario: 已用过默认行为的机器
- **WHEN** 主目录下已有 `.workbuddy`（此前默认同步过）与 `.claude`
- **THEN** 默认 Agent 仍为 `workbuddy`

#### Scenario: 显式指定优先
- **WHEN** 传入 `--agent codex`，主目录下只有 `.claude`
- **THEN** 使用 `codex`，来源为显式指定

### Requirement: 查询 Agent 信息时提示其他 Agent 的现有配置
`client.agent.info()` SHALL 返回名称、各路径、适配描述各面的证据状态与告警；当另一个 Agent 的配置目录里已存在 `config.toml` 时，SHALL 在告警里列出，使从默认 Agent 改为按检测选择时不会静默地看不到原有订阅。

#### Scenario: 存在另一个 Agent 的配置
- **WHEN** 当前 Agent 为 `claude-code`，而 `~/.config/skills/config.toml` 存在
- **THEN** 告警里列出“存在 workbuddy 的配置”，不改变命令行的文本输出

### Requirement: 多 Agent 的入口
SDK SHALL 提供实验性入口，按主目录、环境、平台与项目根创建，对全部检测到的 Agent 执行 `use` 与 `sync` 并按 Agent 返回结果；它与按单个 Agent 创建的 client 共用同一套业务实现。

#### Scenario: 多 Agent 切换
- **WHEN** 检测到两个 Agent，用多 Agent 入口执行 `use('work')`
- **THEN** 结果包含两个 Agent 各自的状态与动作

### Requirement: 写入结果附带迁移报告
SDK 中会改变场景模型的方法在触发迁移时 SHALL 在结果的可选字段中附带迁移报告；迁移受阻时 SHALL 抛出带错误码的错误（`MIGRATION_BLOCKED`）；设置了禁止迁移的环境变量时 SHALL 返回 `migration-required` 状态。稳定分组 `settings` 的方法 MUST NOT 触发迁移。

#### Scenario: 设置不触发迁移
- **WHEN** 存在未迁移的旧配置，调用 `client.settings.set({ mode: 'strict' })`
- **THEN** 只修改当前 Agent 配置中的 mode，没有共享场景文件被创建
