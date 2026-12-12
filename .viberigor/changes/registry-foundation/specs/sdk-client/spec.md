# Spec Delta

## MODIFIED Requirements

### Requirement: 公开表面分稳定与实验两级
系统 SHALL 把 `agent`、`sync`、`links`、`settings` 分组与 `createClient`、`detectAgents`、`resolveDefaultAgent` 标为稳定接口；`scene`、`registry`、`harness`、`mcp`、`doctor`、`backups` 分组 SHALL 标注为实验性，允许后续变更重写。包 SHALL 通过 `exports` 暴露入口与类型声明，`main` 与 `bin` 保持不变。

#### Scenario: 实验性接口有标注
- **WHEN** 查看 `scene` 分组的类型声明
- **THEN** 声明带有实验性标注

#### Scenario: 新分组同样标注为实验性
- **WHEN** 查看 `backups` 分组的类型声明
- **THEN** 声明带有实验性标注

#### Scenario: 入口可被引用
- **WHEN** 从另一个项目引用包的入口并调用 `createClient`
- **THEN** 类型检查通过且可正常调用

### Requirement: 现有命令行输出不变
系统 SHALL 保持现有命令的参数、文本输出与退出码不变：业务失败退出码为 0，未处理的异常退出码为 1。以下例外由 `registry-foundation` 引入，其余输出 MUST 与改动前逐字节一致：无参帮助的默认 Agent 说明改为“默认按检测选择，兜底 workbuddy”，并列出新命令；`init`、`list`、`why`、`doctor`、`store prune` 的输出按各自的新规格改变；`harness restore` 与 `sync --restore` 不再输出数组下标与数组。

#### Scenario: 基线命令输出逐字节一致
- **WHEN** 在固定 Agent 与沙箱下运行基线命令，不带 `--json`
- **THEN** 除上述例外对应、已重新冻结的条目外，输出与改动前逐字节一致

#### Scenario: 旧 list 的输出仍可得到
- **WHEN** 在基线沙箱中运行 `skills list --effective`
- **THEN** 输出与改动前 `skills list` 的基线逐字节一致

#### Scenario: 分支文本一致
- **WHEN** 触发同步与 harness 中的每个输出分支（链接、复制、未 prune 保留、dry-run 预览等），恢复类输出除外
- **THEN** 每条输出句子与改动前逐字相同
