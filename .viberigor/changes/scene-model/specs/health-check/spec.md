# Spec Delta

## ADDED Requirements

### Requirement: 迁移状态检查
`doctor` SHALL 检查共享场景文件能否解析，并报告：存在未迁移的旧 Agent 配置（警告）、存在未完成迁移的残留（错误，提示下一条命令会自动复原）、被 `--skip-agent` 排除的 Agent（警告）。`doctor` 与 `doctor --fix` MUST NOT 触发迁移。

#### Scenario: 未迁移
- **WHEN** 存在旧结构的 Agent 配置，运行 `skills doctor`
- **THEN** 报告未迁移的警告，没有文件被修改

## MODIFIED Requirements

### Requirement: 检出投影被外部改动
投影 MCP 与模型时 SHALL 在投影记录中按目标文件记录写入内容的摘要（含 codex 的 TOML 文件，摘要从解析后的受管表与顶层模型计算）。`doctor` SHALL 逐条重新计算目标文件中对应内容的摘要并比较，不同即报告该文件“投影被外部改动”。只改了定义库或场景里的定义、尚未重新投影时 MUST NOT 报告为外部改动。某条记录没有摘要时 SHALL 报告“无法判断，重新执行 use 后可检查”。

#### Scenario: 用户手改了投影
- **WHEN** 投影后用户直接修改了目标文件里受管的 MCP 条目
- **THEN** 报告该文件的投影被外部改动

#### Scenario: 定义已改未投影
- **WHEN** 投影后只修改了 MCP 定义库里的定义，目标文件未动
- **THEN** 不报告外部改动

#### Scenario: 旧锁
- **WHEN** 投影记录是 `scene-model` 之前写的，没有摘要
- **THEN** 报告“无法判断，重新执行 use 后可检查”

#### Scenario: Codex 的 TOML
- **WHEN** 对 codex 投影后，用户修改了 `[mcp_servers.search]` 中的 command
- **THEN** 报告 `~/.codex/config.toml` 的投影被外部改动
