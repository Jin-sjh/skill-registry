# 工程体系索引

本目录是 VibeRigor 工程体系在本项目的落地。读取顺序：

1. 执行记录 `state/workflow-state.md`：恢复进度的唯一依据，开始工作前先读。
2. 工程流程 `workflow/engineering.md`：前置阶段与任务流程。
3. 项目规则 `rules/project.md`：全局约束，并按其中的目录索引、专题索引补读命中的规则。
4. 项目版 Engine `workflow/engine.md`：能力对应哪个 Skill。
5. 项目资料 `artifacts/project/`：前置阶段产物（见下表）。
6. 进行中的任务 `changes/`：每个任务的需求目录；完成后移入 `changes/archive/`。
7. 范围外问题 `issues.md`：做任务时发现、不在范围内的缺陷。

| 内容 | 位置 |
|---|---|
| 执行记录 | `state/workflow-state.md` |
| 工程流程正文 | `workflow/engineering.md` |
| 项目版 Engine | `workflow/engine.md` |
| 流程模板 | `workflow/templates/` |
| 全局规则正文 | `rules/project.md` |
| 接入清单 | `manifest.json` |
| 项目概况（前置阶段 1） | `artifacts/project/context/overview.md` |
| 测试基线（前置阶段 3） | `artifacts/project/context/baseline.md` |
| CLI 基线采集脚本与输出 | `artifacts/project/context/baseline-cli/` |
| 架构（前置阶段 2） | `artifacts/project/architecture/architecture.md` |
| 术语表（前置阶段 2） | `artifacts/project/architecture/domain-model.md` |
| 架构决策记录 | `artifacts/project/architecture/decisions/` |
| 进行中的任务 | `changes/` 下未归档的目录；已完成或关闭的在 `changes/archive/`，当前状态以 `state/workflow-state.md` 为准 |
| 范围外问题清单 | `issues.md`（I-001、I-002，待提交） |
