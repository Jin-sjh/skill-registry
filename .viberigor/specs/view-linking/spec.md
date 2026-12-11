# view-linking Specification

## Purpose

定义视图中每个技能条目的可选链接策略、复制回退的完整性、含链接视图的备份与恢复，以及统一的链接状态查询，使 Windows 无符号链接权限时仍有可用且可检查的结果。

## Requirements

### Requirement: 默认链接行为不变
配置 `link` 取值 `symlink` 与 `copy` 时，系统 SHALL 保持改动前的行为：各 Agent 按现有链接风格创建符号链接，失败时回退为复制并在输出中如实标注；新建配置的默认值 MUST 仍是 `symlink`；MUST NOT 创建 junction。

#### Scenario: 无权限时回退复制
- **WHEN** 在没有符号链接权限的 Windows 上同步，`link` 为 `symlink`
- **THEN** 条目以复制落地，输出为“copy(symlink 不可用，已复制) …”，与改动前逐字相同，不出现 junction

### Requirement: 可选的 auto 链接策略
系统 SHALL 接受 `link = auto`：按 Agent 描述中该平台的顺序依次尝试，Windows 上为符号链接、junction、复制，`codex` 的顺序不含 junction。每次落地的动作记录 SHALL 如实标注实际采用的方式。junction MUST 只在 Windows、`link = auto` 且描述允许时创建。旧版本读到 `auto` 时按 `symlink` 处理。

#### Scenario: 符号链接无权限时用 junction
- **WHEN** 在 Windows 上，符号链接创建失败、junction 可建，`link = auto`，同步一个 `claude-code` 技能
- **THEN** 条目是指向注册表版本目录的 junction，动作记录标为 junction

#### Scenario: junction 也失败时复制
- **WHEN** 符号链接与 junction 都创建失败，`link = auto`
- **THEN** 条目以复制落地，动作记录标为复制并说明原因

#### Scenario: Codex 不使用 junction
- **WHEN** `link = auto`，`codex` 的符号链接创建失败
- **THEN** 直接回退为复制，不尝试 junction

### Requirement: 复制回退是原子的
整目录的复制回退（链接风格为整个技能目录一个链接，或 `auto` 的复制）SHALL 先复制到点开头的临时目录，成功后再换入目标；任何一步失败 MUST 回滚，不留下半成品，该技能的错误 MUST 记入结果并继续处理其他技能。临时与待删除的目录名 MUST 以点开头，使其不会被视为技能；重建开始时 SHALL 清理符合本系统命名模式的残留，MUST NOT 触碰其他隐藏项。

#### Scenario: 复制中途失败
- **WHEN** 复制某技能到一半发生 I/O 错误
- **THEN** 目标位置保持原样，不存在不完整的技能目录，结果中有该技能的错误，其余技能照常处理

#### Scenario: 残留不被当作技能
- **WHEN** 视图目录里留有上次中断遗留的 `.<name>.tmp-…` 目录
- **THEN** 它不被列为技能，下一次重建开始时被清理

#### Scenario: 目录被占用无法改名
- **WHEN** Windows 上换入目标时因目录被占用而改名失败
- **THEN** 旧条目保留，记录该技能的复制失败，其余技能继续

### Requirement: 备份与恢复保留链接
视图重建前的备份 SHALL 对符号链接与 junction 只记录“条目名与目标路径”到备份目录内点开头的清单，MUST NOT 复制其指向的内容；恢复时 SHALL 先还原真实内容，再按当前策略重建链接，目标已不存在时 SHALL 标为悬空并给出警告。没有链接的视图，备份内容 MUST 与改动前格式相同；改动前生成的备份 MUST 仍可恢复。

#### Scenario: 含 junction 的视图备份
- **WHEN** 视图里有一个指向很大目录的 junction，执行会触发备份的同步
- **THEN** 备份目录的体积不随该目标变大，清单记录了该条目与目标

#### Scenario: 恢复后仍是链接
- **WHEN** 用 `--restore` 恢复上述备份
- **THEN** 该条目恢复为链接，目标内容不被复制

#### Scenario: 旧格式备份
- **WHEN** 恢复改动前生成的备份
- **THEN** 恢复成功，行为与改动前相同

### Requirement: 删除链接不触及目标内容
prune 与重建删除符号链接或 junction 条目时 SHALL 只删除该链接本身，MUST NOT 删除其指向的目录内容；悬空链接 MUST 被跳过而不是被 prune，与改动前一致。

#### Scenario: 删除 junction
- **WHEN** prune 删除一个指向注册表版本目录的 junction
- **THEN** 链接消失，注册表版本目录及其中文件完整保留

#### Scenario: 悬空链接不被 prune
- **WHEN** 视图里有目标已不存在的链接条目，执行带 prune 的同步
- **THEN** 该条目被跳过，保持现状

### Requirement: 统一的链接状态查询
系统 SHALL 提供链接状态查询，对解析集中的每个技能返回以下之一：`link`（符号链接或 junction，且指向注册表的该版本目录）、`dangling`（链接存在而目标不存在）、`copy`（真实目录且与注册表版本哈希一致）、`copy-stale`（真实目录但哈希不一致）、`foreign`（同名但不是本系统创建）、`missing`（没有条目）。符号链接与 junction MUST 不作区分。该语义是链接状态的唯一定义。

#### Scenario: 各状态
- **WHEN** 视图里分别有链接、悬空链接、内容一致的副本、内容过期的副本、同名的外来目录、以及缺失的技能
- **THEN** 查询结果依次为 `link`、`dangling`、`copy`、`copy-stale`、`foreign`、`missing`

### Requirement: 启用新链接默认值需要真机验证
把任一 Agent 的链接风格改为整个技能目录一个链接，或把新建配置的默认 `link` 改为 `auto`，SHALL 只在用户于自己的机器上对一个临时命名的无害技能验证该 Agent 的新会话能列出并调用后进行，且 MUST 作为单独的数据变更提交；本变更自身 MUST NOT 修改任何默认链接值。

#### Scenario: 本变更不含默认值变更
- **WHEN** 检查本变更交付的内置描述与默认配置
- **THEN** 各 Agent 的链接风格与新建配置的 `link` 默认值与改动前相同
