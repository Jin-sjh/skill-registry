# ADR-0008: 视图链接新增可选的 auto 策略，默认行为不变

## Status
Accepted

## Date
2026-12-11（agent-adapter-sdk；详细设计见 `.viberigor/changes/archive/2026-12-11-agent-adapter-sdk/design.md` 的 D6）

## Context
Windows 上没有开发者模式或管理员权限时不能建 symlink，原来的回退是直接复制，复制失败会留下半成品，视图备份也会把链接目标整份复制。junction 不需要特殊权限，但各 Agent 是否识别 junction、是否跟随目录级链接，官方资料没有说明，社区证据互相矛盾（见 ADR-0005 与 `src/adapters/builtin/claude-code.ts` 的说明）。

## Decision
- 配置 `link` 新增可选值 `auto`：按适配描述的 `link.auto[platform]` 依次尝试，Windows 上通常是 symlink → junction → 复制；junction 只在 `win32` 上尝试。`codex` 的顺序不含 junction。
- 所有整目录落地都先在点开头的临时名下准备，再改名换入，失败时回滚并保留原条目；物化开始时只清理匹配残留命名的条目。
- 视图备份里的链接只记入 `.skills-links.json`，不复制目标；恢复时按当前配置的策略重建，目标不存在时报告悬空、不建链接。
- `client.links.status()` 报告每个条目的状态：`link`、`dangling`、`copy`、`copy-stale`、`foreign`、`missing`。
- **默认值不变**：`link` 默认仍是 `symlink`，`claude-code` 与 `codex` 仍是 `contents` 风格（ADR-0005）。把默认改为 `auto`、或改某个 Agent 的链接风格，必须先在真实机器上确认对应 Agent 能识别，再作为单独的数据变更提交。

## Alternatives Considered
- 直接把默认改为 `auto`：会改变所有 Windows 用户的视图形态，而 Agent 是否识别 junction 未经验证。否决，改为先提供能力、默认不变。
- 只靠复制回退：没有半成品问题时可以工作，但备份体积随目标增大，且失去“正文只存一份”的特点。否决。

## Consequences
- Windows 用户可以手动设置 `link = auto`，在没有 symlink 权限时仍得到链接视图。
- 退回旧版本时，旧版本把 `auto` 当 `symlink` 处理；新格式备份在旧版本中恢复后需要再 `sync` 一次重建链接。
- 默认值的切换留有门禁：真机验证记录必须先于数据变更。
