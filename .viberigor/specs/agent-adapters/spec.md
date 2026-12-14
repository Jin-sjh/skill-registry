# agent-adapters Specification

## Purpose

用声明式的适配描述定义每个 Agent 的检测依据、技能目录、MCP 与模型位置，使新增 Agent 只靠数据而不改核心代码，并为每个取值标明证据等级。

## Requirements

### Requirement: 每个 Agent 由一份适配描述定义
系统 SHALL 为每个已知 Agent 持有一份适配描述，至少包含名称、别名、检测依据、全局与项目技能目录、链接风格。内置描述 MUST 覆盖 `claude-code`、`codex`、`codebuddy`；`workbuddy`、`gemini`、`copilot`、`trae` 保留现有条目并标为未验证。内置 Agent 的路径、链接风格与格式取值 MUST 与改动前逐字段一致。

#### Scenario: 内置三个 Agent 的取值与改动前一致
- **WHEN** 读取 `claude-code`、`codex`、`codebuddy` 的技能目录、链接风格与 MCP 投影位置
- **THEN** 取值与改动前的 Agent 配置逐字段相同，`claude-code` 与 `codex` 仍为“目录内逐文件链接”风格，`codebuddy` 仍为“整个技能目录一个链接”风格

#### Scenario: 其余内置 Agent 不丢失
- **WHEN** 列出全部内置 Agent
- **THEN** `workbuddy`、`gemini`、`copilot`、`trae` 仍在列表中，其取值与改动前一致，状态标为“未验证”

### Requirement: 仅靠描述文件接入自定义 Agent
系统 SHALL 允许用户在 `agents.toml` 中声明一个自定义 Agent，使其无需修改程序代码即可被检测、选择与同步。`agents.toml` 中现有的键 MUST 继续被识别且含义不变，新增的键 MUST 全部可省略；同名条目覆盖内置条目。

#### Scenario: 已有 agents.toml 无需修改
- **WHEN** 用户的 `agents.toml` 只含改动前支持的键
- **THEN** 其中的 Agent 被识别，各项路径与风格与改动前相同

#### Scenario: 新增 Agent 只写描述
- **WHEN** 在 `agents.toml` 里新增一个未知名字的 Agent，只写视图目录
- **THEN** 该 Agent 出现在 Agent 列表中，可被 `--agent` 指定并完成同步，不需要任何程序改动

### Requirement: 每个声明取值带证据等级
系统 SHALL 为内置描述中除名称外的每个声明取值标注证据等级与来源，等级为：已实测、官方文档、官方源码、二手来源（待复核）、未验证、该 Agent 无此能力。标为“二手来源”或“未验证”的取值 MUST NOT 驱动任何默认行为，只在查询 Agent 信息时显示为“待复核”或“待验证”；官方资料未确认的项 MUST NOT 填写默认值。

#### Scenario: 查询 Agent 信息显示证据状态
- **WHEN** 查询 `codebuddy` 的信息
- **THEN** 结果列出每个面（技能目录、MCP、模型、指令、环境变量）的取值及其证据状态，二手来源的项显示“待复核”

#### Scenario: 内置描述缺少来源
- **WHEN** 某个内置描述的某个取值没有证据等级或来源
- **THEN** 测试失败

### Requirement: 位置信息只声明、不写入
系统 SHALL 把指令文件、环境变量的位置，以及 YAML 格式的 MCP 位置作为只读声明保存，MUST NOT 向这些位置写入任何内容（指令文件与环境变量由后续变更 `scene-facets` 接入）。TOML 格式的 MCP 位置（`codex`）SHALL 可被写入，规则见 `mcp-library`；`codex` 的模型位置为其 `config.toml` 顶层的 `model`，规则见 `model-tiers`。

#### Scenario: Codex 的 MCP 可写入
- **WHEN** 对 `codex` 执行带 MCP 的 `use`
- **THEN** `~/.codex/config.toml` 中出现对应的受管表，不再报告“未配置，跳过”

#### Scenario: 指令文件仍不写入
- **WHEN** 执行任意 `use`
- **THEN** 各 Agent 的指令文件与环境变量位置都不被创建或修改

### Requirement: 检测规则不变并可附带可执行文件证据
系统 SHALL 以现有规则判断“已检测到”（视图目录的上级存在，含主目录与磁盘根的特例），对全部内置与自定义 Agent 的结果 MUST 与改动前相同。系统 MAY 另外报告该 Agent 的可执行文件是否能在 `PATH` 中找到，该证据 MUST 只通过检查文件是否存在得到，MUST NOT 执行任何程序，也 MUST NOT 改变“已检测到”的结果。

#### Scenario: 新旧检测结果一致
- **WHEN** 对任意主目录布局分别用改动前与改动后的规则检测全部 Agent
- **THEN** 两者结果相同

#### Scenario: 可执行文件证据不改变检测
- **WHEN** `PATH` 中有 `claude` 可执行文件但主目录下没有 `.claude`
- **THEN** `claude-code` 仍判为未检测到，其信息里显示“可执行文件：找到”

### Requirement: 自定义配置目录环境变量只告警
系统 SHALL NOT 因 `CODEX_HOME`、`CLAUDE_CONFIG_DIR`、`CODEBUDDY_CONFIG_DIR` 的取值而改变任何配置、注册表或视图路径；检测到这些变量已设置时，SHALL 在查询 Agent 信息时给出“当前版本不跟随自定义配置目录”的告警。

#### Scenario: 设置了 CODEX_HOME
- **WHEN** 环境变量 `CODEX_HOME` 指向另一个目录，查询 `codex` 的信息
- **THEN** 路径与未设置时相同，结果含一条告警说明不跟随

### Requirement: 适配描述给出配置面支持与档位预设
系统 SHALL 由每个 Agent 的适配描述推导出它对技能、MCP、模型各面的支持情况（支持写入、只声明、不具备），并给出它的缺省档位预设。`agent list` SHALL 对每个内置与自定义 Agent 显示：是否检测到、是否已配置、视图目录、MCP 文件与格式、模型写入方式、各面支持情况、档位预设、是否被迁移排除。

#### Scenario: agent list
- **WHEN** 检测到 claude-code，运行 `skills agent list`
- **THEN** claude-code 一行显示已检测到、MCP 为 JSON、模型写入 `settings.json`、档位预设 `claude`

### Requirement: 用户声明 Agent 的路径
`agent set-path <agent> <面> <路径>` SHALL 把路径写入 `agents.toml` 中该 Agent 的条目（只支持技能目录、MCP、模型三个面），其他条目与键保持不变；该取值的证据等级记为“未验证”并注明“用户声明”。面不受支持时 SHALL 报错不写。

#### Scenario: 设置 MCP 路径
- **WHEN** 运行 `skills agent set-path trae mcp D:/x/mcp.json`
- **THEN** `agents.toml` 中 trae 的 MCP 路径为该值，其他 Agent 条目不变
