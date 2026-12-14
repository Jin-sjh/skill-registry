# ADR-0003: harness 引用 scene，不内嵌技能列表

## Status
Superseded by [ADR-0011](ADR-0011-shared-scene-store-and-migration.md)（2026-12-14，scene-model：harness 并入场景，场景本身包含技能、MCP 与模型；旧 `[harness.x]` 迁移为同名场景，`harness` 命令保留为过期别名）

## Date
2026-08-17（依据 `docs/RFC-harness-switching.md` 第 2.2 节决策 A 与第 7 节第 1 条）

## Context
用户希望一次切换同时决定技能集合、MCP 启用名单与模型。若 harness 内嵌技能列表，技能订阅会在两处维护。

## Decision
`[harness.<name>]` 只写 `scene`（引用已有场景名）、`mcp`（启用的 MCP 名单）与可选的 `model`。切换 harness 时写 `active_scene` 并沿用现有 sync。场景配置与其命令完全不变。

## Alternatives Considered
- harness 内嵌技能列表：两处维护，场景与 harness 的关系难理解。
- 取消 scene，只保留 harness：破坏现有 `use`、`add`、`remove` 的行为，存量配置要迁移。

## Consequences
- 同一技能集可配多个 harness，同一套 MCP 也可被不同场景复用。
- 向后兼容：现有 `scenes.*` 配置与命令不需要迁移。
