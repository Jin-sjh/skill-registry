# ADR-0002: 真源 registry 默认共享

## Status
Accepted

## Date
2026-08-12（依据 `docs/RFC-multi-agent-extension.md` 第 6.2 节与第 9 条决策 1）

## Context
最初每个 Agent 有自己的 registry（`~/.<agent>/skills-registry`），同一技能在多个 Agent 下会重复存放，升级和同步容易不一致。

## Decision
`resolveRegistryDir`（`src/config.ts`）默认返回共享目录 `~/.skills-registry`，所有 Agent 的视图都从这一份正文物化。`share_registry = false` 时退回各 Agent 的专属 registry，用于需要隔离的场景。`migrateLegacyRegistries` 把各专属 registry 的内容并入共享目录，已存在的技能不覆盖。

## Alternatives Considered
- 每 Agent 独立 registry：隔离好，但同一技能重复存放。
- 只保留共享 registry，删除回退开关：去掉一个分支，但存量隔离场景无法平滑迁移。

## Consequences
- 正文只存一份，升级一次，所有 Agent 都能看到。
- 订阅（场景）是否也共享，本 ADR 不决定。RFC 中的跨 Agent 订阅决策尚未在代码中实现，见 architecture.md 的待确认项。
