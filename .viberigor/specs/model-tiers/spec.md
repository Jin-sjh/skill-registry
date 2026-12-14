# model-tiers Specification

## Purpose

用 Lite、Standard、Pro、Fast、Max 五个档位描述场景要用的模型，再按每个 Agent 选定的预设映射成具体模型名，写入该 Agent 的模型配置；映射不到时如实跳过，不取近似。

## Requirements

### Requirement: 五个模型档位
场景的模型面 SHALL 只接受 `lite`、`standard`、`pro`、`fast`、`max` 五个档位；其他值 SHALL 被拒绝且不写配置。

#### Scenario: 非法档位
- **WHEN** 运行 `skills scene set-model work --tier huge`
- **THEN** 报告档位不合法，配置不变

### Requirement: 档位预设
系统 SHALL 内置预设 `claude`（lite→`haiku`、standard→`sonnet`、pro→`opus`、fast→`haiku`、max→`fable`），以及各档位都为空的 `openai`、`gemini`、`custom`。用户 SHALL 能用 `config set tiers.<预设>.<档位> <模型>` 修改或新建预设；同名的用户预设覆盖内置预设。

#### Scenario: 用户填写预设
- **WHEN** 运行 `skills config set tiers.openai.pro my-model`
- **THEN** `config get tiers.openai.pro` 返回 `my-model`

### Requirement: 每个 Agent 选择一套预设
每个 Agent SHALL 有一套档位预设：缺省时 `claude-code` 为 `claude`，`codex` 为 `openai`，其余为 `custom`。`config set tier-preset <预设>` SHALL 只修改目标 Agent 的选择；预设不存在时 SHALL 报错不写。

#### Scenario: 缺省预设
- **WHEN** 新用户运行 `skills config get tier-preset --agent claude-code`
- **THEN** 返回 `claude`

### Requirement: 按 Agent 写出模型字段
投影模型时，Agent 覆盖中的具体模型名 SHALL 优先；否则 SHALL 按该 Agent 的预设把档位换成模型名。写入位置：claude-code 写 `settings.json` 的 `model`；codebuddy 写 `models.json` 的模型列表与可用模型；codex 写 `config.toml` 顶层的 `model`。档位在该预设中没有映射时 SHALL 跳过该 Agent 的模型投影，并在结果中标为“档位未映射”，MUST NOT 改用其他档位。

#### Scenario: 同一场景写到三个 Agent
- **WHEN** 场景 pro 档位，claude-code 用 `claude` 预设，codex 的 `openai` 预设 pro 为 `my-model`，运行 `skills use work`
- **THEN** claude-code 的 `settings.json` 中 `model` 为 `opus`，codex 的 `config.toml` 顶层 `model` 为 `my-model`

#### Scenario: 档位未映射
- **WHEN** codebuddy 用 `custom` 预设，场景为 pro 档位
- **THEN** codebuddy 的模型文件不变，结果标为档位未映射

#### Scenario: 覆盖的模型名优先
- **WHEN** claude-code 对 work 有覆盖模型名 `claude-sonnet-4-5`
- **THEN** 写入的 `model` 为 `claude-sonnet-4-5`

### Requirement: Codex 的 profile 告警
向 codex 写入顶层 `model` 时，若其配置设置了顶层 `profile`，结果 SHALL 告警所选 profile 中的模型设置可能覆盖顶层值。

#### Scenario: 存在 profile
- **WHEN** codex 的 `config.toml` 有 `profile = "fast"`，投影模型
- **THEN** 写入顶层 `model`，结果中有 profile 告警
