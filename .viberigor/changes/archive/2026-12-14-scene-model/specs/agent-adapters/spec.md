# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: 位置信息只声明、不写入
系统 SHALL 把指令文件、环境变量的位置，以及 YAML 格式的 MCP 位置作为只读声明保存，MUST NOT 向这些位置写入任何内容（指令文件与环境变量由后续变更 `scene-facets` 接入）。TOML 格式的 MCP 位置（`codex`）SHALL 可被写入，规则见 `mcp-library`；`codex` 的模型位置为其 `config.toml` 顶层的 `model`，规则见 `model-tiers`。

#### Scenario: Codex 的 MCP 可写入
- **WHEN** 对 `codex` 执行带 MCP 的 `use`
- **THEN** `~/.codex/config.toml` 中出现对应的受管表，不再报告“未配置，跳过”

#### Scenario: 指令文件仍不写入
- **WHEN** 执行任意 `use`
- **THEN** 各 Agent 的指令文件与环境变量位置都不被创建或修改
