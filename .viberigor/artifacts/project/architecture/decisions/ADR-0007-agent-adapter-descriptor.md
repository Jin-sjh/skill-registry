# ADR-0007: Agent 用带证据等级的适配描述表示

## Status
Accepted

## Date
2026-12-11（agent-adapter-sdk；详细设计见 `.viberigor/changes/archive/2026-12-11-agent-adapter-sdk/design.md` 的 D3）

## Context
ADR-0001 用 `profiles.ts` 的描述符表表示 Agent。描述符只覆盖视图、配置目录、链接方式和投影形状，取值的来源没有记录。接入 Claude Code、Codex、CodeBuddy 时，调研发现不少取值只来自镜像或摘要，还有些面（指令文件、环境变量、TOML 格式的 MCP）当前没有使用者。这些取值一旦被默认行为引用，错误会直接写进用户的 Agent 目录。

## Decision
- 每个 Agent 由一份适配描述（`AgentAdapter`，`src/adapters/schema.ts`）定义：检测依据、全局与项目技能目录、链接风格与 `auto` 顺序、MCP 文件位置与格式、模型投影、指令文件与环境变量位置（后两项只声明、不写入）。
- 每个取值带证据等级：`verified`、`documented`、`source`、`secondary`、`unverified`、`absent`。只有前三级可以驱动默认行为；`secondary` 与 `unverified` 只在 `agent.info()` 中显示为待复核。测试校验内置描述的每个面都有证据和来源。
- 内置 `claude-code`、`codex`、`codebuddy` 三份描述（`src/adapters/builtin/`），其余内置 Agent 保留原取值、标为未验证。用户的 `~/.config/skills/agents.toml` 沿用原有键，新增键全部可省略，同名覆盖内置。
- 格式差异超出描述能表达的范围时，用代码适配器兜底。
- `toLegacyProfile` 从描述派生原来的描述符形状，内置 Agent 的字段由快照测试固定，旧取值不变。
- 本决策取代 ADR-0001。

## Alternatives Considered
- 继续扩展 `profiles.ts` 的描述符表、不记证据：无法区分已验证与推断的取值，错误取值会驱动写入。否决。
- 每个 Agent 一个代码模块：重复多，新增 Agent 要改核心代码，不满足“只靠描述文件接入”。否决。

## Consequences
- 新增 Agent 通常只需写一份描述；`test/spec-gaps.test.ts` 覆盖了只靠 `agents.toml` 接入的自定义 Agent。
- 把某个取值从“待复核”变为驱动行为，需要先补证据（真机验证或官方原文），再单独提交数据变更。
- `agents.toml` 的键名仍是对外契约，见 architecture.md 的文件格式表。
