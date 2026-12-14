# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
