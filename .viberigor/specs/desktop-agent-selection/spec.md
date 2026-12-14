# desktop-agent-selection Specification

## Purpose
让桌面端在启动时确定要管理哪个 Agent 的技能（显式指定、记住的选择、检测顺序），能识别本机上已有的 Agent 并列出它们；检测与查询都不改动任何 Agent 的技能数据。界面不再提供“选择 Agent 并重启”，场景切换作用于全部检测到的 Agent（见 desktop-workbench）。

## Requirements

### Requirement: 检测本机已有的 Agent
桌面端 SHALL 对每个已知 Agent 判断其目录是否已在本机出现，判断只依赖目录是否存在，MUST NOT 创建、修改或读取这些目录中的内容。已知 Agent 包括内置的和用户在 `agents.toml` 中自定义的。

#### Scenario: 主目录下有 `.claude` 与 `.codex`
- **WHEN** 主目录下存在 `.claude` 与 `.codex` 目录，其余已知 Agent 的目录都不存在
- **THEN** `claude-code` 与 `codex` 被判为已检测到，其余被判为未检测到，且检测前后主目录的文件列表不变

#### Scenario: 视图目录直接位于主目录下的自定义 Agent
- **WHEN** 某个自定义 Agent 的视图目录的上级恰好是主目录
- **THEN** 以该视图目录自身是否存在为准，而不是因为主目录存在就判为已检测到

### Requirement: 启动时确定 Agent 的取值顺序
桌面端 SHALL 按以下顺序确定启动时的 Agent：显式指定（`--agent` 参数，或用户在外部设置的 `SKILLS_AGENT`）、记住的选择、按内置顺序第一个已检测到的 Agent（内置顺序之后是自定义 Agent）、`workbuddy`。记住的选择不是已知 Agent 时，SHALL 忽略该级并落到下一级，MUST NOT 报错；显式指定的名字不做已知名单的限制，照常使用。同时 SHALL 记录最终取值的来源：显式指定、记住的选择、已检测到或默认。

#### Scenario: 没有任何指定也没有检测到
- **WHEN** 没有显式指定、没有记住的选择，且没有任何 Agent 目录
- **THEN** 使用 `workbuddy`，来源为默认

#### Scenario: 记住的选择优先于检测
- **WHEN** 记住的选择是 `codex`，而 `.workbuddy` 与 `.codex` 都存在
- **THEN** 使用 `codex`，来源为记住的选择

#### Scenario: 记住的选择无效
- **WHEN** 记住的选择指向一个不存在的 Agent 名、文件内容损坏或文件不存在
- **THEN** 忽略记住的选择，按检测结果或默认取值，不报错

#### Scenario: 显式指定优先于一切
- **WHEN** 以 `--agent claude-code` 启动，同时记住的选择是 `codex`
- **THEN** 使用 `claude-code`，来源为显式指定

#### Scenario: 应用自己写入的环境变量不算显式指定
- **WHEN** 应用重启后，环境变量 `SKILLS_AGENT` 带着上一次启动由应用写入的值
- **THEN** 该值不被当作显式指定，仍按记住的选择与检测结果重新取值

### Requirement: 查询 Agent 列表
桌面端的 `getAgents` 接口 SHALL 继续返回原有的 `current` 与 `profiles`，并 SHALL 新增 `source` 与 `agents`。`agents` 中每项包含名称、是否已检测到、是否为当前 Agent。当前项 SHALL 按规范名判定，使用别名或不同大小写启动时界面里仍恰有一个当前项；启动时的 Agent 不在已知名单内时，SHALL 把它作为额外一项追加到列表末尾。单个 Agent 的检测出错时 SHALL 视为未检测到，MUST NOT 使整个查询失败。

#### Scenario: 默认情况
- **WHEN** 没有 `--agent`，环境变量也未设置，调用 `getAgents`
- **THEN** `current` 为 `workbuddy`，`profiles` 含内置 Agent 名，`source` 为默认，`agents` 中恰有一项 `current` 为真

#### Scenario: 以别名启动
- **WHEN** 以 `--agent claude` 启动，调用 `getAgents`
- **THEN** 顶层 `current` 为 `claude`，`agents` 中名为 `claude-code` 的一项 `current` 为真

#### Scenario: 以未知名字启动
- **WHEN** 以环境变量 `SKILLS_AGENT=foo` 启动，`foo` 不在已知名单中
- **THEN** `agents` 末尾有一项 `foo`，其 `current` 为真
