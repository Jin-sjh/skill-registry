# scene-activation Specification

## Purpose

规定切换与维护场景时的行为：命令作用于哪些 Agent、全局与项目两种范围、项目固定场景、`use` 一次完成技能、MCP 与模型并默认收窄视图，以及 `add`、`remove` 的校验与 `sync` 的不收窄约定。

## Requirements

### Requirement: 多 Agent 命令的作用对象
`use` 与 `sync` 在命令行显式指定 Agent（`--agent` 或 `SKILLS_AGENT`）时 SHALL 只作用于该 Agent；否则 SHALL 作用于全部检测到的 Agent（检测判据与默认 Agent 选择相同），包括没有配置过的。每个 Agent 独立执行，一个 Agent 失败 MUST NOT 影响其余 Agent；结果 SHALL 按 Agent 分组，每组带自己的状态。业务失败的退出码为 0，未处理的异常退出码为 1。

#### Scenario: 不指定 Agent
- **WHEN** 检测到 claude-code 与 codex，未设置 `SKILLS_AGENT`，运行 `skills use work`
- **THEN** 两个 Agent 的当前场景都变为 work，输出分两段

#### Scenario: 显式指定
- **WHEN** 设置 `SKILLS_AGENT=codex` 运行 `skills use work`
- **THEN** 只有 codex 的当前场景改变

#### Scenario: 一个 Agent 失败
- **WHEN** 同时处理两个 Agent，其中 codex 的视图目录不可写
- **THEN** claude-code 照常完成，codex 一组报告失败，退出码为 0

### Requirement: use 不隐式新建场景
`use <场景>` 对不存在的场景 SHALL 报告场景不存在并提示 `skills scene add`，MUST NOT 写入任何文件。

#### Scenario: 场景不存在
- **WHEN** 运行 `skills use nope`
- **THEN** 报告不存在与创建提示，配置、视图、MCP 与模型文件都不变

### Requirement: use 一次完成技能、MCP 与模型
对每个目标 Agent，`use <场景>` SHALL 依次：记录当前场景（项目范围时改为固定项目场景）、同步视图、投影 MCP、投影模型。场景的 MCP 为空时 SHALL 移除目标文件中本工具受管的 server；场景没有模型时 MUST NOT 修改模型字段。带 `--dry-run` 时 SHALL 只输出将执行的动作，不写任何文件。

#### Scenario: 切到没有 MCP 的场景
- **WHEN** 上次 `use dev` 投影了受管的 search，再运行 `skills use general`（general 没有 MCP 与模型）
- **THEN** 目标文件中 search 被移除，手写的 server 与模型字段不变

#### Scenario: 预览
- **WHEN** 运行 `skills use dev --dry-run`
- **THEN** 输出将执行的动作，没有文件被修改

### Requirement: use 默认收窄视图
`use` SHALL 默认移除视图中不在新解析结果里、且由本工具物化过（记录在视图锁中）的技能条目；从未被本工具物化的技能目录 MUST NOT 被移除。移除前 SHALL 备份视图；结果 SHALL 列出被移除的条目。带 `--keep` 时 MUST NOT 移除任何条目。

#### Scenario: 默认收窄
- **WHEN** 视图中有本工具物化的 a、b，切到只含 a 的场景
- **THEN** b 被移除，该视图的备份出现在 `restore` 列表中

#### Scenario: 手放的技能不删
- **WHEN** 视图中另有用户手工放入、视图锁中没有记录的技能目录 hand
- **THEN** hand 保留

#### Scenario: --keep
- **WHEN** 同第一个场景，加 `--keep`
- **THEN** b 保留

### Requirement: sync、add、remove 默认不收窄
`sync`、`add`、`remove` 不带 `--prune` 时 MUST NOT 删除任何视图条目；`--prune` 的删除范围与改动前相同。`sync` MUST NOT 投影 MCP 与模型。

#### Scenario: 回归
- **WHEN** 视图中有不在解析结果里的技能，运行 `skills sync`、`skills add x`、`skills remove x`
- **THEN** 视图中没有条目被删除

### Requirement: 范围
`use` SHALL 接受 `--scope global|project`，缺省为 `global`。全局范围 SHALL 记录 Agent 的当前场景并把 MCP、模型投影到用户级文件；项目范围 SHALL 在当前项目的 `.skills.toml` 中固定场景（文件不存在时创建）、把项目登记到项目登记表，并把 MCP、模型投影到项目级文件。不在项目中使用项目范围时 SHALL 返回业务失败。

#### Scenario: 项目范围
- **WHEN** 在项目目录运行 `skills use review --scope project`
- **THEN** `.skills.toml` 中 `scene = "review"`，MCP 写入项目级文件，用户级文件不变

### Requirement: 项目视图的内容
项目未固定场景时，项目视图 SHALL 只含 `.skills.toml` 中以该 Agent 当前场景为键的项目追加（与改动前相同）。项目固定了场景时，项目视图 SHALL 为固定场景的技能加上以固定场景为键的项目追加，同名时项目追加优先；全局切换场景 MUST NOT 改变它。`use --scope project --unpin` SHALL 删除固定并重新同步项目视图。

#### Scenario: 未固定
- **WHEN** 项目未固定，全局场景 work 有 a，`.skills.toml` 的 work 追加 p
- **THEN** 项目视图只有 p

#### Scenario: 固定后全局切换
- **WHEN** 项目固定为 review（技能 r），全局从 work 切到 dev
- **THEN** 项目视图仍为 r 加 review 的追加

#### Scenario: 取消固定
- **WHEN** 运行 `skills use --scope project --unpin`
- **THEN** `.skills.toml` 没有 `scene`，项目视图回到只有追加

### Requirement: 项目登记表
系统 SHALL 提供项目登记表的列出、添加与移除；登记只记路径。路径不存在的条目 SHALL 在列表中标出，MUST NOT 被自动删除。

#### Scenario: 失效的登记
- **WHEN** 登记的项目目录已被删除，列出登记表
- **THEN** 该条目被标为不存在，仍在表中

### Requirement: add 先校验
`add <技能> [--scene <名>] [--project]` SHALL 在写入前校验：技能在注册表中存在；`名@范围` 的范围能解析且至少有一个版本满足；场景存在。任一项不满足 SHALL 报告原因，配置文件逐字节不变。未给 `--scene` 且各目标 Agent 的当前场景不同时 SHALL 要求指定场景。

#### Scenario: 技能不存在
- **WHEN** 运行 `skills add nope --scene work`
- **THEN** 报告注册表没有 nope，配置不变

#### Scenario: 版本范围无匹配
- **WHEN** 注册表只有 demo@1.0.0，运行 `skills add demo@^2 --scene work`
- **THEN** 报告没有满足 `^2` 的版本，配置不变

#### Scenario: 场景不存在
- **WHEN** 运行 `skills add demo --scene nope`
- **THEN** 报告场景不存在，不新建场景

### Requirement: remove 对未订阅项明确提示
`remove <技能>` 对场景中未订阅的技能 SHALL 输出“<技能> 不在场景 <名> 的订阅里”，MUST NOT 写配置。

#### Scenario: 未订阅
- **WHEN** work 未订阅 demo，运行 `skills remove demo --scene work`
- **THEN** 输出该提示，配置不变

### Requirement: 未固定的已登记项目提示同步
全局 `use` 完成后，如有已登记、未固定的项目，结果 SHALL 提示这些项目跟随全局、进入项目后运行 `skills sync`；MUST NOT 自动同步它们的项目视图。

#### Scenario: 提示
- **WHEN** 登记表中有两个未固定的项目，运行 `skills use dev`
- **THEN** 结果提示 2 个项目跟随全局，两个项目视图不变
