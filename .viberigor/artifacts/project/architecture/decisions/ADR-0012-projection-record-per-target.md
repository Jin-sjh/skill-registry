# ADR-0012: 投影按目标文件一次读改写，投影记录按目标文件分条

## Status
Accepted

## Date
2026-12-14（scene-model；详细设计见 `.viberigor/changes/scene-model/design.md` 的 D8）

## Context
原来的 `harness.lock`（schema 1）每个 Agent 只记一组 `mcp_file`、`model_file` 与各自的备份、受管名单。Codex 的 MCP 与模型在同一个 `~/.codex/config.toml` 里，分两次读改写会产生两份备份，恢复时回不到投影前；场景成为跨 Agent 的完整环境（ADR-0011）后，一次 `use` 要对多个 Agent、多个文件投影，受管名单与备份链必须按文件区分。Codex 的配置是 TOML，项目只依赖 `smol-toml`，它不能保留注释与格式。

## Decision
- `harness.lock` 改为 schema 2：顶层 `harness`（与最近一次投影的场景同值，旧读取方不受影响），以及 `[[targets]]`，每条一个目标文件：`file`、`kind`（`mcp`、`model`、`mcp+model`）、`scene`、`managed`、`backup`、摘要、`model`。读到 schema 1 时转为一到两条 `targets`。
- 同一 Agent、同一范围下 MCP 与模型落在同一文件时合并为一次读、改、写，只备份一次，记一条 `mcp+model`。
- 每个文件只删除自己记录里的受管条目；目标文件里已有、不受管的同名 server 跳过并告警，`use --adopt` 才接管。备份链（ADR-0010 的 I-003 方案 A）、“锁引用的备份不清理”、`doctor` 的投影摘要都按条处理。
- MCP 定义库移入 `workbench.toml`，`server_name` 是投影键（缺省等于定义名）。
- Codex 写 TOML 用自写的区段编辑器（`src/projection/codex-toml.ts`）：只改 `[mcp_servers.<受管名>]` 及子表和顶层 `model` 一行；写入前做文本级（去掉受管内容后逐字节相同）与语义级（重新解析后非受管键值相同）两层校验，任一失败报 `projection-unsafe`、不写入；内联表、点号键、数组表定义的受管名拒绝处理。

## Alternatives Considered
- 保持 schema 1，每个 Agent 一条记录、MCP 与模型分别读写：Codex 产生两份备份，恢复回不到投影前；跨 Agent 的受管名单无法区分文件。否决。
- 每个 Agent 一个锁文件：备份扫描与保留清理要多处查找，且同一文件被两个 Agent 共用（如项目级 `.mcp.json`）时名单仍会冲突。否决。
- 引入保留格式的 TOML 库：增加运行时依赖（项目只允许 `smol-toml` 与 `fflate`，见 architecture.md）。否决；改为只改受管区段并双重校验。
- 用 `smol-toml` 解析后整体重写 Codex 配置：丢掉用户的注释与格式。否决。

## Consequences
- 旧版本只能看到 `harness` 字段，读不到 `targets`；降级前须回退迁移（ADR-0011）。
- 升级后第一次投影前，schema 1 记录转出的条目没有摘要时，`doctor` 报“无法判断”，重新 `use` 一次即可。
- Codex 配置里用非标准写法定义受管 server 的用户会收到 `projection-unsafe`，需改成标准表写法。
- 备份扫描的投影文件来自适配描述与锁里全部 `targets`，同一路径只列一次。
