# 工程工作流执行记录

每次开始工作先读本文件。每步开始前把状态改为“进行中”，结束后立即写结果。新的执行段追加在后面，保留以前的记录。

## 当前摘要

- 项目类型（新项目／历史项目）与目标 Agent：历史项目（有业务代码）；Claude Code（入口 `CLAUDE.md`）
- 活跃执行段：段 6（四个变更）。agent-adapter-sdk 已完成并归档（PR Jin-sjh/skill-registry#2，合并提交 `308ccd3`）；registry-foundation 已完成并归档（PR Jin-sjh/skill-registry#3，合并提交 `854136b`）；`scene-model` 在阶段 4（开发），C0 完成，`desktop-ui-v2` 停在提案阶段。段 3 已关闭并归档。
- 分支：main
- 当前阶段与步骤：desktop-ui-v2 已完成并归档（阶段 7），归档目录 .viberigor/changes/archive/2026-12-14-desktop-ui-v2；远端分支 feat/desktop-ui-v2 已推送，PR 待用户在网页开；I-010、I-011 暂缓
- 当前需求及其目录：`.viberigor/changes/scene-model/`（L4）。上一个变更 registry-foundation 归档后的目录：`.viberigor/changes/archive/2026-12-12-registry-foundation/`。
- 本任务起点提交与最近一次提交：scene-model 任务起点 `8f4a285`（verification.md 开头）；最近一次提交见 `git log`。
- 阻塞与所需输入：(1) 用户确认 scene-model 的 C0 检查点；(2) 本地 `main` 上 `d7e9551` 之后的记录提交未推送；(3) 范围外问题：I-002、I-009 纳入 scene-model，I-010、I-011 暂缓。
- 下一动作：用户确认 C0 后执行 C1（tasks.md 第 2 组，任务 2.1–2.8）。后续事项：未重新冻结的基线条目接入 `npm test` 自动重放；基线采集脚本把沙箱路径归一化成占位符。
- 最后更新时间：2026-12-12

## 安装结果

Skills 来源：`vr-onboard` 版本 0.5.0，安装在 `.claude/skills/`（39 个 `vr-` Skill，`skills-lock.json` 已记录）。

| Skill | 结果（已安装／缺失） | 是否已实测（Agent 在会话里按名称加载过并照它执行过） | 备注 |
|---|---|---|---|
| `vr-accessibility-engineering` | 已安装 | 否（待验证） | |
| `vr-api-and-interface-design` | 已安装 | 否（待验证） | |
| `vr-brainstorming` | 已安装 | 否（待验证） | |
| `vr-browser-testing-with-devtools` | 已安装 | 否（待验证） | |
| `vr-ci-cd-and-automation` | 已安装 | 否（待验证） | |
| `vr-code-review-and-quality` | 已安装 | 否（待验证） | |
| `vr-code-simplification` | 已安装 | 否（待验证） | |
| `vr-codebase-design` | 已安装 | 否（待验证） | |
| `vr-context-engineering` | 已安装 | 否（待验证） | |
| `vr-deprecation-and-migration` | 已安装 | 否（待验证） | |
| `vr-documentation-and-adrs` | 已安装 | 否（待验证） | |
| `vr-domain-modeling` | 已安装 | 否（待验证） | |
| `vr-doubt-driven-development` | 已安装 | 否（待验证） | |
| `vr-frontend-ui-engineering` | 已安装 | 否（待验证） | |
| `vr-git-workflow-and-versioning` | 已安装 | 否（待验证） | |
| `vr-grilling` | 已安装 | 否（待验证） | |
| `vr-idea-refine` | 已安装 | 否（待验证） | |
| `vr-improve-codebase-architecture` | 已安装 | 否（待验证） | |
| `vr-incremental-implementation` | 已安装 | 否（待验证） | |
| `vr-issue-capture` | 已安装 | 否（待验证） | |
| `vr-observability-and-instrumentation` | 已安装 | 否（待验证） | |
| `vr-onboard` | 已安装 | 否（待验证） | |
| `vr-performance-optimization` | 已安装 | 否（待验证） | |
| `vr-planning-and-task-breakdown` | 已安装 | 否（待验证） | |
| `vr-receiving-code-review` | 已安装 | 否（待验证） | |
| `vr-requesting-code-review` | 已安装 | 否（待验证） | |
| `vr-rule-system` | 已安装 | 否（待验证） | |
| `vr-security-and-hardening` | 已安装 | 否（待验证） | |
| `vr-shipping-and-launch` | 已安装 | 否（待验证） | |
| `vr-source-driven-development` | 已安装 | 否（待验证） | |
| `vr-spec-archive` | 已安装 | 否（待验证） | |
| `vr-spec-explore` | 已安装 | 否（待验证） | |
| `vr-spec-propose` | 已安装 | 否（待验证） | |
| `vr-spec-sync` | 已安装 | 否（待验证） | |
| `vr-spec-verify` | 已安装 | 否（待验证） | |
| `vr-systematic-debugging` | 已安装 | 否（待验证） | |
| `vr-test-driven-development` | 已安装 | 否（待验证） | |
| `vr-verification-before-completion` | 已安装 | 否（待验证） | |
| `vr-workflow-setup` | 已安装 | 否（待验证） | |

环境：Git 已有；Node.js v24.21.0、npm 12.2.3。
用户级技能目录 `~/.claude/skills/` 里有 39 个与项目版同名的 `vr-` Skill。另有 `grilling`，去掉 `vr-` 前缀后与 `vr-grilling` 同名，内容相近，可能让 Agent 选错。是否停用或卸载由用户决定，本次未处理。
浏览器测试：本次会话中 Agent 有浏览器工具，但未在项目流程里实测，按“待验证”记录。

## 执行段 1

- 类型（接入／升级／前置阶段／首版建设／任务）：接入
- 目标与范围：完整接入（安装核对 → 配置工作流 → 建设规则 → 写入口）
- 关联需求或任务编号、需求目录：无
- 任务等级（L0–L4）：不适用
- 开始时间：2026-12-05T13:11:15Z
- 结束时间：

### 步骤表

一步等于一个阶段。状态用：待执行、进行中、已完成、阻塞、待确认、已跳过。重试沿用原步骤 ID。阶段 4 内部的任务进度看需求目录的 `tasks.md`。

| 步骤 ID（`S<执行段>-<阶段号>`） | 阶段 | 动作与完成条件 | 所用 Skill | 状态 | 产物与验证证据 | 下一动作 |
|---|---|---|---|---|---|---|
| S1-1 | 确定范围 | 目标项目、范围、目标 Agent、项目类型已明确 | vr-onboard | 已完成 | 目标 D:\Projects\skill-registry；完整接入；Claude Code；历史项目。用户在对话中确认 | 无 |
| S1-2 | 读协议和现状 | 文件清单已列出，未提交改动已问清 | vr-onboard | 已完成 | 无 `.viberigor/`、无 `CLAUDE.md`；未提交改动为 `.claude/` 与 `skills-lock.json`，用户选“先单独提交” | 无 |
| S1-3 | 安装核对 | 39 个 Skill 齐全，环境可用 | vr-onboard（安装核对） | 已完成 | 项目技能目录与 `skills-lock.json` 名称一致；提交 9267591 | 无 |
| S1-4 | 配置工作流 | 工程流程、Engine、模板、索引已写入 | vr-workflow-setup | 已完成 | `.viberigor/workflow/engineering.md`、`engine.md`、`templates/` 六份、`.viberigor/README.md` | 无 |
| S1-5 | 建设规则 | 全局规则写入，目录规则按证据判定为无 | vr-rule-system | 已完成 | `.viberigor/rules/project.md`；无 `scopes/`、无 `topics/`（专题只写 Skill 行） | 无 |
| S1-6 | 写入口并验收 | 入口区块写入，manifest 与哈希一致，检查命令实际运行 | vr-onboard | 已完成 | `CLAUDE.md` 受管区块；manifest 11 个受管文件哈希一致（verify ok），version 0.5.0，step none；链接 8 个全部存在；`npm run build` 通过；`npm test` 失败 8 个（见事件历史）；接入产物已提交 89f01f9 | 无 |

### 事件历史

- `2026-12-05T13:11:15Z` S1-1：用户确认：完整接入、Claude Code、先单独提交安装产物
- `2026-12-05T13:11:15Z` S1-2：`.viberigor/` 与 `CLAUDE.md` 均不存在，判定为历史项目未初始化
- `2026-12-05T13:11:15Z` S1-3：核对 39 个 Skill，见安装结果
- `2026-12-05T13:11:15Z` S1-3：提交 9267591 `chore: 提交 VibeRigor Skill 安装产物`，工作区干净后继续
- `2026-12-05T13:11:15Z` S1-4：写入工程流程、Engine、模板与索引
- `2026-12-05T13:11:15Z` S1-5：写入全局规则；依据 `package.json`、`tsconfig.json`、`.gitignore`、`README.md` 第 9 节、`src/` 导入风格
- `2026-12-05T13:11:15Z` S1-6：写入 `CLAUDE.md` 受管区块，写 manifest 并登记哈希，stamp 0.5.0

- `2026-12-05T13:13:43Z` S1-6：验收。`verify` 全部 ok；`npm ci` 因 package-lock.json 含内网镜像地址（mirrors.tencent.com 的 yauzl）被拒，改用 `npm install --no-package-lock --ignore-scripts` 装依赖（未改动 package-lock.json）；`npm run build` 退出 0；`npm test` 37 通过、8 失败，失败集中在 test/profiles.test.ts（5）、test/materialize.test.ts（2）、test/harness.test.ts（1），与本次改动无关（本次只新增 .viberigor/ 与 CLAUDE.md，未碰 src/test），根因未查，留给前置阶段的测试基线

- `2026-12-06` 接入后分析与修复（不属于段 1 步骤，无需求目录）：
  - 根因：`npm test` 8 个失败并非与本体无关。TOML lock 写入未转义 Windows 反斜杠（`src/lock.ts`），读回解析失败被静默吞掉；`src/profiles.ts` 的 `~` 展开混用 `/` 与 `\`。
  - 提交 50387fd `fix(lock)`：新增 `q()` 转义，新增 `test/lock.test.ts`（先失败后通过）。
  - 提交 5fe367d `fix(profiles)`：`p()` 改用 `join`。
  - 未提交：`src/materialize.ts` contents 模式补 symlink 失败兜底（退化为复制，动作如实标注），dir 模式的复制兜底动作改为如实标注；`test/materialize.test.ts` 加 `CAN_SYMLINK` 探测，依赖真实 symlink 的 2 个用例在无权限环境跳过，另加 2 个兜底用例。
  - 验证：`npm run build` 退出 0；`npm test` 47 通过、2 跳过、0 失败。2 个跳过用例在本机（无 symlink 权限）未实际验证。

### 本次交付

- 已交付范围与证据：完整接入完成，验收见事件历史；入口与规则文件均已登记哈希
- 剩余事项：Skill 未在会话内实测；package-lock.json 的 190 处镜像地址已改为 registry.npmjs.org（未提交，已用 `npm ci` 在临时副本验证）；`readHarnessLock` 已改为解析失败时抛错（未提交）：projectMcp/projectModel 在改动任何文件前读 lock，损坏则返回 errors；两个 restore 入口接住并提示（`npm test` 50 通过、2 跳过）；contents 模式复制兜底会让视图脱离单一真源（待用户确认该取舍）；2 个 symlink 用例需在有权限的环境验证；前置阶段未开始。`npm test` 既有失败已清零（见上方事件历史）
- 下次从哪里开始：接入产物提交后，用户提出前置阶段或业务任务时，从本文件的阶段 1 开始

## 执行段 2

- 类型（接入／升级／前置阶段／首版建设／任务）：前置阶段
- 目标与范围：代码库扫描、架构还原、测试基线三阶段，不改业务代码；收尾更新接入文件
- 关联需求或任务编号、需求目录：无
- 任务等级（L0–L4）：不适用
- 开始时间：2026-12-08T02:02:16Z
- 结束时间：2026-12-08T03:30:00Z

### 步骤表

| 步骤 ID | 阶段 | 动作与完成条件 | 所用 Skill | 状态 | 产物与验证证据 | 下一动作 |
|---|---|---|---|---|---|---|
| S2-1 | 代码库扫描 | 沿代码还原行为与调用链，固定产物 overview.md，门禁：核心功能、主链路、构建与测试命令已给出，已验证与未知分开 | 主执行者 | 已完成（用户确认，随本次提交） | `.viberigor/artifacts/project/context/overview.md`；`npm run build` 无错误；`npm test` 8 个文件通过、50 通过、2 跳过（2026-12-08） | 用户确认后提交 |
| S2-2 | 架构还原 | architecture.md、domain-model.md、按需 ADR | 主执行者（无专门 Skill）；ADR 格式依 vr-documentation-and-adrs；术语依 vr-domain-modeling | 已完成（用户确认，提交 a94834b） | `architecture/architecture.md`；`architecture/domain-model.md`；`architecture/decisions/` 下 ADR-0001 至 ADR-0005（依据 docs/ 两份 RFC 的已定决策与代码）；待确认项两处：订阅跨 Agent 统一未实现，CLI 与桌面端业务流程重复 | 用户确认后提交 |
| S2-3 | 测试基线 | baseline.md，记录命令、环境、结果与未运行原因，关键模块补特征测试 | 主执行者；特征测试依 vr-test-driven-development 的“先确认在现有代码上通过”；CI 不适用 | 已完成（用户确认，提交 e6057c0） | `.viberigor/artifacts/project/context/baseline.md`；`test/api-characterization.test.ts`（12 个用例）；`baseline-cli/capture.sh` 与 `baseline-cli/out/`（20 条命令）；`npm run build` 通过；`npm test` 9 个文件 62 通过、2 跳过；范围外问题 I-001、I-002 记入 `.viberigor/issues.md` | 用户确认后提交 |
| S2-收尾 | 收尾 | 更新项目规则、流程正文的命令表、README 索引，重登记哈希后提交 | vr-onboard、vr-rule-system | 已完成（待提交） | 项目规则新增“架构约束”一节与基线比对验证项；工程流程命令表补齐前置阶段产物与 CI、基线比对；README 索引补齐产物、changes 与 issues；manifest 三个受管文件哈希已重登记（README、engineering、rules）；`CLAUDE.md` 受管区块未改动；代码未改动，最近一次 `npm test`（62 通过、2 跳过）与 `npm run build` 结果有效 | 提交后前置阶段关闭 |

### 事件历史

- `2026-12-08T02:02:16Z` S2-1 开始：用户说“继续”，按执行记录的下一动作启动前置阶段（取舍问题仍待用户决定，不影响扫描）
- `2026-12-08T02:20:00Z` S2-1：overview.md 写成，等待用户确认后提交
- `2026-12-08T02:30:00Z` S2-1：用户确认，提交阶段 1 产物（overview.md 与本执行记录），提交 679f28b
- `2026-12-08T02:45:00Z` S2-2：架构还原产物写入（architecture.md、domain-model.md、ADR-0001 至 ADR-0005），链接检查通过，等待用户确认。依据 docs/RFC-multi-agent-extension.md 与 docs/RFC-harness-switching.md 的已定决策，并对照代码核实。未做工程评审（历史项目不做）；反方检查由主执行者自查两处不一致（grep 确认 `--agents` 不存在、订阅按 Agent 配置目录隔离）

### 未解决

- 待用户决定：contents 模式复制兜底的取舍；`~/.claude/skills/grilling` 是否停用；2 个 symlink 用例的验证环境

## 执行段 3

- 类型（接入／升级／前置阶段／首版建设／任务）：任务
- 目标与范围：抽取 CLI 与桌面端重复的业务流程为共享服务层，行为不变（见需求目录 proposal.md）
- 关联需求或任务编号、需求目录：`.viberigor/changes/extract-shared-service/`
- 任务等级（L0–L4）：L3（proposal.md 中给出依据）
- 开始时间：2026-12-08T02:50:00Z
- 结束时间：2026-12-11（用户决定关闭，被 agent-adapter-sdk 取代）

### 步骤表

| 步骤 ID | 阶段 | 动作与完成条件 | 所用 Skill | 状态 | 产物与验证证据 | 下一动作 |
|---|---|---|---|---|---|---|
| S3-1 | 1. 需求与分级 | proposal.md 写成，等级与依据写明，用户确认范围与验收条件 | vr-spec-propose | 已完成（用户确认，随本次提交） | `.viberigor/changes/extract-shared-service/proposal.md`、`change.yaml`（skip_specs: true） | 无 |
| S3-2 | 2. 方案 | design.md：服务层模块边界、接口、迁移顺序、回退 | 主执行者；模块边界依 vr-codebase-design，接口依 vr-api-and-interface-design；工程评审（L3）用独立子 agent | 已完成（用户确认，随本次提交） | `.viberigor/changes/extract-shared-service/design.md`、`tasks.md`（待确认）；评审与决策见 design.md 的 Open Questions | 用户确认 tasks 后进入阶段 4 |
| S3-3 | 3. 规格与任务 | tasks.md：检查点 C0–C5 对应的任务组，每个任务有 Files、Steps、Verify，依赖关系无环 | 主执行者（skip_specs，无 delta 规格） | 待确认 | `.viberigor/changes/extract-shared-service/tasks.md` | 用户确认后提交，进入阶段 4 |

### 事件历史

- `2026-12-08T02:50:00Z` S3-1：proposal.md 与 change.yaml 写成，等待用户确认。前置阶段（段 2）的阶段 3 测试基线尚未完成，本任务的验收条件 2、3 依赖它，因此 S3-2 之前必须先完成阶段 3。
- `2026-12-08T11:05:00Z` S2-3：测试基线写成。新增 api-characterization 特征测试（12 个用例，通过）与 CLI 基线脚本（20 条命令）；发现两处范围外问题 I-001、I-002；发现提案验收条件 3 中 `use --dry-run` 不存在，基线改用沙箱中的 `use work`，待用户确认修改提案。等待用户确认后提交。
- `2026-12-08T03:30:00Z` S2-收尾：用户同意开始收尾。更新项目规则（架构约束、基线比对验证项）、工程流程命令表、README 索引；按 manifest 重登记 README、engineering、rules 三个哈希；CLAUDE.md 受管区块未改动。代码未改动。提交后段 2 关闭。
- `2026-12-08T04:30:00Z` S3-2：design.md 写成，等待用户确认。独立评审（子 agent，只提问题）给出 4 项必须解决、6 项建议解决，已在设计中处理：syncScene 显式接收项目根（D6）；恢复提示条件与 CLI 一致（D3）；harness 切换顺序与损坏锁报错时机保留（D7）；mcpAdd 重复名的返回结构固定为现状（C0）；另补充 summary、错误形态、辅助函数归属（D8）。未决问题：I-001 处理方式、harness 与场景配置增删是否纳入、验收条件 4 的 grep 范围、C5 桌面端走查方式。
- `2026-12-08T05:00:00Z` S3-2：用户同意设计中的四个待决问题（I-001 保留现状；配置增删不纳入；验收条件 4 的 grep 范围扩大并修订 proposal；C5 走查由用户在本机完成）。同时修正 proposal 验收条件 3 的 `use --dry-run` 错误。design.md 确认，可提交。
- `2026-12-08T05:00:00Z` S3-3：tasks.md 写成（任务组 0–5，对应检查点 C0–C5）。等待用户确认后进入阶段 4。
- `2026-12-08T12:40:00Z` 任务段 3 阶段 4 检查点 C0：任务 0.1 提交 200ee42（harness、MCP、项目订阅、sync summary 的桌面端特征测试，22 个用例）；任务 0.2、0.3 提交 d01d5da（CLI 基线扩到 29 条，重复采集一致；baseline.md 更新；登记 I-003）。`npm run build` 通过，`npm test` 为 84 通过、2 跳过。等待用户确认后进入 C1。
- `2026-12-08T04:55:23Z` 任务段 3 阶段 4 检查点 C1：任务 1.1 新增 `src/service/sync.ts`（syncScene，显式项目根，tuple 日志保留 CLI 输出）与 `src/service/context.ts`（hasProjectConfig、lockEntries、computeContext）；任务 1.2 `src/index.ts` 的 runSync 与 `src/electron/api.ts` 的 runSyncApi 改为调用 syncScene。未使用导入已清理，新文件为 CRLF。`npm run build` 通过，`npm test` 为 84 通过、2 跳过，CLI 基线 29 条与 `out/` 逐字节一致。`--noUnusedLocals` 下新增文件无告警（config.ts、materialize.ts、registry.ts 的既有告警未动）。等待用户确认后进入 C2。
- `2026-12-08T07:45:09Z` 任务段 3 阶段 4 检查点 C2：任务 2.1 新增 `src/service/subscriptions.ts`（setActiveScene、useScene、addGlobal/removeGlobal、addProject/removeProject；removeGlobal/removeProject 的 alwaysSave 保留桌面端总是写回、CLI 仅场景存在时写回的差异）；任务 2.2 CLI 的 cmdUse/cmdAdd/cmdRemove 与桌面端的 setScene/addSkillApi/removeSkillApi 改为调用服务层；runSync 拆出 renderSync，useScene 的 afterSave 保证“已切换”提示仍在同步之前输出。`npm run build` 通过，`npm test` 为 84 通过、2 跳过，CLI 基线 29 条与 out/ 逐字节一致，--noUnusedLocals 下新增与改动文件无告警。未提交，等待用户确认后进入 C3。
- `2026-12-08T08:00:27Z` 任务段 3 阶段 4 检查点 C3：任务 3.1 新增 `src/service/harness.ts`（useHarness 逐步回调 onStep，保持 保存配置 → 同步 → MCP → 模型 的顺序；restoreHarness 返回 restoredFiles 分组、restored、projectionFiles；harnessTargets 移入服务层）；任务 3.2 CLI 的 cmdHarnessUse/cmdHarnessRestore 与桌面端的 harnessUseApi/harnessRestore 改为调用服务层，按 D3 渲染（缺场景提示只在 CLI；恢复提示 CLI 与桌面端各自保留）。I-001 复现位于 src/index.ts 的 cmdHarnessRestore（forEach(log)，带注释）。`npm run build` 通过，`npm test` 为 84 通过、2 跳过，CLI 基线 29 条与 out/ 逐字节一致。未提交，等待用户确认后进入 C4。
- `2026-12-08T08:49:34Z` 任务段 3 阶段 4 检查点 C4：任务 4.1 新增 `src/service/mcp.ts`（hasDefinition、addDefinition、removeDefinition，只读写配置）；任务 4.2 CLI 的 cmdMcpAdd/cmdMcpRemove 与桌面端的 mcpAddApi、mcpRemove 改为调用服务层。CLI 保持先查重名再校验参数的顺序；mcpAdd 重复名的桌面端返回结构保持 { ok: true, data: { error } }（C0）。`npm run build` 通过，`npm test` 为 84 通过、2 跳过，CLI 基线 29 条与 out/ 逐字节一致。未提交，等待用户确认后进入 C5。
- `2026-12-08T08:59:06Z` 任务段 3 阶段 4 检查点 C5（进行中）：任务 5.1 核对验收条件 4 的 grep 无结果，服务层不依赖入口，辅助函数无重复，--noUnusedLocals 下改动文件无告警，未发现需删除的代码。新增 verification.md：验收条件 1–4 已有证据（build 0、测试 84/2、基线 29 条逐文件无差异、grep 无结果），验收条件 5 待用户桌面端走查（任务 5.2）。待走查结果记入 verification.md 后，任务 5.2、5.3 再勾选并提交。
- `2026-12-08T09:10:02Z` 任务段 3 阶段 4 检查点 C5（进行中）：验收条件 1–4 有证据（见 verification.md）。新增 IPC 层走查：evidence/walkthrough-ipc.mjs 在临时 HOME 中对重构前（ecac092 构建）与当前构建各跑 29 步 dispatch 并做文件快照，两份输出逐字节一致。界面走查（任务 5.2）待用户在本机完成，之后勾选 5.2、5.3 并提交。
- `2026-12-09T01:40:12Z` 任务段 3 检查点 C5（暂停）：桌面端走查发现 preload 以 ESM 输出导致 window.api 未定义（I-004），已单独提交 d9f6049 修复；又发现桌面端不识别 Agent（I-005，范围外）。沙箱走查脚本 evidence/launch-sandbox.mjs 已就绪。用户决定先做 Agent 识别，5.2、5.3 保持未勾选，待 Agent 识别任务后用沙箱完成 5b。
- 过程记录：第一次运行 `api-harness-characterization` 时，一个依赖“当前目录项目根”的用例把 `.skills.toml`、`.skills.lock`、`.workbuddy/` 写进了仓库根目录。已删除这些文件，并移除该用例。以后特征测试不得依赖 `findProjectRoot()` 的回退。
- `2026-12-11` S3-关闭：用户决定关闭本任务，5.2（桌面端走查）与 5.3 不再完成。原因：目标已被 agent-adapter-sdk（PR #2 已合并）覆盖并超出，C1 至 C4 的服务层是它的起点；替代证据为其桌面端 IPC 特征测试、Electron 启动探针 9/9 与界面重做的沙箱走查。关闭说明写入 verification.md 的“关闭”一节，`knowledge.md` 为“无”并指向 agent-adapter-sdk 的经验记录；需求目录归档到 `.viberigor/changes/archive/2026-12-11-extract-shared-service/`（未完成任务 2 个，带警告归档）；`launch-sandbox.mjs` 的用法路径与 `.viberigor/README.md` 的“进行中的任务”一行同步更新。执行段关闭。

## 执行段 4

- 类型（接入／升级／前置阶段／首版建设／任务）：任务
- 目标与范围：桌面端识别已安装的 Agent，启动时按“显式指定 > 记住的选择 > 第一个已安装 > workbuddy”确定 Agent，并在概览页选择、记住（来源：I-005）
- 关联需求或任务编号、需求目录：`.viberigor/changes/desktop-agent-detection/`；问题 I-005
- 任务等级（L0–L4）：L3（proposal.md 中给出依据）
- 开始时间：2026-12-09T01:41:15Z
- 结束时间：

### 步骤表

| 步骤 ID | 阶段 | 动作与完成条件 | 所用 Skill | 状态 | 产物与验证证据 | 下一动作 |
|---|---|---|---|---|---|---|
| S4-1 | 1. 需求与分级 | proposal.md 写成，等级与依据写明，用户确认范围、验收条件与假设 | vr-spec-propose | 已完成（用户确认，随本次提交） | `.viberigor/changes/desktop-agent-detection/proposal.md`、`change.yaml` | 用户确认后提交，进入阶段 2（设计） |
| S4-2 | 2. 方案 | design.md：模块边界、启动顺序、接口、检查点；L3 工程评审 | 主执行者；评审用独立子 agent | 已完成（用户确认，随本次提交） | `.viberigor/changes/desktop-agent-detection/design.md`；评审问题已合并进设计 | 进入阶段 3 |
| S4-3 | 3. 规格与任务 | delta 规格 desktop-agent-selection；tasks.md（C1 至 C5） | 主执行者 | 已完成 | `.viberigor/changes/desktop-agent-detection/specs/desktop-agent-selection/spec.md`、`tasks.md` | 进入阶段 4（C1） |

### 事件历史

- `2026-12-09T01:41:15Z` S4-1：开始前工作区已按用户选择分开提交（preload 修复 d9f6049；记录、I-004/I-005、证据 fb04079），工作区干净。proposal.md 写成：新增能力 `desktop-agent-selection`，L3；列出 4 条假设（仅桌面端、已安装的判断方式、切换靠重启、多个已安装时的默认顺序）。等待用户确认。

- `2026-12-09T02:32:06Z` S4-2：design.md 写成。独立评审（子 agent，只提问题）给出 5 项必须解决、7 项建议解决，已在设计中处理：重启后环境变量被继承导致选择自锁，改用标记变量 SKILLS_AGENT_BY_APP（D2）；agents.ts 的依赖闭包只能是 profiles.ts 与 Node 内置，并有测试（D1）；未设置启动结果时的回退放在 api.ts，agents.ts 不读 Agent 常量（D1、D3）；agents[].current 按规范名比较，未知名追加条目（D3）；重启与退出的竞态用 restarting 标志处理（D7）；detected 不写入选择文件、随目录漂移为预期行为（Compatibility）。等待用户确认。

- `2026-12-09T02:50:29Z` S4-3：spec.md 写成（5 项需求、15 个场景，对应提案验收 1 到 5）；tasks.md 写成（5 组 18 个任务，对应检查点 C1 至 C5，C5 含补做重构任务的 5b 走查）。门禁自查：每个任务有 Files 与 Verify，依赖都在前，无循环，design.md 无会改变实现的未决问题。等待用户确认。

- `2026-12-09T03:35:09Z` S4-4 C1：profiles.ts 新增 builtinAgentNames；新增 src/service/agents.ts（explicitAgent、isInstalled、listAgents、读写选择、resolveStartupAgent、单例状态）及三个测试文件。验证：build 通过；npm test 116 通过、2 跳过（跳过数不变）；CLI 基线 29 条无差异；边界测试经故意引入 agent.js 的负向检查确认有效。tasks.md 1.1 至 1.5 已勾选。待用户确认并提交。

- `2026-12-09T04:02:41Z` S4-5 C2：api.ts 的 getAgents 新增 source 与 agents（current、profiles 不变），新增 setAgent（规范名、显式来源拒绝、等于当前不写、写入返回 restart）；agents.ts 导出 orderedProfiles。新增 test/api-agents.test.ts（12 条）。验证：build 通过；npm test 128 通过、2 跳过；两个 api 特征测试文件未改动且通过；CLI 基线 29 条无差异。tasks.md 2.1 至 2.3 已勾选。待用户确认并提交。

- `2026-12-09T04:10:04Z` S4-6 C3：main.ts 改为先确定 Agent（选择文件、resolveStartupAgent、非显式时写 SKILLS_AGENT 与 SKILLS_AGENT_BY_APP）再动态 import api.js；setAgent 成功后 100ms 重启，restarting 期间 window-all-closed 不退出。新增 evidence/probe-startup.mjs，真实启动 Electron（--remote-debugging-port 与 --user-data-dir，四个环境变量全部指向临时目录），7 个情形全部通过，含端到端的切换重启与重启后再次切换（输出见 evidence/probe-startup.txt）；探针结束后无残留进程与临时目录。build 通过；npm test 128 通过、2 跳过；CLI 基线 29 条无差异。待用户确认并提交。

- `2026-12-09T04:56:27Z` S4-7 C4：public/ui.js 概览页新增 Agent 区块（来源标签、下拉框、切换并重启、确认框、确认后禁用全部操作、显式指定禁用并说明、getAgents 失败降级）。静态对照 4 个场景记入 verification.md；probe-startup.mjs 增加 (f)(g) 两个界面情形，真实 Electron 渲染通过，共 9 个情形全部通过。4.3 沙箱走查待用户参与。

- `2026-12-09T05:37:54Z` S4-8 C4 走查：用户答复“走查完成，可以的”，未给逐项结果；走查后沙箱里没有 agent-choice.json，界面点击切换这一条没有人工证据，由探针 (e) 覆盖，缺口如实写入 verification.md。用户反馈界面观感差，记为 I-006，已另起会话重做。沙箱临时目录已删除。待用户确认并提交。

## 执行段 5

- 类型（接入／升级／前置阶段／首版建设／任务）：任务
- 目标与范围：桌面端界面整体重做（浅色与深色两套主题跟随系统），IPC 与功能不变（来源：I-006）
- 关联需求或任务编号、需求目录：`.viberigor/changes/desktop-ui-redesign/`；问题 I-006
- 任务等级（L0–L4）：L2（proposal.md 中给出依据）
- 开始时间：2026-12-09
- 结束时间：

### 步骤表

| 步骤 ID | 阶段 | 动作与完成条件 | 所用 Skill | 状态 | 产物与验证证据 | 下一动作 |
|---|---|---|---|---|---|---|
| S5-1 | 1. 需求与分级 | proposal.md 写成，等级与依据写明，用户确认范围与验收条件 | vr-spec-propose | 已完成（用户确认，随本次提交） | `.viberigor/changes/desktop-ui-redesign/proposal.md`、`change.yaml`（skip_specs: true） | 进入阶段 2（设计） |
| S5-2 | 2. 方案 | design.md：主题变量、外壳、组件、六页版式、验证方式 | 主执行者；依 frontend-design、vr-frontend-ui-engineering 的思路 | 已完成（用户确认，5c9cd84） | `.viberigor/changes/desktop-ui-redesign/design.md`；L2 不做工程评审 | 进入阶段 3 |
| S5-3 | 3. 规格与任务 | tasks.md：6 组 11 个任务；skip_specs，无规格变更 | 主执行者；依 vr-planning-and-task-breakdown | 已完成（用户确认，随本次提交） | `.viberigor/changes/desktop-ui-redesign/tasks.md` | 进入阶段 4 |
| S5-4 | 4. 开发 | tasks.md 11 个任务全部完成 | vr-incremental-implementation | 已完成 | 提交 5675e12、483dc5f、efe625d、0eb320b、800b4fb、d0ebfba；验证见 verification.md | 进入阶段 5 |
| S5-5 | 5. 回归与审查 | 规格一致性、六类验证、独立审查、QA | 独立子 agent 审查 | 已完成（用户确认进入审查） | 审查 1 条有效意见已修（ece18ad）；build 通过，139 通过、2 跳过；30 步走查与基准一致 | 进入阶段 6 |
| S5-6 | 6. 交付 | 无规格同步（skip_specs）；变更说明；回写 I-006、I-007；用户决定不推送不开 PR | vr-issue-capture | 已完成 | verification.md 的交付一节；issues.md 两条已回写 | 进入阶段 7 |
| S5-7 | 7. 沉淀与归档 | knowledge.md；需求目录归档 | vr-spec-archive | 已完成 | `.viberigor/changes/archive/2026-12-09-desktop-ui-redesign/` | 段 5 关闭 |

### 事件历史

- `2026-12-09` S5-1：向用户展示概览页三个方向的设计稿截图，用户选择 A 浅色清爽 + B 精致深色、跟随系统明暗，并同意 L2 范围与验收条件。写成 proposal.md。阶段 4 开始前须确认 `desktop-agent-detection` 的 4.3 走查已结束并提交（该任务刚改过 `public/ui.js`），此前本任务只写文档。

- `2026-12-09T05:41:13Z` S4-9 C5：5.1 全量回归通过（build；128 通过、2 跳过；CLI 基线 29 条无差异；特征测试未改；I-001 复现在），验收 1、2、3、5、6 通过，4 部分通过（自动化覆盖，缺人工点击证据），写入 verification.md。5.2：用户只答复“走查完成，可以的”，没有 5b 各页的逐项结果，因此不勾选 extract-shared-service 的 5.2，也不改其 verification.md。待用户确认并提交。
- `2026-12-09` S5-2：design.md 写成，等待用户确认。设计中发现现有模板的内联 `style` 属性与 CSP 冲突（阶段 4 实测确认），重做时全部改 class；设计稿的 `--muted` 对比度不足，已加深；不加设计稿里的“技能数”卡与页面副标题，避免新增数据与文案。工作区另有 Agent 识别任务的 `src/` 未提交改动，本任务未触碰。
- `2026-12-09` S5-2：用户确认设计。S5-3：tasks.md 写成。与设计预告相比顺序调整：走查脚本与改动前基准排在最前（必须在界面改动前采集），其后依次是主题外壳、概览初始化、技能 MCP 诊断、Harness、改后走查。Agent 识别任务已通知 `public/` 可用（a73d233）；阶段 4 开始前核对工作区里 `src/` 的未提交改动不涉及 `public/`。门禁自查：每个任务有 Files 与 Verify，依赖都在前，无循环，设计无未决问题。等待用户确认。

- `2026-12-09T06:08:59Z` S5：阶段 5 完成待确认。规格一致性：1 个 CRITICAL（任务 5.2）按用户决定移出本变更，2 个 WARNING 已修。独立审查 6 条意见全部核实属实并已修（ui.js 恢复控件、--agent 空值解析对齐、自定义名大小写、main.ts 闭包测试、根目录与大小写检测、重启中拒绝 setAgent），7 条存疑项按理由不处理，另记 I-007。回归：build 通过；139 通过、2 跳过；CLI 基线 29 条无差异；探针 9 个情形通过。未覆盖：界面点击交互无人工证据。未解决：疑 2（固定当前 Agent 需切走再切回）待用户决定。

- `2026-12-09T06:27:18Z` S6：规格同步完成（.viberigor/specs/desktop-agent-selection/spec.md，5 项需求、21 个场景；同步前按阶段 5 实际交付修订 delta 两处）；变更说明与交付一节写入 verification.md；I-005 标为已修复。推送、PR、合并、发布均未做，等用户当次同意；本地 main 领先 origin/main 33 个提交，含其他任务与界面重做会话的提交。待用户确认提交本阶段文档。

- `2026-12-09T06:37:56Z` S7：knowledge.md 写成（预防项 5 条，待用户审核后决定是否写进项目规则）；用户决定暂不推送，交付一节记为未做；变更已归档到 .viberigor/changes/archive/2026-12-09-desktop-agent-detection/。段 4 完成。待用户确认提交。

- `2026-12-09` 段 5（桌面端界面重做）阶段 5 至 7 完成：独立审查 1 条有效意见（`.field.wide` 被同特异性规则覆盖）已修并复测；I-006 与 I-007 已回写为已修复；knowledge.md 写成，预防项 4 条待用户审核后决定是否写进项目规则；用户决定不推送不开 PR，交付记为未做；变更已归档到 `.viberigor/changes/archive/2026-12-09-desktop-ui-redesign/`，证据脚本的仓库根层数已随归档加一层并复测通过。段 5 关闭。

- `2026-12-09` 经验沉淀：用户审核通过 desktop-ui-redesign 的 4 条预防项，写进 `.viberigor/rules/project.md` 的“验证”一节（界面改动的沙箱走查与比对行、4 条约束），manifest 重登记该文件哈希（改前哈希与登记值一致）。

## 执行段 6

- 类型：任务（需求梳理，不改代码）
- 目标与范围：梳理桌面端六页与 CLI 的作用、需求与缺陷；与用户逐条对齐 CLI 现状与设计；产出四个变更提案
- 关联需求或任务编号、需求目录：`.viberigor/changes/agent-adapter-sdk/`、`registry-foundation/`、`scene-model/`、`desktop-ui-v2/`
- 任务等级：L4（agent-adapter-sdk、scene-model）、L3（registry-foundation、desktop-ui-v2），依据见各 proposal.md
- 开始时间：2026-12-09

### 事件历史

- `2026-12-09` S6-1：沙箱走查六页（走查中发现：诊断页字段不匹配渲染空白；空名称创建 harness 写坏 config.toml 且界面静默卡死；添加不存在技能仍提示成功；MCP 重名提示已添加）。用户认为 CLI 与桌面端都与其设计不一致，要求先对齐设计，桌面端为 CLI 的可视化，形态为进程内 SDK。
- `2026-12-09` S6-1：与用户逐条对齐：概念模型（注册表、视图、场景 = 工作台）、命令行为（B1 至 B14）、cc-switch 对照（链接策略加 junction、技能生命周期、跨 Agent 总览；场景与项目级为本项目独有）、首版范围（Windows；Claude Code、Codex、CodeBuddy）。harness 与场景合并，场景含技能、MCP、模型档位、指令文件、知识库、环境变量，作用于全部检测到的 Agent，支持全局与项目范围。完整结论在四个提案的 source/ 与 proposal.md 里。
- `2026-12-09` S6-1：四个提案的 proposal.md 与 change.yaml 写成（未写 design、规格、任务）。依赖顺序：agent-adapter-sdk → registry-foundation 与 scene-model → desktop-ui-v2。已通知 I-006 会话功能范围将变（用户同意）。未提交，待用户确认提案；确认后各提案按阶段 2 起逐个推进。

- `2026-12-09` 段 5 交付补记：用户同意后推送分支 `feature/desktop-redesign`（43 个提交，含共享服务层、Agent 识别、界面重做三个依赖任务），PR 由用户在 GitHub 上创建，描述见会话笔记 `pr-description-desktop-redesign.md`；合并、发布未做。

- `2026-12-09` 段 5：用户确认 PR 已合并到 main；发布与发布后验证仍未做。段 5 全部关闭。

- `2026-12-09` S6-2（agent-adapter-sdk 阶段 2，方案）：design.md v2 写成，等待用户确认。过程：三份只读调研（Codex、Claude Code、CodeBuddy）已落到 `changes/agent-adapter-sdk/source/research-*.md`，证据缺口如实标注（Codex 官方站 403 只有镜像与摘要；CodeBuddy 由摘要工具读取；三个 Agent 在 Windows 上对 junction/symlink 技能条目的发现行为无法在沙箱验证）；L4 独立工程评审（子 agent，只提问题）15 条（必须解决 7、建议 5、存疑 3），全部核对后合并，处理对照见 design.md 末尾；评审原文在会话笔记目录 `review-agent-adapter-sdk-design.md`。设计的关键调整：本变更不改任何现有默认行为（链接 `auto` 与 junction 为可选能力，`claude-code`/`codex` 仍用 `contents`），未验证取值只作声明；备份对链接条目改为清单记录以免 `cpSync` 解引用 junction；`resolveDefaultAgent` 做成叶子模块。proposal.md 同步改 3 处（档位预设推迟到 scene-model、`auto` 可选且默认不变、验收 5）。待用户确认的取舍：保持 Codex 用 `~/.codex/skills`（D7）、`auto` 与 `dir` 的启用时机（Open Question 3）、档位预设归 scene-model、默认 Agent 兜底仍为 workbuddy。未提交、未推送、代码未改。

- `2026-12-10` S6-2（agent-adapter-sdk）：用户确认 design v2 的四个取舍（Codex 保持 `~/.codex/skills`；链接 `auto`/`dir` 启用另走验证门禁后的数据变更；档位预设归 scene-model；兜底仍 workbuddy，并同意 `@experimental` 分级）。阶段 3 写成：delta 规格三份（`specs/agent-adapters`、`specs/sdk-client`、`specs/view-linking`，均为新增能力）与 tasks.md（7 组 37 项，对应 C0 至 C6，每组末为检查点）；proposal 的能力清单同步（desktop-agent-selection 不再列为修改项，规格不变）。未提交、未推送、代码未改。待用户确认规格与任务后进入实现（C0 起，每检查点停下确认）。

- `2026-12-10` S6-3（agent-adapter-sdk C0 冻结基线）：任务 1.1 至 1.5 完成，只加脚本与测试，业务代码未改。基线 29 条在旧、新脚本下均与已提交基线一致，另加无参帮助（第 30 条）；三个 Agent 的补充基线 21 个文件连采两次稳定；新增 4 个特征测试文件共 31 个用例（profile 与路径快照、材料化与 harness 逐分支文本、检测等价）；`npm test` 170 通过、2 跳过（基数），build 通过。详见 verification.md。未提交、未推送。等待用户确认 C0 检查点后进入 C1。

- `2026-12-10` S6-4（agent-adapter-sdk C1 上下文与适配描述）：任务 2.1 至 2.7 完成，纯加法：适配描述类型与证据等级、三份内置描述加 4 个未验证条目、`toLegacyProfile` 派生 `profiles.ts`、`buildContext`、检测模块、`agents/resolve.ts` 叶子模块与改写后的边界测试。快照未更新即通过；30 条基线与 21 个补充基线与 C0 逐字节一致；探针 9/9；`npm test` 210 通过、2 跳过、0 失败。与设计的两处差异：叶子模块闭包放行整个 `adapters/*`（需要 load/detect），`AgentProfile` 等类型移到 `adapters/schema.ts`；新增 `vitest.config.ts` 放宽超时（冷启动偶发超时）。详见 verification.md。等待提交与用户确认后进入 C2。

- `2026-12-10` S6-5（agent-adapter-sdk C2 低层参数化）：任务 3.1 至 3.6 完成。七个低层模块改为显式路径，旧签名与常量集中到 `src/legacy/compat.ts`，入口与服务层只改了 import 来源。快照未更新即通过；双上下文隔离测试（验收 3）通过；30 条基线与 21 个补充基线与 C0 一致；探针 9/9；`npm test` 220 通过、2 跳过、0 失败。等待用户确认后进入 C3（服务层改接 ctx、补齐流程、建立 createClient）。

- `2026-12-10` S6-6（agent-adapter-sdk C3 服务层与 client）：任务 4.1 至 4.6 完成。服务层改接 AgentContext，init/list/why/doctor/store/harness 增删改/mcp list/设置搬入服务层，新增 `createClient`（稳定与实验分组、`agent.info()`）与静态守卫。30 条基线与 21 个补充基线与 C0 一致；探针 9/9；`npm test` 269 通过、2 跳过、0 失败。新增范围外问题 I-008（命令行 why 的来源配置显示未知）。等待用户确认后进入 C4（命令行渲染层、`--json`、默认 Agent 检测、桌面端改走 client）。

- `2026-12-10` S6-7（agent-adapter-sdk C4 入口切换）：任务 5.1 至 5.6 完成。命令行拆为 `cli/entry.ts` 与 `cli/render/*`，默认 Agent 按检测选择，所有命令支持 `--json`；桌面端 `dispatch` 改走 client；运行期代码不再引用兼容层与 `agent.ts`，静态守卫收紧。修复了 C3 引入的别名显示回归（基线未覆盖，已补测试）。30 条基线（无参帮助仅一句差异，已更新）与 21 个补充基线一致；探针 9/9；`npm test` 287 通过、2 跳过、0 失败。等待用户确认后进入 C5（链接能力）。

- `2026-12-10` S6-8（agent-adapter-sdk C5 链接能力）：任务 6.1 至 6.6 完成。新增 `link = auto`（junction 仅 win32）、原子复制、链接感知的备份与恢复、`client.links.status`；默认值与内置描述未变。真实 junction 检查在 Node 24 与 Electron 33 运行时各 6 项通过（删除不穿透目标）。30 条与 21 个补充基线一致；探针 9/9；`npm test` 315 通过、2 跳过、0 失败。等待用户确认后进入 C6（收尾）。

- `2026-12-10` S6-9（agent-adapter-sdk C6 收尾）：任务 7.1 至 7.6 完成。删除 `agent.ts`、`profiles.ts` 与兼容层，测试改用显式 home 的接口（路径契约与 profile 快照未改即通过）；`main.ts` 运行期确定 Agent；`package.json` 新增 `exports` 与类型声明；静态守卫限定进程全局的读取位置；README 补充 SDK、`--json`、`link = auto` 与默认 Agent。`npm test` 297 通过、2 跳过、0 失败；30 与 21 基线一致；探针 9/9；真实链接两运行时通过。全部任务完成，未推送；下一步待用户决定：推送与 PR、规格同步与归档。

- `2026-12-10` S6-10（agent-adapter-sdk 规格校验与修复）：`vr-spec-verify` 无 CRITICAL、5 WARNING、3 SUGGESTION；按用户决定全部修复：补自定义 Agent 同步与 CODEX_HOME 告警测试，`scene.remove` 对未订阅技能返回 `not-subscribed`，恢复按当前策略重建链接，链接状态用 lock 区分 `copy-stale` 与 `foreign`，设计 D1、D6 补齐。`npm test` 308 通过、2 跳过；基线一致；探针 9/9。未推送；下一步待用户决定：推送与 PR、规格同步与归档。

- `2026-12-11` S6-11（agent-adapter-sdk 阶段 6 交付）：三份增量规格同步为正式规格 `agent-adapters`、`sdk-client`、`view-linking`（新建，共 21 条需求）；变更说明写入 verification.md 的“交付”一节。分支已推送到 `feature/agent-adapter-sdk`，PR 待创建。留给阶段 7：`rules/project.md` 第 54 行与 `architecture.md` 的模块表仍描述已删除模块。

- `2026-12-11` S6-12（agent-adapter-sdk 合并）：PR #2 已由用户合并（合并提交 `308ccd3`），本地 main 已快进到 `origin/main`。待办：范围外问题 I-008 的去向由用户决定；阶段 7 归档，并更新 `rules/project.md` 第 54 行与 `architecture.md` 的模块表。

- `2026-12-11` S6-13：I-008 由用户决定暂缓（下一个任务的阶段 6 再问），条目的代码位置已改为当前的 `cli/render/registry.ts`。剩余：阶段 7 归档。

- `2026-12-11` S6-14（agent-adapter-sdk 阶段 7，沉淀与归档）：写 `knowledge.md`（基线先行、检查点提交、静态守卫、模拟文件系统要模拟效果、交付前对照阶段 6 顺序与 PR 模板等 7 条预防项）；决策记录新增 ADR-0006（进程内 SDK 与按实例的上下文）、ADR-0007（带证据等级的适配描述，取代 ADR-0001，ADR-0001 状态改为 Superseded）、ADR-0008（可选 `auto` 链接，默认不变）；`architecture.md` 的模块表、数据流、接口契约（新增 SDK 一节与 `--json`、退出码）、文件格式、测试策略与 ADR 列表按现状更新，`domain-model.md` 的“描述符”术语改为“适配描述”。`vr-spec-archive`：产物齐全，42 个任务全部完成，三份规格已同步，需求目录移到 `.viberigor/changes/archive/2026-12-11-agent-adapter-sdk/`。待用户审核：`rules/project.md` 第 54 行（Agent 差异的维护位置）与第 55 行（流程两处各一份）已过时，修订稿已提交审核，未写入。段 6 的 agent-adapter-sdk 部分关闭。

- `2026-12-11` S6-15：用户审核通过，`rules/project.md` 第 54、55 行按修订稿改为“Agent 差异只在适配描述里维护”与“入口只经 SDK 调用业务”；验证方式 `npx vitest run test/static-guards.test.ts` 9 项通过。阻塞项 (1) 解除。

- `2026-12-11` S6-16：用户同意，`rules/project.md` 验证表中“入口行为”一行改为覆盖 `src/cli/`、`src/sdk/`、`src/service/`、`src/electron/`，验证命令加入 `capture-agents.sh` 比对与 `static-guards.test.ts`。

- `2026-12-11` S6-17（registry-foundation 阶段 1 复核）：提案写于 agent-adapter-sdk 之前，对照现状修订：影响范围改为 `src/cli/`、`sdk/client.ts`、`service/`、`linking/backup.ts`、`electron/api.ts`；验收 8 写明 30 条与 21 个基线、BREAKING 命令的基线重新冻结。用户确认四项取舍：桌面端 IPC 名称与结构不变；`uninstall` 单版本可省略版本号；`restore` 先覆盖视图、MCP、模型与卸载备份，指令区块由 scene-model 接入；`update` 支持 GitHub 与本地路径。待用户确认修订后的提案，再进入阶段 2。

- `2026-12-11` S6-18（registry-foundation 阶段 2，方案）：design.md v2 写成。独立工程评审（子代理，只提问题）17 条（必须解决 9、建议 5、存疑 3），关键几条核对代码属实后全部合并，处理对照见 design.md 末尾 Review Resolution。待用户确认：新增运行时依赖 fflate（D3）、I-003 的备份语义方案 A 或 B（D9）、harness.lock 增加可选摘要字段（D13）、新 why 是否一并解决 I-008（D11）。未提交。

- `2026-12-11` S6-18 续：用户确认 design v2 的四项取舍：新增依赖 fflate（D3）；I-003 采用方案 A（D9）；harness.lock 增加可选字段 mcp_digest、model_digest（D13）；新 why 一并解决 I-008（D11）。proposal.md 同步修订（Modified Capabilities 改为 sdk-client、验收 8 的例外、依赖、harness.lock 可选字段、I-008）；issues.md 的 I-003 补充修复语义、I-008 状态改为纳入本变更。待用户确认整体方案后进入阶段 3。

- `2026-12-11` S6-19（registry-foundation 阶段 3，规格与任务）：用户确认 design v2 后写增量规格：新能力 `skill-lifecycle`（20 条需求）、`skill-inventory`（9）、`health-check`（8）、`backup-restore`（8），以及 `sdk-client` 的 MODIFIED（“公开表面分稳定与实验两级”加入 `backups` 分组；“现有命令行输出不变”列出本变更的例外）。tasks.md 40 个任务，按 C0–C6 分组加集成检查，每组以检查点核对收尾；格式与依赖顺序脚本核对通过。proposal.md 的“需保留的现有行为”补写哪些需求是对现状的补记；design.md 的第二个未决问题已定（每个技能版本一条来源记录），移入 D2；issues.md 新增 I-009（`getSkill` 按字符串比较版本）。待用户确认后进入阶段 4。

- `2026-12-11` S6-20（registry-foundation 阶段 4，C0）：用户确认阶段 3，规格与任务提交为 `81b3a6f`（任务起点）。建立 verification.md。完成 1.1 旧输出特征测试与夹具（`9bd2102`）、1.2 I-001 与 I-003 现状复现（`663e574`；另确认切换 harness 后锁的 `harness` 与 `model` 不更新、锁里不写 `scene`）、1.3 新增 `fflate ~0.8.4` 并改规则第 44 行（`ee8a640`）、1.4 本地 HTTP 服务与 ZIP 夹具（`7fef623`）。`npm test` 355 通过、2 跳过；两组基线 `diff -r` 为空。停在 C0 检查点等待确认。

- `2026-12-11` S6-21（registry-foundation 阶段 4，C1）：用户确认 C0。完成 2.1 树哈希（`0c2aa71`）、2.2 注册表扫描跳过点开头的名字（`b6142d8`）、2.3 来源索引与写锁（`b5fcd78`）、2.4 ZIP 安全解压（`6795741`）、2.5 本地来源取用（`3b966f2`）、2.6 安装事务（`f50e802`）、2.7 `mergeLock` 修复并重新冻结基线第 24 条（`0f98431`）、2.8 `harness.lock` 摘要字段（`2d0ebe1`）。`npm test` 452 通过、2 跳过；基线除第 24 条外逐字节一致。新模块尚未接入命令行。停在 C1 检查点等待确认。

- `2026-12-11` S6-22（registry-foundation 阶段 4，C2）：用户确认 C1。完成 3.1 `install` 的本地与 ZIP 来源（`10e5784`）、3.2 `import` 与只做引导的 `init`（`916f8da`）、3.3 共用注册表的 Agent 汇总（`f360da6`）、3.4 `uninstall`（`28f7577`）。`npm test` 499 通过、2 跳过；基线重新冻结第 30 条，新增 3 个 `*-08-init.txt`，其余逐字节一致；桌面端特征测试未修改即通过。停在 C2 检查点等待确认。

- `2026-12-11` S6-23（registry-foundation 阶段 4，C3）：用户确认 C2，并确认 `registry.install`、`registry.update` 改为异步。完成 4.1 GitHub 下载端点核实（`659bb56`，改用有文档的 zipball 接口）、4.2 远程来源解析与下载（`4e3b2d7`）、4.3 `install` 支持 GitHub 与 ZIP 地址（`3856c5d`）、4.4 与 4.5 `update` 的检查与执行（`70503eb`）。`npm test` 535 通过、2 跳过；基线重新冻结第 30 条，其余逐字节一致。没有访问真实的 GitHub。停在 C3 检查点等待确认。

- `2026-12-11` S6-24（registry-foundation 阶段 4，C4）：用户确认 C3。完成 5.1 孤立版本只读（`b6fe770`，`store orphans`、`list --orphans`，`store prune` 为旧名）、5.2 以注册表为主的 `list` 与 `list --effective`（`afca140`）、5.3 重做 `why`（`aa0d0c4`，一并解决 I-008）。`npm test` 564 通过、2 跳过；重新冻结 10 个基线文件，其余逐字节一致；桌面端特征测试未修改即通过。停在 C4 检查点等待确认。

- `2026-12-11` S6-25（registry-foundation 阶段 4，C5）：用户确认 C4。完成 6.1 与 6.2 健康检查 `doctor.check()` 和命令行 `doctor`（`2f1c73d`）、6.3 `doctor --fix`（`966fd74`）。`npm test` 591 通过、2 跳过；重新冻结第 09、30 条，其余逐字节一致；`real-links.windows` 未被跳过。“备份出现在 restore 列表中”留到 C6 核对。停在 C5 检查点等待确认。

- `2026-12-11` S6-26（registry-foundation 阶段 4，C6）：用户确认 C5。完成 7.1 备份扫描与 ID（`c4fce98`）、7.2 统一的 `restore`（`e5c7384`，并补上 C5 遗留的“doctor --fix 的备份出现在 restore 列表中”）、7.3 每个目标保留 20 份（`c36a563`）、7.4 修复 I-001（`6a9a474`）、7.5 新命令的 `--json` 与 Windows 真实占用测试（`b28e04b`）、7.6 README 与帮助定稿（`601527f`）。`npm test` 625 通过、2 跳过；重新冻结 5 个基线文件，其余逐字节一致；两组 Windows 真实测试未被跳过。停在 C6 检查点等待确认。

- `2026-12-11` S6-27（registry-foundation 阶段 4，第 8 组）：用户确认 C6。8.1 沙箱走查脚本 `evidence/walkthrough.mjs`（`66c45a7`）：构建产物在子进程里跑完 10 步、44 条断言，真实目录 22 处监视位置每步都未变。8.2 验收表 10 条逐条写明证据，均通过；`store`、`list --orphans` 的实现不引用删除函数；桌面端特征测试本变更未修改。阶段 4 的任务全部完成，停下等待确认后进入阶段 5。

- `2026-12-11` S6-28（registry-foundation 阶段 5）：用户确认第 8 组。规格一致性：无 CRITICAL，修复 install 遇到损坏索引不抛错、备份 `dir` 的反斜杠与盘符跳出注册表（`1e9fa22`）。代码审查：无 Critical；修复 ZIP 无 UTF-8 标志的中文文件名被拒、Windows 上暂存清理抛错把成功报成失败、update 新版本目录被占用时误报（`18116be`）。`npm test` 636 通过、2 跳过；基线逐字节一致；走查通过；QA 29 条命令。范围外问题 I-010、I-011。三项未解决事项待用户决定。

- `2026-12-11` S6-29（registry-foundation 阶段 5 追加）：用户决定：预览只在 `--apply` 时清理暂存残留；内容相同的 install 补写来源记录；基线自动重放记为后续。已改规格（skill-lifecycle 两处要求与三个场景）、design D5，tasks 追加 9.1、9.2。9.1 完成（`e661964`，639 通过、2 跳过，基线无差异）。9.2 未开始：用量上限，中断于此。

- `2026-12-12` S6-30（registry-foundation 阶段 5 追加）：完成 9.2，内容相同的 install 在索引里没有同一来源的记录时补写本次来源（`commitInstall` 返回 `recorded`，输出“来源记录改为本次来源”）。`npm test` 641 通过、2 跳过；基线无差异；走查通过。本机测试 IO 偏慢（无关测试文件也要 1 分钟），不影响结果。阶段 5 结束，停下等待确认。

- `2026-12-12` S6-31（registry-foundation 阶段 6，交付）：用户确认阶段 5。规格同步：新建 `skill-lifecycle`（20 条）、`skill-inventory`（9）、`health-check`（8）、`backup-restore`（8）四份正式规格，`sdk-client` 两条 MODIFIED 合并；同步前发现 `backup-restore` 关于 `harness.lock` 字段的措辞与实现（D9 补充）不符，增量与正式规格同改为与实现一致，行为不变。`verification.md` 的“交付”一节写入规格同步、变更说明（改了什么、BREAKING、升级注意）；issues.md 的 I-003 状态改为已修复待关闭。tasks.md 42 项全部完成。待用户决定：推送与开 PR（上一个变更用的是远程分支 `feature/agent-adapter-sdk`）；I-010、I-011 是否提交。

- `2026-12-12` S6-32（registry-foundation 阶段 6，交付）：用户同意后推送到远程分支 `feature/registry-foundation`；本机没有 `gh`、内置浏览器未登录 GitHub、Claude in Chrome 未连接，PR 由用户在网页上创建：Jin-sjh/skill-registry#3，用户已合并（合并提交 `854136b`），本地 main 已快进到 `origin/main`。发布未做（无发布流程要求）。issues.md 的 I-001、I-003、I-008 关闭。I-010、I-011 用户决定暂缓。阶段 6 结束，下一步阶段 7 沉淀与归档。

- `2026-12-12` S6-33（registry-foundation 阶段 7，沉淀与归档）：写 `knowledge.md`（ZIP 文件名编码、Windows 占用要用 PowerShell 以不共享删除方式模拟、成功后的清理不得改写结果、预览零写入与“命令开始时清理”的冲突、design 补充要同步回规格、提前确认开 PR 的渠道等预防项）；决策记录新增 ADR-0009（来源索引与安装事务）、ADR-0010（备份按位置扫描、每个目标保留 20 份、`harness.lock` 合并语义）；`architecture.md` 的技术栈、模块表、数据流、命令行与 SDK 契约、文件格式、测试策略与 ADR 列表按现状更新，`domain-model.md` 新增来源、来源记录、孤立版本、健康检查，更新备份、恢复、哈希；`.viberigor/README.md` 的问题清单说明改为不写死编号。`vr-spec-archive`：产物齐全，42 个任务全部完成，五份规格已同步，需求目录移到 `.viberigor/changes/archive/2026-12-12-registry-foundation/`；走查脚本按新位置修正仓库根目录的相对层级，归档后重跑通过。规则修订建议 4 条已提交用户审核，未写入（删去“已知的现状”里已修复的 I-001；架构约束补注册表写入与来源索引；验证表补注册表与备份的走查行；补 Windows 占用测试的做法）。段 6 的 registry-foundation 部分关闭。

- `2026-12-12` S6-34：用户审核通过 4 条规则修订，写入 `rules/project.md`：“已知的现状”删去已修复的 I-001；架构约束新增“注册表写入走事务”（ADR-0009）；验证表新增注册表与备份改动的沙箱走查行；验证说明新增 Windows 占用测试用 PowerShell 持有文件。阻塞项 (0) 解除。

- `2026-12-12` S6-35（scene-model 阶段 1 复核）：提案写于 agent-adapter-sdk 之前，对照现状重写。用户确认四项取舍：指令文件、知识库、环境变量拆为后续变更 `scene-facets`；只有 `use` 默认收窄，`sync`、`add`、`remove` 仍默认不 prune；取消“空订阅 = 全部技能”，迁移时展开为当时注册表的全部技能名；跨 Agent 迁移时同名场景内容相同则合并、不同则记为该 Agent 的覆盖。按现状修订：影响范围改为现有模块（`src/profiles.ts` 已不存在，入口在 `src/cli/`）；Modified Capabilities 由“无”改为 `skill-inventory`、`skill-lifecycle`、`backup-restore`、`health-check`、`sdk-client`、`agent-adapters`；新增能力 `scene-facets` 换为 `model-tiers`；纳入 I-009；补 Codex 的 TOML MCP 投影（agent-adapter-sdk 只声明）；验收改为 12 条（新增“sync/add/remove 不 prune”回归、已有命令在新模型下结论不变、基线与 IPC）。待用户确认修订后的提案，再进入阶段 2。
- `2026-12-13` S6-36（scene-model 阶段 2，方案）：design.md v1 写成后做 L4 独立工程评审（子 agent，只提问题）20 条（必须解决 13、建议 6、存疑 1），抽查代码核实属实后全部处理，写成 v2，处理对照见 design.md 的 Review Resolution；评审原文在会话笔记目录 `review-scene-model-design.md`。用户确认四项取舍：项目视图未固定照旧、固定才含场景技能；`use` 切到没有 MCP 的场景时受管 MCP 跟随收窄、模型不动；检测到但未配置的 Agent 纳入多 Agent `use`，默认收窄只删 `.skills.lock` 记录过的条目；桌面端 IPC 保留隐式建场景，`api-harness-characterization` 按新模型改并写明原因。v2 的关键调整：迁移不改 `active_scene`、不改已有场景名，MCP 增加 `server_name` 保持投影键，写入用迁移日志加 `.pending` 提交点、可增量、崩溃自动复原，先在内存校验后落盘，给出触发迁移的命令表与 `SKILLS_NO_MIGRATE`；`harness.lock` 改为按目标文件分条（schema 2），Codex 同一文件一次读改写；不接管手写的 MCP 条目；TOML 编辑器加文本级逐字节校验。proposal.md 的修订列在 design 末尾，待设计确认后改。未推送、代码未改。
- `2026-12-13` S6-37（scene-model 阶段 3）：用户确认 design v2。proposal.md 按 design 的“提案修订”改（多 Agent 的 `sync`、`use` 投影 MCP 与空面规则、收窄只删本工具物化的条目、`migrate` 命令、`import` 加入 `general`、`harness.lock` 按目标文件、验收 1/2/5/11 改写、IPC 保留隐式建场景）。delta 规格 10 份：新增 `scene-management`、`scene-activation`、`model-tiers`、`mcp-library`；修改 `skill-inventory`、`skill-lifecycle`、`backup-restore`、`health-check`、`sdk-client`、`agent-adapters`（MODIFIED 块均从正式规格整块复制后修改，脚本核对标题都在正式规格中、每个需求都有 WHEN/THEN 场景）。写规格时补充了一条设计：删除仍是某 Agent 当前场景或已登记项目固定的场景时拒绝，`scene rename` 同时改写已登记项目的键（design D2 已补）。tasks.md 8 组 40 项，对应 C0 至 C6 与集成检查，脚本核对每项有 Files、Steps、Verify，依赖都在前面。未推送、代码未改。
- `2026-12-13` S6-38（scene-model 阶段 4，C0）：用户确认规格与任务。建 verification.md（起点 `8f4a285`）。完成 1.1 多 Agent 旧配置夹具（改为 `test/fixtures/scene-legacy/build.ts` 代码构造，12 个夹具）、1.2 旧行为快照（12 份）、1.3 `legacy-output` 补入将改变的基线条目（37 条通过）、1.4 桌面端待改断言清单。全量 `npx vitest run` 692 passed、2 skipped，构建通过。观察：`active-missing` 夹具中旧代码的生效集合（全部技能）与 `store orphans`（列出 beta、gamma）不一致，迁移后孤立结论会变，记入 verification.md 待 7.1 写明。未改 `src/`。
- `2026-12-13` S6-39（scene-model 阶段 4，C1）：用户确认 C0。完成 2.1–2.8：`scenes/toml.ts` 统一转义（I-002），`saveConfig`、`saveProjectConfig` 改用它且普通名字输出逐字节不变；`getSkill` 按语义版本（I-009）；共享场景文件读写与 `workbench.lock`（写锁抽为 `src/fslock.ts`，来源索引共用）；Agent 配置 schema 2 与统一加载入口，现有读取经 `context.readConfig` 改走入口；`harness.lock` schema 2 按目标文件分条，旧读取方经 `legacyHarnessLock` 字段不变；`scenes/effective.ts` 新模型解析（空订阅不选中、固定与未固定项目规则）。为保持 `store orphans` 只读的静态守卫，场景模块按读写拆分（`workbench.ts`、`agent-config.ts` 只读）。按新模型改的既有断言两处（`harness-digest` 的 schema、`health-check` 的锁读取方式），原因写在测试与 verification.md。2.4、2.5、2.7、2.8 的测试与实现同时或之后写成，未先见失败，已如实记录。全量 763 passed、2 skipped；基线无差异；走查通过。已本地提交，未推送。C1 结束，停下等待确认。
- `2026-12-13` S6-40（scene-model 阶段 4，C2）：用户确认 C1。完成 3.1–3.5：迁移计算与读取（只读的 `scenes/migrate.ts`）、核对（12 个夹具迁移后与旧行为快照一致，改坏的计划被阻塞）、写入与提交点和崩溃恢复（`scenes/migrate-apply.ts`，逐次注入失败与子进程中止均逐字节复原；提交后日志改名为迁移记录）、触发表与入口（`service/migration.ts`；现有命令在 C3–C6 改用新模型时逐个接入，原因见 verification.md）、`migrate` 命令与 `--rollback`（SDK 新增 `migrate` 分组）。附带改动：`fslock` 记录持有者，本机持有进程已不存在时立即接管，释放锁带重试。全量 862 passed、2 skipped；`out-agents/` 无差异，`out/` 只有第 30 条帮助多一行 `migrate`（基线未改，待用户决定是否重新冻结）；走查通过。全量中出现过一次 `registry-sources` 并发测试的偶发失败，未复现，已记录推测原因与处理。已本地提交，未推送。C2 结束，停下等待确认。
- `2026-12-13` S6-41（scene-model 阶段 4，C3）：用户确认重新冻结基线第 30 条并进入 C3。开始时发现自动迁移会让尚未改写的旧路径（harness、mcp add、桌面端建场景）在 schema 2 上失败，用户选择自动迁移推迟到 C6 打开（新增任务 7.8，design 与 tasks 已记）。完成 4.1–4.6：`scene` 命令族、多 Agent 作用对象（`createWorkbench`）、按锁收窄、新模型的 `use`/`sync`（含 MCP 投影、未固定项目提示）、`--scope project`/`--unpin` 与 SDK `projects` 分组、`add`/`remove` 校验与覆盖提示；schema 2 配置改用新解析语义（空订阅为空、项目固定）。4.1 的测试晚于实现，未见过失败（已在 verification.md 说明）。验证：tsc、build 通过；全量 927 passed、2 skipped、1 条负载超时（单独重跑通过）；两份基线无差异；走查 10/10。本地提交，未推送。
- `2026-12-14` S6-42（scene-model 阶段 4，C4）：用户确认 C3。完成 5.1–5.6：按目标文件一次读改写的投影（`projection/target.ts`、JSON 写入器，同名手写条目跳过、`use --adopt` 接管）；MCP 定义库移入共享文件（`server_name`、`mcp edit`、可重复 `--env`、`mcp remove` 引用检查与 `--force`）；Codex TOML 区段编辑器（两层校验，未触发停止条件）与 Codex 接入（适配描述 `writer: 'toml'`、`codex-toml`，旧 harness 投影不写 TOML）；模型档位与预设；备份按路径去重、摘要按目标且支持 TOML、迁移状态检查。`doctor` 的“未迁移”警告推迟到 7.8（基线不变）。验证：tsc、build；全量 996 passed、2 skipped；两份基线无差异；走查 10/10。本地提交，未推送。
- `2026-12-14` S6-43（scene-model 阶段 4，C5）：用户确认 C4。完成 6.1–6.3：`scene capture`（视图锁的技能、未入库提示、MCP 并入定义库、反推档位与 `needs-model-choice`、`--model-tier`/`--keep-model`）；`scene export`（`skills-scene/1`、来源、env/headers 清空、疑似密钥替换与 `--allow-secrets`）；`scene import`（预览、格式校验、`--as`、缺失技能提示不安装、MCP 复用或 `@import` 改名并保留投影键、补填提示、往返一致）。验证：tsc、build；全量 1016 passed、2 skipped；两份基线无差异；走查 10/10。本地提交，未推送。
- `2026-12-14` S6-44（scene-model 阶段 4，C6）：用户确认 C5。完成 7.1–7.8：已有命令改读新模型（why、orphans、uninstall、import 加入 general、install 只提示）；`config get/set`、`agent list/set-path`；`harness` 过期别名（新文件 `service/harness-scene.ts`）；桌面端 IPC 适配（不加 `migration` 字段，偏离任务步骤以保证 `api-characterization` 不改即通过）；SDK 分级标注；打开自动迁移（读命令提示、`doctor` 待迁移警告，内部测试开关 `SKILLS_LEGACY_WRITES`）；新基线 `capture-v2.sh`/`capture-agents-v2.sh` 冻结，旧基线退役，差异表对应到 BREAKING 项；文档（README 第 1、2、5–17 节，architecture、domain-model，ADR-0011、ADR-0012，ADR-0003 被取代）。顺带修正：投影动作 code、`init` 报“已存在”、未配置 Agent 的 scene-ambiguous、D12 activeHarness、doctor 检出被旧版本改写的配置（设计风险表承诺但无任务）、`scene rename` 提示指向不存在的命令、`mcp add` 用法文字。验证：tsc、build；全量 1067 passed、2 failed（负载超时，单独重跑通过）、2 skipped；两份 v2 基线无差异；归档走查 8/10（两步按旧的“空订阅 = 全部”写成，补订阅后 10/10，待用户决定是否改脚本）。本地提交，未推送。
- `2026-12-14` S6-45（scene-model 阶段 4，C7）：用户确认 C6。完成 8.1：`evidence/walkthrough-scene.mjs` 沙箱走查 10/10（未迁移只读零写入、失败的 use 不迁移、迁移预览与应用、多 Agent use 含 JSON 与 TOML 投影及三种模型形状、项目固定、capture、export/import 往返、restore Codex、迁移中途终止后自动复原、rollback 逐字节复原），真实目录未变。全量 1069 passed、0 failed、2 skipped；tsc 通过。tasks.md 全部勾选。本地提交，未推送。待用户确认后进入阶段 5。

- `2026-12-14` S6-46（scene-model 阶段 5）：规格一致性 W3、W6 已修，W2/W4/W5/W7 记为已知偏离；审查 important 1–6 全部修复并有测试；全量 88 个文件 1082 passed；两份 v2 基线无差异；走查 10/10。verification.md 的回归、QA、验收条件（12 条）、未覆盖范围已填。提交 baf3369、dfd1870、8f46f19，均未推送。
- `2026-12-14` S6-47（scene-model 阶段 6）：10 个能力的增量规格合并进 `.viberigor/specs/`（新增 4 个能力、合并 6 个），自检通过；W7 措辞写入规格，W2、W4 记入 design 实现备注；变更说明写入 verification.md“交付”。推送、PR、合并、发布未做，等用户同意。issues.md 另有待提交条目，在推送与 PR 之后逐条询问。
- `2026-12-14` S6-48（scene-model 阶段 6）：PR https://github.com/Jin-sjh/skill-registry/pull/4 已由用户合并（58bd15c）。verification.md“交付”已回写。本地 main 已快进到 origin/main。
- `2026-12-14` S6-49（scene-model 阶段 7）：写入 knowledge.md；归档前核对 41 个任务全部完成、10 个增量规格已全部在正式规格中；需求目录归档到 `.viberigor/changes/archive/2026-12-14-scene-model/`。knowledge.md 里‘预防’一节的项目级规则建议待用户审核，未写入规则。
- `2026-12-14` S7-1（desktop-ui-v2 阶段 1，L3）：用户确认三点取舍——三个未交付的配置面（指令文件、知识库、环境变量）界面不显示；场景切换作用于全部检测到的 Agent；项目列表只用已登记的，界面可添加与移除。已据此修订 proposal.md。
- `2026-12-14` S7-2（desktop-ui-v2 阶段 2，L3）：用户确认阶段 1。写 design.md：IPC 薄封装按页面分组、页面拆 ES 模块、预览走 SDK dryRun、范围条为会话态、保留记住选择文件但去掉 setAgent 重启、迁移提示字段、6 个检查点 C0–C5。引用 desktop-agent-detection 与 desktop-ui-redesign 的 knowledge。
- `2026-12-14` S7-3（desktop-ui-v2 阶段 3，L3）：用户确认阶段 2。写增量规格 desktop-workbench、desktop-scene-editor、desktop-library-health（新增）与 desktop-agent-selection（删除“在界面中选择并记住 Agent”“概览页的 Agent 区块”两条）；tasks.md 共 6 组 24 个任务，对应检查点 C0–C5。desktop-agent-selection 的 Purpose 仍写“允许用户在界面选择、记住”，阶段 6 同步时直接改主规格。
- `2026-12-14` S7-4（desktop-ui-v2 阶段 4，C0）：用户确认阶段 3。api.ts 重写为薄封装（约 43 个按页面分组的新方法，旧方法名整体移除），dispatch 改异步；main.ts 去重启、加 pickDirectory；界面骨架（core.js、路由、范围条、错误条、确认对话框、六页占位）；删除 3 个旧特征测试并写明原因；新增 api-desktop-v2 测试与 public/ 静态守卫；走查脚本骨架 evidence/walkthrough-ui-v2.mjs。1.1 的测试晚于实现，已在 verification.md 记为流程偏离并做变异补救。全量 86 个文件 1051 passed。起点提交 2d4d15a。