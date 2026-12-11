# ADR-0001: Agent 用描述符表（profile）表示

## Status
Superseded by ADR-0007（2026-12-11，agent-adapter-sdk：`profiles.ts` 已删除，Agent 改由带证据等级的适配描述表示）

## Date
2026-08-12（依据 `docs/RFC-multi-agent-extension.md` 第 4 节与第 9 条决策；代码落地于 `src/profiles.ts`）

## Context
早期 agent 只是名字前缀，路径由模板推导（`~/.<agent>/skills`、`~/.config/skills-<agent>`）。个别工具的路径约定不同（如 Gemini、Trae），模板无法表达；MCP 与模型投影也需要每个 Agent 的路径和格式。

## Decision
每个 Agent 用一个 `AgentProfile` 描述：视图目录、配置目录、项目视图名、受管判定文件、视图格式、链接方式、MCP 投影路径、模型投影形状。内置 7 个 profile（`profiles.ts` 的 `BUILTIN`），用户可用 `~/.config/skills/agents.toml` 增加或覆盖。未知名字回落到模板推导，保持向后兼容。

## Alternatives Considered
- 继续用字符串模板推导：无法表达路径例外，新增 Agent 要改代码。
- 每个 Agent 一个独立模块：重复多，且 CLI 与桌面端要分别维护。

## Consequences
- 新增 Agent 通常只需补 profile，不改核心逻辑。
- 领域知识（路径、格式）集中在 `profiles.ts`，`harness.ts` 不写死任何 Agent 的路径。
- 用户自定义 profile 的字段名成为对外契约，改名需要兼容处理（见 architecture.md 的文件格式表）。
