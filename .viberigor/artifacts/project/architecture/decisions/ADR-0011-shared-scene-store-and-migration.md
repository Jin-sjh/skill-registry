# ADR-0011: 场景定义跨 Agent 共享，存于 workbench.toml；旧配置自动迁移

## Status
Accepted

## Date
2026-12-14（scene-model；详细设计见 `.viberigor/changes/scene-model/design.md` 的 D1–D5、D7）

## Context
原来每个 Agent 的 `config.toml` 各存一份 `[scenes]`、`[harness]`、`[[mcp]]`，同一个场景要在每个 Agent 里分别维护；场景只管技能，MCP 与模型要靠 harness 另行组合（ADR-0003）。RFC-multi-agent 决策 2 写了“场景订阅跨 Agent 统一”，但一直没有实现（architecture.md 原有的待确认项）。用户确认：场景是“技能 + MCP + 模型”的完整环境，跨 Agent 共享，每个 Agent 可以有差异。

## Decision
- **存储**：新增共享文件 `~/.config/skills/workbench.toml`，存场景定义、MCP 定义库、档位预设、harness 改名记录、项目登记表。每个 Agent 的 `config.toml` 改为 schema 2，只存当前场景、设置（`mode`、`link`、`share_registry`、`tier_preset`）与覆盖 `[overrides.<场景>]`。覆盖按面（技能、MCP、模型）整体替换共享定义。
- **场景三面**：`skills`（名或名@范围）、`mcp`（定义库名字）、`model`（共享定义用档位，覆盖可写具体模型名）；`instructions`、`knowledge`、`env`、`commands`、`permissions` 为预留面，原样保留不读取。`general` 始终存在。
- **取消“空订阅 = 全部技能”**：场景只包含列出的技能。迁移时空订阅展开为当时注册表里的全部技能名。
- **模型档位**：场景记 `lite`、`standard`、`pro`、`fast`、`max`，由每个 Agent 的预设解析为模型名；没有映射时跳过并提示，不取近似。
- **自动迁移**：任一已知 Agent 的配置不是 schema 2、检测到的 Agent 没有配置且未纳入、或留有未完成的迁移时，第一条会改动场景模型的命令先在内存里计算并逐 Agent 核对“迁移前后生效技能、MCP 与模型投影相同”，再按“迁移日志 → 备份 → `workbench.toml.pending` → 各 Agent 配置 → 改名提交”的顺序落盘；进程中途被杀时下次启动自动复原。只读命令不迁移，只提示。已有共享文件时新 Agent 增量纳入。
- **回退**：`migrate --rollback` 按备份逐字节复原各 Agent 的配置；`SKILLS_NO_MIGRATE=1` 停用自动迁移（写入命令返回 `migration-required`）。
- **并发**：`workbench.lock`（`O_EXCL`，规则同 ADR-0009 的写锁），覆盖迁移全过程与对共享文件、各 Agent 配置的读改写。
- **多 Agent 的作用对象**：不指定 Agent 时，`use`、`sync`、`add`、`remove` 作用于全部检测到的 Agent；指定时只作用于它。`use` 默认按 `.skills.lock` 收窄视图（`--keep` 不收窄）。

## Alternatives Considered
- 一个共享文件放全部状态（含各 Agent 的设置）：`settings` 是稳定分组、按 Agent 读写，合并后并发面更大。否决。
- 用 workbuddy 的 `config.toml` 当共享文件：旧版本会把共享内容当作 workbuddy 自己的配置。否决。
- 保留每个 Agent 各一份场景，只加“同步到其他 Agent”的命令：两份定义迟早分叉，`why`、`orphans` 的判断仍要逐 Agent 合并。否决。
- 只提供手动 `migrate`，不自动迁移：升级后旧命令要么失败、要么继续写旧格式，两套模型长期并存。否决；改为自动迁移加应急开关。
- 迁移时保留“空订阅 = 全部”：共享定义无法表达“每个 Agent 的全部”，且各 Agent 注册表可能不同。否决。

## Consequences
- 取代 ADR-0003：harness 并入场景（见该 ADR 的 Status）；`harness` 命令保留为过期别名。
- 旧版本无法读取 schema 2 配置（会当作没有场景）；降级前须 `migrate --rollback --apply`，桌面端与命令行需同时升级。迁移后配置被旧版本改写时 `doctor` 报警告。
- 新装的技能不再自动出现在任何场景里，要 `skills add`。
- 迁移是一次性的文件改写，靠迁移前备份、核对与提交点保证可恢复；迁移结果在输出中逐项列出。
- 适配描述里的 MCP、模型位置决定该 Agent 支持哪些面（`agent list` 显示），不另行声明。
