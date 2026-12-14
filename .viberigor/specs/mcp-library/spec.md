# mcp-library Specification

## Purpose

MCP 定义库被全部 Agent 共用：定义以通用格式保存，场景按名字引用，投影时按各 Agent 的文件格式（JSON 或 TOML）转换写入，只管理本工具写入的条目，用户手写的条目和其他内容保持不动。

## Requirements

### Requirement: 定义库跨 Agent 共享
MCP 定义 SHALL 保存在全部 Agent 共用的位置；在任一 Agent 下添加、修改或删除定义，其他 Agent SHALL 看到同样的结果。每个定义 SHALL 有库内唯一的名字与投影键（写入 Agent 文件时使用的 server 名，缺省等于名字）。

#### Scenario: 共享
- **WHEN** 用 `--agent codex` 运行 `skills mcp add search --type stdio --command npx`，再用 `--agent claude-code` 运行 `skills mcp list`
- **THEN** 列表中有 search

### Requirement: 环境变量参数
`mcp add` 与 `mcp edit` 的 `--env` SHALL 可重复，每个值按第一个 `=` 切分为键与值，值中可以含逗号和 `=`。只给一个 `--env` 时 MUST NOT 按逗号切分；其值中出现形如 `,<名>=` 的片段时 SHALL 提示“如要多个变量，请重复 --env”。

#### Scenario: 多个变量
- **WHEN** 运行 `skills mcp add s --type stdio --command x --env A=1 --env B=2`
- **THEN** 定义的 env 为 A=1、B=2

#### Scenario: 值含逗号
- **WHEN** 运行 `skills mcp add s --type stdio --command x --env URL=http://h?a=1,b=2`
- **THEN** 定义的 env 只有 URL，值为 `http://h?a=1,b=2`，并有重复 `--env` 的提示

### Requirement: 编辑定义
`mcp edit <名>` SHALL 只修改给出的字段，其余字段保持不变；定义不存在时 SHALL 返回业务失败。

#### Scenario: 只改命令
- **WHEN** search 有 args 与 env，运行 `skills mcp edit search --command uvx`
- **THEN** command 为 uvx，args 与 env 不变

### Requirement: 删除被引用的定义需要确认
`mcp remove <名>` 在定义被任何场景或 Agent 覆盖引用时 SHALL 拒绝并列出这些场景，配置不变；带 `--force` 时 SHALL 删除定义并从所有引用中移除该名字。

#### Scenario: 被引用
- **WHEN** 场景 dev 引用 search，运行 `skills mcp remove search`
- **THEN** 拒绝并列出 dev

#### Scenario: 强制删除
- **WHEN** 同上，加 `--force`
- **THEN** 定义被删除，dev 的 MCP 列表中不再有 search

### Requirement: 按 Agent 格式投影
投影 SHALL 按该 Agent 适配描述的格式转换定义：JSON 类文件（claude-code、codebuddy）写入 `mcpServers` 下以投影键为名的条目；codex 的 TOML 文件写入 `[mcp_servers.<投影键>]` 表（stdio 写 `command`、`args`、`env`，远程写 `url`、`http_headers`，不写描述）。同一定义投影到两种格式后语义等价。

#### Scenario: Codex 写入 TOML
- **WHEN** 场景引用 stdio 定义 search，对 codex 运行 `skills use dev`
- **THEN** `~/.codex/config.toml` 中有 `[mcp_servers.search]`，含该定义的 command 与 args

### Requirement: 只管理受管条目
投影 SHALL 只增删投影记录中属于该目标文件的受管条目。目标文件中已有、但不属于受管条目的同名 server SHALL 被跳过并告警，MUST NOT 被覆盖或记为受管；`use --adopt` 时才接管。目标文件中的其他内容 MUST 保持不变。

#### Scenario: 手写的同名条目
- **WHEN** 用户在 `.claude.json` 中手写了 search，场景也引用 search，运行 `skills use dev`
- **THEN** 手写的 search 不变，结果中有跳过告警；之后切到没有 MCP 的场景时它也不被移除

### Requirement: TOML 文件的非受管内容逐字节保留
向 TOML 文件投影时，受管表之外的全部内容（注释、空行、键顺序、换行符、BOM）SHALL 逐字节保留。无法保证这一点时（包括受管名以内联表、点号键或数组表的方式定义），SHALL 不写入并报告“无法安全修改”，目标文件不变。

#### Scenario: 保留注释与 CRLF
- **WHEN** codex 的 `config.toml` 使用 CRLF 换行，含用户注释和其他表，投影一个 MCP 定义
- **THEN** 除受管表外，文件内容与投影前逐字节相同，新内容同样使用 CRLF

#### Scenario: 内联表定义的同名条目
- **WHEN** `config.toml` 中 `[mcp_servers]` 下有 `search = { command = "x" }`，场景引用 search
- **THEN** 不写入，报告无法安全修改，文件不变

### Requirement: 同一文件的 MCP 与模型一次写入
同一 Agent 的 MCP 与模型落在同一文件时（codex），一次 `use` SHALL 对该文件只读写一次、只做一次备份；恢复该备份 SHALL 回到这次投影之前的内容。

#### Scenario: Codex 恢复
- **WHEN** 对 codex 运行 `skills use dev`（有 MCP 与模型），再运行 `skills restore` 恢复该文件的最新备份
- **THEN** `config.toml` 回到 `use` 之前的内容
