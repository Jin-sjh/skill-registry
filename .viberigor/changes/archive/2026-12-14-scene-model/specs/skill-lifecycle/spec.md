# Spec Delta

## ADDED Requirements

### Requirement: 安装后提示订阅
`install --apply` MUST NOT 修改任何场景的订阅；结果 SHALL 对每个新入库的技能提示 `skills add <名>`。

#### Scenario: 安装不订阅
- **WHEN** 运行 `skills install ./demo --apply`
- **THEN** 注册表有 demo，所有场景的订阅不变，结果提示 `skills add demo`

## MODIFIED Requirements

### Requirement: 卸载前检查全部 Agent 的订阅
卸载 SHALL 检查所有配置存在、且与当前 Agent 共用同一注册表的 Agent 的全部场景（共享定义套用各 Agent 的覆盖），以及当前项目的 `.skills.toml`，找出会选中该版本的场景。空的技能订阅不选中任何版本。被任何一处订阅时，不带 `--force` SHALL 拒绝执行并列出这些 Agent 与场景。预览 SHALL 说明其他项目的 `.skills.toml` 无法检查。Agent 名按别名与大小写归一化。

#### Scenario: 被另一个 Agent 订阅
- **WHEN** 当前 Agent 为 claude-code，codex 与它共用注册表且 codex 对某个场景的覆盖订阅了 demo@1.0.0，运行 `skills uninstall demo@1.0.0 --apply`
- **THEN** 拒绝执行，列出 codex 与该场景

#### Scenario: 强制卸载
- **WHEN** 同上，加 `--force`
- **THEN** 执行卸载

#### Scenario: 空订阅不算订阅
- **WHEN** 宽松模式下某场景的订阅为空，demo@1.0.0 没有被其他场景订阅
- **THEN** 卸载不被拒绝

### Requirement: 导入已有视图
`import` SHALL 把当前 Agent 全局视图里的技能复制进注册表（目标版本已存在则跳过），把各 Agent 旧的专属注册表并入共享注册表，并把导入的技能名加入 `general` 场景（已在其中的不重复加入）；共享场景文件不存在时 SHALL 先创建只含 `general` 的场景配置。`import --project` SHALL 改为导入当前项目视图，并在 `.skills.toml` 不存在时按导入结果创建；没有项目根时返回相应的业务失败。原视图 MUST 保持不变；导入的版本来源记为 `import`。

#### Scenario: 导入不动原视图
- **WHEN** 视图里有两个技能，运行 `skills import --apply`
- **THEN** 两个技能进入注册表，视图目录内容与命令前相同

#### Scenario: 已存在的版本跳过
- **WHEN** 注册表里已有视图中某技能的同一版本
- **THEN** 该技能跳过，注册表原内容不变

#### Scenario: 导入的技能可见
- **WHEN** 视图里有 a、b，运行 `skills import --apply`
- **THEN** `general` 的订阅包含 a 与 b

### Requirement: init 只做首次引导
`init` SHALL 在共享场景配置不存在时创建只含 `general` 场景的配置（已存在则跳过并说明），列出检测到的 Agent，并提示用 `skills import` 导入已有技能。`init` MUST NOT 把任何技能复制进注册表。`init --apply` 与 `init --project` 仍被接受，分别提示改用 `import --apply`、`import --project`，不执行导入。

#### Scenario: init 不吸入技能
- **WHEN** 视图里有技能，运行 `skills init --apply`
- **THEN** 输出提示改用 `skills import --apply`，注册表里没有新技能

#### Scenario: 已有旧配置
- **WHEN** 存在未迁移的旧 Agent 配置，运行 `skills init`
- **THEN** 先迁移旧配置，再报告共享场景配置已存在
