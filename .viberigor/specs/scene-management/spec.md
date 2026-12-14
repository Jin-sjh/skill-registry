# scene-management Specification

## Purpose

场景是跨 Agent 共享的“工作台”：由技能、MCP、模型等配置面组成，定义存放在共享位置，每个 Agent 只记当前场景与差异化覆盖。本能力规定场景的模型、创建方式、`scene` 命令族，以及旧配置（各 Agent 的场景与 harness）的一次性迁移与回退。

## Requirements

### Requirement: 场景定义跨 Agent 共享
场景定义 SHALL 存放在全部 Agent 共用的位置，而不属于某个 Agent。每个 Agent SHALL 只单独记录自己的当前场景、模式、同步方式、共享注册表、档位预设，以及对某些场景的覆盖。对任一 Agent 修改场景定义（不带 `--override`）后，其他没有覆盖该面的 Agent SHALL 看到同样的修改。

#### Scenario: 两个 Agent 看到同一场景
- **WHEN** 检测到 claude-code 与 codex，运行 `skills scene add review` 后再用 `--agent codex` 运行 `skills scene list`
- **THEN** 列表中有 `review`

#### Scenario: 设置仍按 Agent
- **WHEN** 用 `--agent codex` 把 mode 设为 strict
- **THEN** claude-code 的 mode 不变

### Requirement: 覆盖按面整体替换
某个 Agent 对某场景的覆盖中出现的面（技能、MCP、模型）SHALL 整体替换共享定义中的该面；未出现的面 SHALL 取共享定义。修改共享定义的技能时，对该场景有技能覆盖的 Agent SHALL 在结果中被标为“该 Agent 有覆盖，此次修改对它不生效”。

#### Scenario: 覆盖替换技能列表
- **WHEN** 场景 work 的共享技能为 a、b，codex 的覆盖技能为 a
- **THEN** codex 在 work 下的生效技能只有 a，claude-code 为 a、b

#### Scenario: 修改对有覆盖的 Agent 不生效时提示
- **WHEN** 同上，运行 `skills add c --scene work`
- **THEN** 结果中 codex 被标为有覆盖、修改不生效

### Requirement: 场景由配置面组成
场景 SHALL 支持技能订阅（元素为技能名或 `名@范围`）、MCP 启用（定义库中的名字）与模型（档位，或覆盖中的具体模型名）三个面。指令文件、知识库、环境变量、快捷指令、权限五个预留面 SHALL 在读写时原样保留、不被丢弃，`scene show` SHALL 把它们标为“未实现”。

#### Scenario: 预留面原样保留
- **WHEN** 共享场景定义里手工写了 `instructions` 字段，随后运行 `skills scene add-mcp work search`
- **THEN** 写回后 `instructions` 字段的值不变

### Requirement: 宽松模式下空订阅不再表示全部技能
任何模式下，场景的技能订阅为空时 SHALL 不选中任何技能。

#### Scenario: 空场景
- **WHEN** 宽松模式下当前场景 empty 的技能订阅为空，注册表有 demo
- **THEN** 全局生效技能为空

### Requirement: general 场景
`general` 场景 SHALL 始终存在；删除或改名 `general` SHALL 被拒绝并说明原因，配置不变。它的内容可以编辑。

#### Scenario: 不能删除 general
- **WHEN** 运行 `skills scene remove general`
- **THEN** 报告不能删除，配置文件逐字节不变

### Requirement: 场景名的规则
场景名 SHALL 非空、不含控制字符与 `/`、`\`，长度不超过 64 个字符；允许中文、空格、引号。不合法的名字 SHALL 被拒绝且不写配置。含引号或反斜杠的合法名字写入后 SHALL 能读回同样的值。

#### Scenario: 名字含双引号
- **WHEN** 运行 `skills scene add 'a"b'`，再运行 `skills scene list`
- **THEN** 列表中有 `a"b`，配置文件能被正常解析

#### Scenario: 名字含斜杠
- **WHEN** 运行 `skills scene add a/b`
- **THEN** 报告名字不合法，配置不变

### Requirement: scene 命令族
系统 SHALL 提供 `scene list`、`scene show <名>`、`scene add <名> [--from <场景>]`、`scene remove <名>`、`scene rename <旧> <新>`、`scene set-model <名> --tier <档位>`、`scene add-mcp <名> <定义>`、`scene remove-mcp <名> <定义>`。`scene add --from` SHALL 复制源场景的共享定义，不复制任何 Agent 的覆盖。目标场景已存在（`add`、`rename`）或源场景不存在时 SHALL 返回业务失败、不写配置。`scene rename` SHALL 同时改写各 Agent 的覆盖与当前场景、以及已登记项目 `.skills.toml` 中的固定场景与项目追加键里对该名字的引用，并提示未登记项目无法检查。`scene remove` 对仍是某个 Agent 当前场景、或某个已登记项目固定场景的场景 SHALL 拒绝并列出引用方。

#### Scenario: 复制场景
- **WHEN** work 有技能 a 与 MCP search，运行 `skills scene add work2 --from work`
- **THEN** work2 的技能为 a、MCP 为 search

#### Scenario: 改名同步引用
- **WHEN** codex 的当前场景为 work，运行 `skills scene rename work dev`
- **THEN** codex 的当前场景变为 dev

#### Scenario: 删除当前场景
- **WHEN** claude-code 的当前场景为 work，运行 `skills scene remove work`
- **THEN** 报告该场景是 claude-code 的当前场景，不删除

### Requirement: 抓取 Agent 当前状态为场景
`scene capture <名> --from-agent <agent>` SHALL 默认只预览；带 `--apply` 时，以该 Agent 全局视图中本工具物化过的技能（`名@版本`）、其 MCP 文件中的全部 server 与当前模型创建场景。视图中不在注册表里的技能 SHALL 列为“未入库”并提示 `skills import`。当前模型无法按该 Agent 的档位预设反推出档位时，SHALL 不执行并要求 `--model-tier <档位>` 或 `--keep-model`（后者把具体模型名写成该 Agent 的覆盖）。

#### Scenario: 反推不出档位
- **WHEN** claude-code 当前模型为 `my-custom-model`，运行 `skills scene capture cur --from-agent claude-code --apply`
- **THEN** 不创建场景，结果要求选择 `--model-tier` 或 `--keep-model`

#### Scenario: 默认预览
- **WHEN** 运行 `skills scene capture cur --from-agent claude-code`
- **THEN** 输出将创建的内容，配置文件逐字节不变

### Requirement: 场景导出不含密钥
`scene export <名> [--out <文件>]` SHALL 输出可移植文件：技能为 `名@版本` 加安装来源（无来源记录时标为未知），MCP 定义完整写出但 `env` 与 `headers` 的值一律清空、只留键名，模型只写档位，不含任何 Agent 的覆盖与项目信息。MCP 的参数或地址中检测到疑似密钥（如 `--api-key=`、`--token=`、`KEY=值`、`Authorization: Bearer`、URL 的 userinfo 与路径令牌、查询串中的 `key`、`token`、`sig`、`auth`）时 SHALL 把其值以 `<redacted>` 替换并告警（启发式，宁可多遮）；带 `--allow-secrets` 时才原样导出这些参数。

#### Scenario: 导出清空环境变量的值
- **WHEN** 场景引用的 MCP 定义有 `env = { API_KEY = "abc" }`，运行 `skills scene export work`
- **THEN** 导出文件中有键 `API_KEY`，没有 `abc`

#### Scenario: 参数中的密钥
- **WHEN** MCP 参数含 `--api-key=abc`
- **THEN** 导出文件中该参数的值为 `<redacted>`（`--api-key=<redacted>`，保留参数名便于补填），结果中有告警

### Requirement: 场景导入
`scene import <文件> [--as <名>]` SHALL 默认只预览，带 `--apply` 才写入。文件格式不合法时 SHALL 报错不写；同名场景已存在且未给 `--as` 时 SHALL 拒绝；注册表中缺失的技能 SHALL 逐个列出并给出 `skills install <来源> --skill <名>` 提示，MUST NOT 自动安装；同名同内容的 MCP 定义 SHALL 复用，同名不同内容的 SHALL 以新名字加入定义库且保持投影键不变；被清空或替换的值 SHALL 提示用户补填。

#### Scenario: 导出后导入往返
- **WHEN** 导出 work，删除 work，再导入该文件并 `--apply`
- **THEN** work 的技能、MCP 名单与模型档位与导出前相同

#### Scenario: 缺失技能
- **WHEN** 导入文件引用了注册表中没有的 demo@1.0.0
- **THEN** 结果列出 demo 与安装提示，注册表不变

### Requirement: 旧配置在写入命令前自动迁移
存在旧结构的 Agent 配置、或检测到尚未纳入的 Agent 时，会改变场景模型的写入命令 SHALL 先在内存中完成迁移计算与本命令的参数校验；校验失败时 SHALL 报错，MUST NOT 迁移或写入任何文件；校验通过后 SHALL 执行迁移、输出迁移报告，再执行本命令。只读命令与任何 `--dry-run`、预览 SHALL 使用内存中的迁移结果，MUST NOT 写入，并把“配置尚未迁移”提示写到标准错误（`--json` 时写入 `warnings`），标准输出正文不变。`doctor --fix`、`restore --apply`、生命周期命令的 `--apply`、按 Agent 的设置修改 MUST NOT 触发迁移。

#### Scenario: 失败的命令不迁移
- **WHEN** 旧配置未迁移，运行 `skills use 不存在`
- **THEN** 报告场景不存在，所有配置文件逐字节不变

#### Scenario: 只读命令不写入
- **WHEN** 旧配置未迁移，运行 `skills list`
- **THEN** 没有文件被创建或修改，标准错误中有“尚未迁移”提示

#### Scenario: 设置修改不触发迁移
- **WHEN** 旧配置未迁移，运行 `skills config set mode strict`
- **THEN** 只有当前 Agent 配置中的 mode 改变，没有共享场景文件被创建

### Requirement: 迁移保持每个 Agent 的生效结果
迁移 SHALL 使每个参与的 Agent（含检测到但没有配置的）迁移前后的全局生效技能集合、当前项目的项目生效集合、写入目标文件的 MCP 条目（以投影键计）与模型值相同；不同时 SHALL 停止并报告差异，不写任何文件。规则：宽松模式下的空订阅展开为当时注册表的全部技能名；各 Agent 的当前场景保持原值，指向不存在的场景时以该名新建场景；同名场景内容相同则合并，不同则以内置顺序中第一个拥有它的 Agent 为共享定义、其余写成覆盖；已有场景 MUST NOT 改名；harness 成为同名场景，与已有场景同名时改名为 `<名>-harness` 并记录旧名；MCP 定义同名不同内容时库内改名，投影键保持原名。

#### Scenario: 空订阅展开
- **WHEN** 宽松模式下 claude-code 的 general 订阅为空，注册表有 a、b
- **THEN** 迁移后 claude-code 的 general 生效技能为 a、b

#### Scenario: 同名场景不同内容
- **WHEN** workbuddy 的 work 为 a、b，claude-code 的 work 为 a
- **THEN** 迁移后共享的 work 为 a、b，claude-code 有覆盖 a，二者生效结果与迁移前相同

#### Scenario: 当前场景不随 harness 改变
- **WHEN** claude-code 先 `harness use dev` 再 `use other`，`active_harness` 仍为 dev
- **THEN** 迁移后 claude-code 的当前场景为 other

#### Scenario: 未配置的 Agent
- **WHEN** codex 被检测到但没有配置文件，宽松模式下它此前生效全部技能
- **THEN** 迁移后 codex 的生效技能仍为全部技能（以显式列表表示）

#### Scenario: MCP 定义冲突
- **WHEN** 两个 Agent 都有名为 search 但命令不同的 MCP 定义
- **THEN** 迁移后两个 Agent 的目标文件中 server 名仍为 search

### Requirement: 迁移的写入可恢复
迁移 SHALL 在写入前备份每个将被改写的 Agent 配置与投影记录，并在写入共享场景文件之前保留可用于复原的迁移日志；只有全部文件写完后迁移才算生效。写入中途出错时 SHALL 用备份复原，所有文件逐字节回到迁移前；进程在生效前被终止时，下一次任何命令启动 SHALL 先按日志复原。迁移生效后再次运行 SHALL 不重复迁移；之后新检测到的 Agent SHALL 被增量纳入。迁移备份 MUST NOT 被备份保留清理删除。

#### Scenario: 中途出错
- **WHEN** 迁移在改写第二个 Agent 配置时出错
- **THEN** 全部 Agent 配置逐字节回到迁移前，共享场景文件不存在

#### Scenario: 进程被终止
- **WHEN** 迁移在生效前被终止，随后运行 `skills list`
- **THEN** 配置先被复原，`list` 按未迁移状态给出结果

#### Scenario: 二次运行
- **WHEN** 迁移完成后再运行一个写入命令
- **THEN** 不再迁移，迁移备份没有新增

### Requirement: 迁移受阻时可处理
任一 Agent 配置或用户适配描述无法解析、或存在不合法的场景名时，迁移 SHALL 停止并列出文件与原因，不写任何文件，会改变场景模型的写入命令随之返回该错误。`migrate --skip-agent <名>` SHALL 让该 Agent 保持旧配置、不参与共享，之后的多 Agent 命令跳过它并提示；`migrate --rename <旧>=<新>` SHALL 在迁移时改用合法的新名。环境变量 `SKILLS_NO_MIGRATE=1` 时 SHALL 不迁移，会改变场景模型的写入命令返回 `migration-required`。

#### Scenario: 坏配置阻止迁移
- **WHEN** trae 的配置文件无法解析，运行 `skills add demo --scene general`
- **THEN** 报告迁移受阻并列出该文件，所有文件不变

#### Scenario: 跳过某个 Agent
- **WHEN** 同上，运行 `skills migrate --skip-agent trae --apply`
- **THEN** 迁移完成，trae 的配置文件不变

### Requirement: migrate 命令与回退
`migrate` SHALL 默认预览迁移报告；`migrate --apply` 执行迁移。`migrate --rollback` SHALL 预览回退内容并说明迁移后在新模型下的修改不会带回；带 `--apply` 时 SHALL 把各 Agent 配置与投影记录复原为最近一次迁移前的内容，删除迁移时新建的 Agent 配置，并把共享场景文件改名保留而不删除。回退 MUST NOT 修改视图与 MCP、模型文件。

#### Scenario: 回退
- **WHEN** 迁移后添加了一个场景，再运行 `skills migrate --rollback --apply`
- **THEN** 各 Agent 配置与迁移前逐字节相同，共享场景文件被改名保留

### Requirement: harness 命令作为过期别名
`harness` 命令族 SHALL 继续可用并多输出一行过期提示：`harness list` 把每个场景列为一个 harness；`harness use <名>` 等同只对当前 Agent 激活该场景，不收窄视图，投影目标沿用原规则（当前项目有 `.skills.toml` 时写项目级文件，否则写用户级），且只在场景有 MCP 或模型时投影；`harness restore <名>` 与 `harness use` 按迁移记录把旧名映射到改名后的场景；`harness add <名> --scene <场景>` 新建场景并提示 `--scene` 已被忽略。

#### Scenario: 旧名仍可恢复
- **WHEN** 迁移时 harness dev 因与场景同名被改为 dev-harness，运行 `skills harness restore dev`
- **THEN** 恢复 dev-harness 最近一次投影前的配置
