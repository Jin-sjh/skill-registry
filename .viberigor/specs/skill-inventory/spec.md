# skill-inventory Specification

## Purpose

以注册表为主回答“有哪些技能、从哪来、在哪里生效”：`list`、`why` 与孤立版本的只读查询。查询覆盖与当前 Agent 共用同一注册表的全部 Agent，孤立版本只列出、从不删除。

## Requirements

### Requirement: 注册表扫描跳过点开头的名字
扫描注册表时 SHALL 跳过名字以点开头的技能目录与版本目录（来源索引、备份目录、安装临时目录都在其中），它们 MUST NOT 出现在列表、解析、孤立版本或健康检查的技能里。

#### Scenario: 备份目录不被当作技能
- **WHEN** 注册表里有卸载备份目录与安装临时目录
- **THEN** `skills list` 与 `skills store orphans` 都不列出它们

### Requirement: 以注册表为主的列表
`list` SHALL 列出注册表里的每个技能版本，每行给出名字与版本、来源（没有来源记录时为“未知”）、是否在当前激活场景中，以及在每个检测到的 Agent 中是否生效和链接状态（取自统一的链接状态查询）。未检测到的 Agent 不列出。

#### Scenario: 多 Agent 的生效情况
- **WHEN** 检测到 claude-code 与 codex，demo@1.0.0 在 claude-code 的视图里是链接、在 codex 的视图里是过期副本
- **THEN** demo@1.0.0 一行显示 claude-code 为 `link`、codex 为 `copy-stale`

#### Scenario: 没有来源记录
- **WHEN** 注册表里的版本是本变更之前入库的
- **THEN** 来源显示为“未知”

### Requirement: 列表的过滤
`list` SHALL 支持 `--scene <名>`（只列该场景选中的版本）、`--agent <名>`（只看该 Agent 的生效情况，名字按别名与大小写归一化）与 `--orphans`（输出与 `store orphans` 相同）。场景或 Agent 不存在时 SHALL 返回业务失败的结果，不抛出。

#### Scenario: Agent 名归一化
- **WHEN** 运行 `skills list --agent Claude`
- **THEN** 结果与 `--agent claude-code` 相同

#### Scenario: 未知场景
- **WHEN** 运行 `skills list --scene 不存在`
- **THEN** 报告场景不存在，退出码为 0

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

### Requirement: why 区分找不到的原因
技能不在当前 Agent 的生效结果中时，`why` SHALL 区分三种情况：注册表没有该技能；注册表有、但没有任何场景订阅；已被订阅、但当前 Agent 的视图里不是 `link` 或 `copy`（同时给出实际状态）。

#### Scenario: 注册表没有
- **WHEN** 运行 `skills why 不存在的技能`
- **THEN** 报告“注册表没有”

#### Scenario: 订阅了但视图未生效
- **WHEN** demo 被订阅，但当前 Agent 的视图里 demo 是悬空链接
- **THEN** 报告“已订阅，视图中为 dangling”

### Requirement: 孤立版本只读
`store orphans` 与 `list --orphans` SHALL 列出不被任何场景选中的版本及其占用空间；判断范围是共用同一注册表的全部 Agent 的全部场景（共享定义套用各 Agent 的覆盖），以及当前项目的 `.skills.toml`。空的技能订阅不选中任何版本。这两个命令 MUST NOT 删除任何内容，代码中 MUST NOT 存在从它们到删除函数的调用路径。

#### Scenario: 另一个 Agent 在用
- **WHEN** demo@1.0.0 只被 codex 对某场景的覆盖订阅，当前 Agent 为 claude-code
- **THEN** demo@1.0.0 不被列为孤立版本

#### Scenario: 不删除
- **WHEN** 运行 `skills store orphans`，有孤立版本
- **THEN** 只输出列表，注册表不变

### Requirement: store prune 作为别名保留
`store prune` SHALL 继续被接受，输出与 `store orphans` 相同，并多一行提示“`store prune` 已改名为 `store orphans`，从不删除”。它 MUST NOT 删除任何内容，无论带什么参数。

#### Scenario: 旧命令
- **WHEN** 运行 `skills store prune --dry-run`
- **THEN** 输出孤立版本列表与改名提示，注册表不变

### Requirement: 桌面端的查询接口保持不变
桌面端的 `storePrune`、`listSkills`、`why` 接口 SHALL 保持方法名与返回结构不变；`storePrune` 的结果改为按共用注册表的全部 Agent 计算。

#### Scenario: 桌面端特征测试
- **WHEN** 运行桌面端接口的特征测试，不修改测试
- **THEN** 三个接口的结果结构与改动前相同
