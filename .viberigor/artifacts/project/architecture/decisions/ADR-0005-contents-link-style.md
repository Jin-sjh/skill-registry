# ADR-0005: 部分 Agent 使用 `contents` 链接模式

## Status
Accepted

## Date
待确认（代码注释引用了 GitHub #37590、#25367，提交日期未在仓库中记录）

## Context
`dir` 模式把整个技能目录做成一个 symlink，要求消费方跟随目录级 symlink。`profiles.ts` 注释记录，Claude Code 不跟随 `~/.claude/skills` 下的目录级 symlink。

## Decision
Claude Code、Codex、Gemini、Copilot、Trae 使用 `linkStyle: 'contents'`：视图里是一个真实目录，其中每个文件是指向真源的文件级 symlink。WorkBuddy 与 CodeBuddy 经实测可跟随目录级 symlink，沿用 `dir`。

## Alternatives Considered
- 全部使用 `dir`：Claude Code 等工具读不到技能。
- 全部使用复制：正文分叉，违背 ADR-0002。

## Consequences
- 视图对不跟随目录 symlink 的工具可用，真源仍只有一份。
- Windows 无 symlink 权限时，两种模式都会退化为复制，并在动作里标注。这会让视图脱离单一真源，是待用户确认的取舍（见 architecture.md）。
