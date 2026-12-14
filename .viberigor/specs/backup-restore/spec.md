# backup-restore Specification

## Purpose

统一列出与恢复视图、MCP 投影、模型投影以及技能卸载与更新的备份，并限制每个目标保留的备份份数，使覆盖与删除类操作都可以撤销。

## Requirements

### Requirement: 列出全部备份
`restore` 不带参数 SHALL 按已知位置与命名规则扫描并列出备份：已知 Agent 的全局视图与当前项目视图的 `<视图目录>.bak.<时间戳>`，投影文件（各 Agent 适配描述中可写入的 MCP 与模型文件，含 TOML 格式，以及投影记录中的全部目标文件）的 `<文件>.bak.<时间戳>`，注册表的卸载与更新备份。同一文件只列一次。本变更之前产生的备份 SHALL 同样被列出。迁移备份 MUST NOT 出现在列表中（由 `migrate --rollback` 处理）。每条备份 SHALL 有稳定 ID `<类型>:<目标>:<时间戳>` 与当次列表的序号。

#### Scenario: 列出四类备份
- **WHEN** 已有一次视图备份、一次 MCP 投影备份、一次模型投影备份和一次卸载备份，运行 `skills restore`
- **THEN** 四条备份都被列出，各有 ID 与序号

#### Scenario: 旧备份
- **WHEN** 视图目录旁有改动前版本生成的 `.bak.<时间戳>` 目录
- **THEN** 它出现在列表中

#### Scenario: Codex 的投影备份
- **WHEN** 对 codex 投影过一次 MCP 与模型
- **THEN** `~/.codex/config.toml` 的备份只列出一条

### Requirement: 恢复前预览
`restore <序号或 ID>` 不带 `--apply` SHALL 显示该备份的 ID 与将被覆盖或恢复的内容，不修改任何文件。序号或 ID 不存在时 SHALL 返回业务失败的结果，不抛出。

#### Scenario: 预览零写入
- **WHEN** 运行 `skills restore 1`
- **THEN** 输出该备份的 ID 与将被覆盖的目标，任何文件都不变

#### Scenario: 编号不存在
- **WHEN** 运行 `skills restore view:不存在:2020-01-01T00-00-00-000Z`
- **THEN** 报告备份不存在，退出码为 0

### Requirement: 恢复视图与投影
`restore <序号或 ID> --apply` 对视图备份 SHALL 按“备份与恢复保留链接”的规则恢复；对 MCP 与模型备份 SHALL 把备份内容写回目标文件。恢复之前 SHALL 先为当前内容做一份备份，使恢复本身可以撤销。

#### Scenario: 恢复 MCP 投影
- **WHEN** 选择一份 MCP 备份执行恢复
- **THEN** 目标文件内容与该备份相同，恢复前的内容出现在新的一份备份中

### Requirement: 恢复技能备份
恢复卸载备份 SHALL 把版本目录移回原位置并恢复它的来源记录，原位置已存在时 SHALL 拒绝；恢复的版本内容 MUST 与卸载前逐字节相同，MUST NOT 带入备份的元数据文件。恢复更新备份 SHALL 先把当前版本按更新的方式备份，再换入备份的内容。

#### Scenario: 卸载后恢复
- **WHEN** 卸载 demo@1.0.0 后恢复对应的卸载备份
- **THEN** demo/1.0.0 回到注册表，锁哈希与卸载前相同，来源记录恢复

#### Scenario: 原位置已存在
- **WHEN** 卸载 demo@1.0.0 后又重新安装了 demo@1.0.0，再恢复卸载备份
- **THEN** 拒绝恢复，注册表不变

### Requirement: 每个目标保留最近 20 份备份
同一目标（同一视图目录、同一投影文件、同一技能名）的备份 SHALL 只保留时间戳最新的 20 份。清理 SHALL 在命令的全部写入完成之后执行，只删除完全符合命名规则、时间戳可解析的条目。删除含链接的视图备份时 SHALL 只删除链接本身，MUST NOT 删除链接目标的内容。

#### Scenario: 超过上限
- **WHEN** 某视图已有 20 份备份，又一次同步产生了第 21 份
- **THEN** 最旧的一份被删除，剩余 20 份

#### Scenario: 旧备份里的 junction
- **WHEN** 被清理的旧视图备份里有指向注册表版本目录的 junction
- **THEN** 备份被删除，注册表版本目录完整保留

### Requirement: 保留上限不删除仍在使用的备份
保留清理 MUST NOT 删除本次命令读取或创建的备份，MUST NOT 删除投影记录中任一目标文件记录的备份路径，也 MUST NOT 删除迁移备份。

#### Scenario: 恢复最旧的一份
- **WHEN** 已有 20 份备份，恢复其中最旧的一份
- **THEN** 恢复成功，被恢复的那份没有在本次命令中被删除

#### Scenario: 锁引用的备份
- **WHEN** 投影记录中某目标文件的备份是该文件最旧的备份，又产生了新的备份
- **THEN** 锁引用的备份被保留

#### Scenario: 迁移备份
- **WHEN** 某 Agent 配置旁有迁移备份，且该目录下其他备份超过 20 份
- **THEN** 迁移备份被保留

### Requirement: harness 恢复回到投影前的配置
投影记录 SHALL 按目标文件分条：每条记录该文件的受管条目、模型、摘要、备份路径与最近一次投影的场景。同一场景对同一文件连续投影时 SHALL 保留第一次投影前的备份路径；本次投影时目标文件不存在（因此没有备份）时 SHALL 清空该条的备份路径；以另一个场景投影该文件时 SHALL 重新记录。删除受管条目只依据该文件自己的记录。锁中的场景名（及兼容的 harness 名）SHALL 取最近一次投影的值；本次没有投影的目标文件保留原有记录。旧格式的记录 SHALL 能被读取并转为按文件的记录。

#### Scenario: 连续投影
- **WHEN** 对同一场景连续执行两次 `use`，再恢复该目标文件的投影
- **THEN** 目标文件回到第一次投影之前的内容

#### Scenario: 目标文件被删除后再投影
- **WHEN** 投影后删除了目标文件，再次投影，然后执行 `harness restore`
- **THEN** 不会用过时的备份覆盖当前文件

#### Scenario: 切换场景
- **WHEN** 从场景 A 切换到场景 B 投影
- **THEN** 投影记录中的场景名与模型是 B 的

#### Scenario: 全局与项目来回切换
- **WHEN** 先 `use A --scope project` 投影到项目级文件，再 `use B` 投影到用户级文件
- **THEN** 用户级文件中与 A 的受管条目同名的手写条目不被删除，项目级文件的记录保持不变

### Requirement: 原有的恢复入口继续可用
`sync --restore <路径>` 与 `harness restore <名>` SHALL 继续可用，结果与新的 `restore` 一致。它们的输出 SHALL 逐条打印恢复信息，MUST NOT 输出数组下标或整个数组。

#### Scenario: 恢复输出不带下标
- **WHEN** 运行 `skills harness restore <名>`，恢复了 MCP 与模型两项
- **THEN** 输出两行恢复信息，没有下标数字或数组内容
