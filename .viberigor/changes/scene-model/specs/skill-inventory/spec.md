# Spec Delta

## MODIFIED Requirements

### Requirement: 原有的解析结果列表
`list --effective` SHALL 输出改动前 `list` 的内容：当前 Agent 的全局、项目、有效三组解析结果，文本格式与改动前的 `list` 相同。解析结果按新的场景模型计算；生效集合与改动前不同的情形只来自 `scene-model` 的 BREAKING 变化（空订阅不再表示全部技能、未固定项目视图的规则等），对应的基线条目重新冻结并写明原因。

#### Scenario: 与旧基线一致
- **WHEN** 在命令行基线的沙箱中运行 `skills list --effective`，且该条目不受 `scene-model` 的 BREAKING 变化影响
- **THEN** 输出与改动前 `skills list` 的基线逐字节一致

#### Scenario: 迁移后结论不变
- **WHEN** 用同一份旧配置夹具，在迁移前与迁移后分别运行 `skills list --effective`
- **THEN** 两次输出相同

### Requirement: why 说明技能的来源与去向
`why <名>` SHALL 报告：注册表里该技能的各版本与来源；订阅它的场景（共用注册表的全部 Agent 的全部场景，按共享定义套用各 Agent 的覆盖计算，以及当前项目）；在哪些 Agent 生效及链接状态；它的依赖与依赖它的技能；以及选中它的配置文件的真实路径（共享场景文件，或含该覆盖的 Agent 配置）。来源配置可确定时 MUST NOT 显示“(未知)”。

#### Scenario: 显示真实的来源配置
- **WHEN** demo 由激活场景的共享定义订阅，运行 `skills why demo`
- **THEN** “来源配置”显示共享场景文件的路径

#### Scenario: 由覆盖选中
- **WHEN** demo 只出现在 codex 对 work 的覆盖里
- **THEN** “来源配置”显示 codex 的配置文件路径，订阅场景列出 codex 的 work

#### Scenario: 依赖关系
- **WHEN** alpha 的 `depends_on` 含 demo
- **THEN** demo 的结果列出 alpha 为依赖它的技能

### Requirement: 孤立版本只读
`store orphans` 与 `list --orphans` SHALL 列出不被任何场景选中的版本及其占用空间；判断范围是共用同一注册表的全部 Agent 的全部场景（共享定义套用各 Agent 的覆盖），以及当前项目的 `.skills.toml`。空的技能订阅不选中任何版本。这两个命令 MUST NOT 删除任何内容，代码中 MUST NOT 存在从它们到删除函数的调用路径。

#### Scenario: 另一个 Agent 在用
- **WHEN** demo@1.0.0 只被 codex 对某场景的覆盖订阅，当前 Agent 为 claude-code
- **THEN** demo@1.0.0 不被列为孤立版本

#### Scenario: 不删除
- **WHEN** 运行 `skills store orphans`，有孤立版本
- **THEN** 只输出列表，注册表不变
