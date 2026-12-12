# ADR-0010: 备份按位置扫描列出，每个目标保留最近 20 份

## Status
Accepted

## Date
2026-12-11（registry-foundation；详细设计见 `.viberigor/changes/archive/2026-12-12-registry-foundation/design.md` 的 D7–D9、D13）

## Context
视图、MCP 投影、模型投影各自在写入前留下 `<路径>.bak.<时间戳>`，恢复入口分散在 `sync --restore` 与 `harness restore`，备份从不清理。本变更又增加了卸载与更新前的技能备份。需要一个统一的入口列出与恢复全部备份，并限制备份数量；同时修复 `harness.lock` 合并时保留过时备份路径的问题（I-003）。

## Decision
- 不新建备份索引，按已知位置和命名规则扫描：所有已知 Agent 的视图目录与当前项目视图的同级 `.bak.<时间戳>`、投影文件的 `.bak.<时间戳>`、注册表 `.backups/{uninstall,update}/` 下带 `content/` 与 `backup.toml` 的目录。`backup.toml` 里指向注册表外的 `dir` 不列出、也不清理。
- 每份备份有稳定 ID `<类型>:<目标短名>:<时间戳>`；`restore` 接受序号或 ID，先预览，`--apply` 才恢复。视图、MCP、模型恢复前先给当前内容做一份备份，所以恢复本身可撤销。
- 每个目标只保留时间戳最新的 20 份，在命令的全部写入完成后执行。本次命令读取或创建的备份、`harness.lock` 引用的备份不删除、也不占名额；删除含链接的视图备份时只删链接本身。
- `harness.lock` 的合并（I-003，用户选择方案 A）：同一 harness 连续投影保留最早的备份，使恢复回到投影前的配置；本次目标文件不存在时清空备份路径；切换 harness 时重新记录。锁里增加可选字段 `mcp_digest`、`model_digest`，供健康检查判断投影是否被外部改动，`schema` 仍为 `"1"`。

## Alternatives Considered
- 为备份写统一索引：会与磁盘脱节（用户手动删除、旧版本产生的备份），也列不出本变更之前的备份。否决。
- 全局只保留 20 份：MCP 备份频繁时会挤掉视图备份。否决。
- I-003 的方案 B（始终记录本次投影的备份）：连续投影两次后只能回到第一次投影后的状态。否决。
- 只在新 `restore` 里修 I-003：两条恢复路径的结果会不同。否决。

## Consequences
- 升级后第一次产生新备份时，超过 20 份的旧备份会被删除；需要长期保留的要另行复制。
- 旧版本产生的备份照样能列出和恢复；`sync --restore <路径>` 与 `harness restore` 继续可用，输出不再带数组下标（I-001）。
- 升级前写下的 `harness.lock` 没有摘要字段，健康检查对投影报告“无法判断”，重新投影一次即可。
- 某个 Agent 的 `harness.lock` 损坏时，投影备份整体跳过清理，宁可多留。
