# ADR-0004: `.mcp.json` 合并重建，而非整体覆盖

## Status
Accepted

## Date
2026-08-17（依据 `docs/RFC-harness-switching.md` 第 7 节第 3、6 条；代码见 `src/harness.ts` 的 `projectMcp`）

## Context
目标 `.mcp.json` 常包含用户手写的 server。整体覆盖会误删这些内容。

## Decision
`harness.lock` 记录上次由 harness 投影管理的 server 名集合（`managed_mcp`）。投影时先移除这些名字，再写入当前启用的 server，保留其余条目。投影前备份目标文件；`harness restore` 按 lock 中的备份路径回滚。

## Alternatives Considered
- 整体覆盖 `mcpServers`：简单，但会删除用户手写的 server。
- 不记录受管名单，靠名字前缀区分：容易误伤，且名字冲突时无法判断。

## Consequences
- 手写的 server 不会被投影删除。
- `harness.lock` 损坏时，投影会在改动任何文件之前报错（见提交 `d38c84a`），不会把损坏的 lock 当成“没有记录”。
- 投影目标文件原本不存在时没有备份，restore 只能提示手工清理（`index.ts` 的 `cmdHarnessRestore`）。
