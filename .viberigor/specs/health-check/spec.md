# health-check Specification

## Purpose

`doctor` 检查技能系统的整体健康：配置、视图、副本、Agent 目录、投影与技能依赖。默认只报告；`--fix` 只做先备份、可撤销的安全修复，不删除内容、不改配置与注册表。

## Requirements

### Requirement: 配置与目录检查
`doctor` SHALL 检查全局配置、项目配置、来源索引与 `harness.lock` 能否解析，当前 Agent 视图目录的上级目录是否存在，以及注册表里版本目录名与 frontmatter 版本是否一致，每项输出通过、警告或错误。某个文件无法解析时 SHALL 报告该项为错误并继续其余检查，不中止。

#### Scenario: 配置损坏
- **WHEN** 全局 `config.toml` 无法解析，运行 `skills doctor`
- **THEN** 该项报告为错误，其余能执行的检查照常输出，退出码为 0

#### Scenario: Agent 目录缺失
- **WHEN** 当前 Agent 视图目录的上级目录不存在
- **THEN** 报告 Agent 目录缺失

### Requirement: 视图检查
`doctor` SHALL 对订阅解析出的技能报告 `dangling` 与 `copy-stale`（取自统一的链接状态查询，不另定义状态）；并扫描视图目录里的全部条目，另外报告：链接目标不存在、链接指向注册表之外、含 `SKILL.md` 却不在解析结果里的条目。

#### Scenario: 悬空链接与过期副本
- **WHEN** 视图里 alpha 是悬空链接、beta 是内容与注册表不一致的副本
- **THEN** 分别报告 alpha 悬空、beta 副本过期

#### Scenario: 不在解析结果里的悬空链接
- **WHEN** 视图里有一个指向已不存在目录的链接，它对应的技能已不在任何场景中
- **THEN** 该条目被报告为链接目标不存在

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

### Requirement: 依赖扫描保持不变
`doctor` 的结果 SHALL 包含现有的依赖扫描（正文里提到、却没有在 `depends_on` 中声明的技能）。SDK 的 `doctor.run()` 与桌面端的 `doctor` 接口 SHALL 继续只返回依赖扫描结果，结构不变；健康检查由新方法提供。

#### Scenario: 桌面端 doctor 接口
- **WHEN** 运行桌面端接口的特征测试，不修改测试
- **THEN** `doctor` 返回的 `{ findings }` 与改动前相同

### Requirement: 默认只报告
`doctor` 不带 `--fix` 时 MUST NOT 修改任何文件。

#### Scenario: 只读
- **WHEN** 视图里有悬空链接与过期副本，运行 `skills doctor`
- **THEN** 命令前后视图、注册表、配置逐字节不变

### Requirement: --fix 的修复范围
`doctor --fix` SHALL 只处理在解析结果中、且注册表版本目录存在的条目：`dangling` 按当前链接策略重建，`copy-stale` 用注册表内容重新复制。其余问题只报告。修复完成后 SHALL 重新检查并输出结果。

#### Scenario: 重建与刷新
- **WHEN** alpha 悬空、beta 副本过期，二者的注册表版本都存在，运行 `skills doctor --fix`
- **THEN** alpha 恢复为链接或副本，beta 与注册表内容一致，复查结果中两项都通过

#### Scenario: 注册表版本不存在
- **WHEN** 悬空链接对应的注册表版本已被删除
- **THEN** 该条目只被报告，不被修改

### Requirement: --fix 先备份视图
`doctor --fix` 修改视图之前 SHALL 先备份该视图，备份 MUST 出现在 `restore` 列表中。刷新过期副本会覆盖视图里的内容，预览与结果 SHALL 写明被覆盖的条目与备份位置。

#### Scenario: 覆盖用户改过的副本
- **WHEN** 用户直接修改了视图里 beta 副本的内容，运行 `skills doctor --fix`
- **THEN** 结果写明 beta 被注册表内容覆盖及备份位置，从该备份可以取回改过的内容

### Requirement: --fix 不删除、不改配置与注册表
`doctor --fix` MUST NOT 删除任何视图条目，MUST NOT 修改配置文件、注册表、来源索引、`.skills.lock` 与 `harness.lock`。

#### Scenario: 前后逐字节不变
- **WHEN** 运行 `skills doctor --fix`
- **THEN** 注册表、全部配置文件与两个锁文件在命令前后逐字节相同

### Requirement: 迁移状态检查
`doctor` SHALL 检查共享场景文件能否解析，并报告：存在未迁移的旧 Agent 配置（警告）、存在未完成迁移的残留（错误，提示下一条命令会自动复原）、被 `--skip-agent` 排除的 Agent（警告）。`doctor` 与 `doctor --fix` MUST NOT 触发迁移。

#### Scenario: 未迁移
- **WHEN** 存在旧结构的 Agent 配置，运行 `skills doctor`
- **THEN** 报告未迁移的警告，没有文件被修改
