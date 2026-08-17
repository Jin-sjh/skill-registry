# 研究计划：harness 快速切换设计可行性

日期：2026-08-17
状态：进行中

## 1. 用户需求

在 skill-registry-cli（真源 registry + 两层 view + 统一 scene + agent profile）基础上，
设计一个 **harness 快速切换** 能力：

- 延续当前 scene 概念；
- 用户可预设：skills、MCP servers、IDE 使用的 LLM 模型等；
- 一键快速切换整套环境预设。

## 2. 本地代码库理解（已完成）

- registry/view/scene 三维解耦已就位（config.ts / resolver.ts / materialize.ts）；
- agent profile 抽象（profiles.ts）：路径 / marker / linkStyle 可配置，用户可扩展；
- scene 现在只承载 skills 订阅（global / project 两组），use <scene> 切换并重建两层 view；
- MCP 与模型目前完全不在本工具管理范围内；
- 项目已有 RFC 写作惯例（docs/RFC-multi-agent-extension.md）。

## 3. 外部调研任务（subagent）

调研以下事实，供可行性分析：

1. CodeBuddy / Claude Code / Cursor / Copilot 的 MCP 配置文件格式、位置（全局 vs 项目级）；
2. 这些 IDE/CLI 的 LLM 模型是否可通过配置文件或 CLI 参数控制（而非仅 UI 手动选择）；
3. agent 生态中 "harness" 的常见含义与实践（环境预设包概念）；
4. 若模型无法由外部 CLI 控制，给出替代方案（如生成配置 + 提示手动选择）。

## 4. 产出

- docs/RFC-harness-switching.md：设计方案 + 可行性分析（P0-P3 路线、风险、决策记录）。
