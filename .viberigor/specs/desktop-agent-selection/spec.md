# desktop-agent-selection Specification

## Purpose
让桌面端在启动时确定要管理哪个 Agent 的技能，能识别本机上已有的 Agent，并允许用户在界面中选择、记住这个选择；检测与选择都不改动任何 Agent 的技能数据。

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

### Requirement: 在界面中选择并记住 Agent
桌面端 SHALL 提供 `setAgent` 接口，接收一个已知 Agent 的规范名，把它写入记住的选择，并通知应用重启。选择 SHALL 只写一个位于桌面应用自己数据目录下的文件，MUST NOT 写入任何 Agent 的配置目录、注册表、视图目录或锁文件。名字不是规范名（别名、大小写不同、未知名）时 SHALL 拒绝；当前 Agent 由显式指定得到时 SHALL 拒绝并说明原因；选择的就是当前 Agent 时 SHALL 不写文件、不重启。写入失败时 SHALL 返回错误且不重启，并清理遗留的临时文件。

#### Scenario: 选择另一个 Agent
- **WHEN** 当前来源不是显式指定，调用 `setAgent` 选择 `codex`
- **THEN** 返回成功并标明需要重启，记住的选择变为 `codex`，沙箱中除该文件外其余文件内容不变

#### Scenario: 显式指定时拒绝
- **WHEN** 以 `--agent` 或用户设置的 `SKILLS_AGENT` 启动，调用 `setAgent`
- **THEN** 返回错误，说明需要去掉显式指定才能在界面中切换，不写任何文件

#### Scenario: 非规范名
- **WHEN** 调用 `setAgent` 传入 `claude`（别名）或未知名字
- **THEN** 返回“未知的 Agent”错误，不写文件

#### Scenario: 选择当前 Agent
- **WHEN** 调用 `setAgent` 传入当前 Agent 的规范名
- **THEN** 返回成功且不需要重启，不写文件

#### Scenario: 重启后沿用并可再次切换
- **WHEN** 用户选择 `codex` 并确认，应用重启，随后再选择 `claude-code`
- **THEN** 重启后的应用使用 `codex` 且来源为记住的选择，第二次选择同样成功，不被当作显式指定而拒绝

### Requirement: 概览页的 Agent 区块
概览页 SHALL 显示当前 Agent 及其来源，并提供一个下拉框列出全部 Agent（标明“已检测到”或“未检测到目录”）与“切换并重启”按钮。当前 Agent 由显式指定得到时，下拉框与按钮 SHALL 禁用并说明原因。下拉框选中的就是当前 Agent 时，点击 SHALL 直接提示无需切换，不弹确认框也不调用 `setAgent`。否则点击后 SHALL 先请用户确认，确认文案说明不同 Agent 的数据相互独立；所选 Agent 未检测到目录时 SHALL 额外提示。确认后 SHALL 立即禁用页面上的所有操作并提示正在重启；`setAgent` 没有要求重启（返回错误或抛出异常）时，SHALL 恢复被禁用的操作并移除重启提示。`getAgents` 调用失败或缺少新字段时，概览页 SHALL 仅显示当前 Agent，其余内容照常渲染。

#### Scenario: 选择并确认
- **WHEN** 用户在下拉框选择另一个 Agent，点击“切换并重启”并确认
- **THEN** 页面上的操作立即被禁用并提示正在重启，应用重启后概览页显示新的 Agent 及其独立的数据

#### Scenario: 取消确认
- **WHEN** 用户在确认框中取消
- **THEN** 不调用 `setAgent`，不重启，页面保持可用

#### Scenario: 选中的就是当前 Agent
- **WHEN** 下拉框选中的是当前 Agent，用户点击“切换并重启”
- **THEN** 直接提示无需切换，不弹确认框，不调用 `setAgent`，页面保持可用

#### Scenario: 切换失败
- **WHEN** 用户确认后 `setAgent` 返回错误
- **THEN** 显示错误，被禁用的操作（包括导航与项目目录输入框）恢复可用，重启提示消失

#### Scenario: 显式指定时
- **WHEN** 当前 Agent 由 `--agent` 指定
- **THEN** 下拉框与按钮禁用，旁边显示需要去掉显式指定的说明

#### Scenario: 查询失败
- **WHEN** `getAgents` 调用失败
- **THEN** 概览页仍显示其余卡片，Agent 区块降级为只显示当前 Agent
