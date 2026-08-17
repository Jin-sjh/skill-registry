# RFC: harness 快速切换设计（scene 的完整环境预设扩展）

- 状态：Decision（已定稿，2026-08-17 完成全部决策并落地 P0/P1）
- 日期：2026-08-17
- 作者：jinhsun
- 关联：README 第 15 节（harness 快速切换）、第 5/6 节（scene 配置与 use 指令）、docs/RFC-multi-agent-extension.md（agent profile 与跨工具视图）

---

## 1. 背景与目标

skill-registry-cli 目前以「一份真源 registry + 全局/项目两层 view + 统一 scene」管理技能集合：scene 决定两层视图暴露哪些技能，`skills use <scene>` 统一切换并重建视图。这是**只覆盖 skills 单维度的场景**。

用户的实际工作上下文远不止技能：一次「进入某个工作模式」同时意味着——启用哪套 MCP servers、当前会话用哪个 LLM 模型，甚至更细的（system prompt、rules 引用、环境变量）。当前这些内容散落在各工具自己的配置文件里（`.mcp.json`、`models.json`、`settings.json`），与 scene 割裂：切 scene 只切技能，MCP 和模型要手动去 IDE 里逐个改。

本 RFC 目标：设计一个 **harness** 抽象，延续 scene 概念，把「skills 订阅 + MCP servers + LLM 模型」打包成一个可预设、可一键切换的完整环境，并论证其落地可行性。

---

## 2. 概念定位：scene 与 harness 的分工

### 2.1 什么是 harness

Agent 生态中的共识定义：**Agent = LLM + Harness**。Harness 是包裹 LLM 的整套运行环境——工具调用、文件读写、命令执行、上下文维护等一切把「模型」变成「能交付任务的 Agent」的周边设施。Claude Code、CodeBuddy 本身即可视为 harness。

对本工具而言，harness 是**比 scene 更高一层的环境预设**：

| 维度 | scene（现状） | harness（新增） |
|---|---|---|
| 承载内容 | 技能订阅（global/project 两组） | scene 引用 + MCP server 集合 + LLM 模型 + 预留扩展位 |
| 作用对象 | 技能视图（两层 view） | 技能视图 + 各 agent 的 MCP 配置 + 模型配置 |
| 切换粒度 | 只换技能集 | 一次切换整套工作环境 |
| 变更影响 | 现有命令不变 | 新增 harness 子命令，scene 完全向后兼容 |

### 2.2 关键决策：harness 复用 scene，而非替代

**决策 A：harness 引用 scene 作为其 skills 来源，不内嵌技能列表。**

理由：

1. **职责单一**：scene = 技能订阅，harness = 环境预设；两者解耦后可以任意组合（同一个技能集配不同 MCP/模型 = 多个 harness；不同技能集复用同一套 MCP = 多个 harness 引用不同 scene）。
2. **向后兼容**：现有 `scenes.*` 配置、`use/add/remove` 行为完全不动，用户存量配置零迁移。
3. **心智模型清晰**：`skills harness use code` = 切到 `code` 环境 = 切 scene（技能）+ 写 MCP 配置 + 写模型配置。

---

## 3. 外部事实：可行性依据（2026-08-17 调研）

### 3.1 MCP 配置：全部主流工具支持文件级配置 + CLI 改写

| 工具 | 项目级路径 | 用户/全局级路径 | 格式要点 | 外部改写 |
|---|---|---|---|---|
| CodeBuddy | `<proj>/.mcp.json` | `~/.codebuddy/.mcp.json` | 顶层 `mcpServers`：`type/command/args/env/description`，远程用 `url/headers` | `codebuddy mcp add --scope project`、`--mcp-config <file>`、`--strict-mcp-config`（完全隔离文件型配置） |
| Claude Code | `<proj>/.mcp.json` | `~/.claude.json`（`mcpServers` 字段） | 同 `mcpServers` 结构 | `claude mcp add / add-json --scope user\|local` |
| Cursor | `<proj>/.cursor/mcp.json` | `~/.cursor/mcp.json` | 同结构，支持 `${env:X}` 插值 | extension API（文件改写即可） |
| Copilot | `<proj>/.mcp.json`、`.github/mcp.json` | - | 同结构 | 文件改写 |

**结论：MCP 是 harness 落地性最强的一维**。统一做法 = 把 harness 里启用的 MCP server 定义投影（materialize）成目标 agent 的 `.mcp.json`，完全复用现有「备份 → 重建 → prune」的视图管理心智。

### 3.2 LLM 模型：CLI/CLI 类工具可外部控制，IDE 类工具受限

| 工具 | 外部控制方式 | 结论 |
|---|---|---|
| CodeBuddy | 用户级 `~/.codebuddy/models.json`、项目级 `<proj>/.codebuddy/models.json`（`models` 数组 + `availableModels` 过滤下拉，1 秒防抖热重载）；CLI `--model`、`--settings '{"model":...}'` | **可外部控制，支持项目级隔离** |
| Claude Code | settings.json 五级优先级（用户 → 项目 → 本地 → CLI → 管理策略）中的 `model` 字段；CLI `--model`；环境变量 `ANTHROPIC_MODEL` | **可外部控制**，模型是单值覆盖字段 |
| Codex | `config.toml` 的 `model` 字段 + CLI 一次性覆盖 | 可外部控制 |
| Cursor / Copilot | 未找到可靠的配置文件 model 字段证据，模型主要通过 IDE UI 选择 | **受限，只能提示手动选择** |

**结论：模型可纳入 harness，但按 agent 分档**——CodeBuddy / Claude Code 直接投影写入配置；Cursor / Copilot 明示降级为「写入一个待办提示 + 期望模型名」，由用户在 UI 手动选择（呼应本项目既有「明示降级」工程原则）。

---

## 4. 设计方案

### 4.1 配置模型

在全局 `~/.config/skills/config.toml` 中新增 harness 区块，并新增 MCP server 定义存储（集中定义、跨 harness 复用，呼应 Claude 的 `enabledMcpjsonServers` 模式）：

```toml
active_scene = "work"
active_harness = "code"
mode = "lenient"
link = "symlink"
share_registry = true

# ---- 既有 scenes 完全不变 ----
[scenes.work]
global = ["frontend-dev", "code-review"]

# ---- 新增：MCP server 定义库（集中，可跨 harness 复用）----
[[mcp]]
name = "search"
type = "stdio"
command = "npx"
args = ["-y", "@modelcontextprotocol/server-search"]
env = { API_KEY = "${env:API_KEY}" }

[[mcp]]
name = "db"
type = "remote"
url = "https://mcp.example.com/db"
headers = { Authorization = "Bearer ${env:DB_TOKEN}" }

# ---- 新增：harness 环境预设 ----
[harness.code]
scene = "work"                       # 复用 scene 的技能订阅
mcp = ["search", "db"]               # 引用 mcp 定义库中的名字
model = "gpt-5"                      # 期望模型（按 agent 能力投影）

[harness.nocode]
scene = "research"
mcp = ["search"]
model = "claude-sonnet-4"
```

要点：

1. **MCP 定义与「启用」分离**：`[[mcp]]` 是注册表（含完整 command/args/env），`harness.<name>.mcp` 只是启用列表——与 scene 订阅技能、registry 存正文的范式完全同构。
2. **模型是单值字段**：投影到各 agent 时按能力分档（3.2 节）。
3. **预留扩展位**：harness 表结构为开放 TOML，后续可加 `rules`、`env`、`system_prompt` 等字段，不破坏既有解析（`[k: string]: unknown` 兼容）。
4. **active_harness**：全局唯一当前 harness，切换即写此字段（与 `active_scene` 并列）。

### 4.2 指令设计

```bash
skills harness list                          # 列出全部 harness + 当前激活项
skills harness use <name> [--agent X]        # 核心：切 harness = 切 scene + 投影 MCP + 投影模型
skills harness add <name> [--scene <s>]      # 新建 harness（空 mcp/model，绑定 scene）
skills harness remove <name>                 # 删除 harness（不动 MCP 定义库、不动 scene）
skills harness set-model <name> <model>      # 改模型
skills harness set <name> --scene <s>        # 改绑定的 scene
skills harness add-mcp <name> --mcp <m>      # 把 MCP 加入 harness 启用列表
skills harness remove-mcp <name> --mcp <m>   # 从启用列表移除
skills mcp add <name> --type stdio --command npx --args ...   # 注册 MCP 定义
skills mcp list                              # 列出 MCP 定义库
skills mcp remove <name>                     # 删除 MCP 定义
```

`harness use` 执行顺序（延续 `use` 的「预览 → 备份 → 重建」心智）：

1. 解析 harness → 得到 scene + mcp 启用列表 + model；
2. 若绑定 scene 存在则写 `active_scene`（切技能，沿用现有 sync，prune=false 语义不变）；
3. **投影 MCP**：按 `--agent`（默认当前 agent）把启用的 MCP 定义 materialize 到该 agent 的项目级 `.mcp.json`（全局视图场景下写用户级路径），先备份 `.mcp.json` 再重建；
4. **投影模型**：按 agent 能力分档——CodeBuddy 写 `models.json`（含 `availableModels` 收窄）、Claude Code 写 settings.json 的 `model`、Cursor/Copilot 输出提示 + 期望模型清单；
5. 写 harness lock（记录各投影动作与备份路径，供回滚）。

新增 `--dry-run` 贯穿（MCP/模型投影也支持预览），与现有 sync 对齐。

### 4.3 与 agent profile 的整合

harness 是**全局概念**（不按 agent 隔离），但投影目标按 agent 不同。做法：

- `AgentProfile` 增加可选字段描述 MCP/模型配置路径约定：

```ts
interface AgentProfile {
  // ... 既有字段
  mcpConfigPaths?: { project: string; user: string }; // 如 { project: '.mcp.json', user: '~/.codebuddy/.mcp.json' }
  modelConfig?: { kind: 'file' | 'cli' | 'ui-only'; path?: string; field?: string };
}
```

- 内置 profile 补齐：codebuddy（`.mcp.json` / `models.json`）、claude-code（`.mcp.json` / settings.json `model`）、cursor（`.cursor/mcp.json` / `ui-only`）等；
- 投影器（projector）按 `viewFormat` 同构扩展：`materializeMcp(harness, profile, target)`、`materializeModel(...)`，各自处理格式差异，与既有「native / projection / concat」的降级哲学一致。

### 4.4 项目级与全局级的投影策略

- 在项目目录执行 `harness use`：MCP/模型写入**项目级**配置（`.mcp.json`、`.codebuddy/models.json`），与项目 `.skills.toml` 的场景订阅叠加，实现「项目自带环境」；
- 不在项目目录（或 `--global`）：写入**用户级**配置，作为全局默认环境；
- 项目级优先于用户级（与各工具既有优先级一致），同名 MCP server 项目级覆盖。

---

## 5. 可行性分档与路线图

### 可行性总评：**高**。核心依据：

1. scene 的「真源 + 订阅 + 视图物化」范式已成熟，harness 只是把同一范式扩展到 MCP/模型两个新维度，无架构性新风险；
2. MCP 一维全部主流工具都支持文件级配置 + 外部改写（3.1），是 harness 的确定性收益；
3. 模型一维按工具分档（3.2），CodeBuddy（本项目主战场）完全可控，其余工具明示降级即可；
4. harness 复用 scene、新增独立子命令，对现有配置与命令零破坏。

### P0（确定性高，先落地）

- harness 配置模型（config.ts 扩展 + 读写）与 `harness list/use/add/remove` 命令；
- **CodeBuddy 的 MCP 投影**（`.mcp.json` 备份/重建/prune，复用 materialize 心智）——本项目主力 agent，收益最直接；
- `--dry-run` 与 harness lock 写入。

### P1（模型投影）

- CodeBuddy `models.json` 投影（`models` 数组写入 + `availableModels` 收窄到当前模型）；
- Claude Code settings.json `model` 字段投影；
- Cursor/Copilot 的 `ui-only` 降级提示。

### P2（多 agent 联动）

- `harness use <name> --agents a,b,c`：一次切换投影到多个 agent 视图（呼应 RFC-multi-agent 的「场景订阅跨 agent 统一管理」决策）；
- 每个新 agent 接入跑完整验证清单（沿用 RFC 8.3 五步流程）。

### P3（harness 生态扩展）

- MCP 定义库的远程源（git/npm 拉取 server 定义，pnpm 式 store）；
- harness 模板（`harness init --template code-review` 生成预设）；
- 预留字段落地：rules、env、system_prompt。

---

## 6. 风险、边界与验证

### 6.1 风险

1. **MCP 配置格式版本差异**：第三方资料存在 `.codebuddy/mcp.json`、`mcp_settings.json` 等旧变体。对策：以官方 `mcpServers` 结构为准，`doctor` 增加 MCP 配置格式校验。
2. **热重载边界**：CodeBuddy `models.json` 支持约 1 秒防抖热重载；`.mcp.json` 变更是否需重启会话因工具而异。对策：投影后输出「已生效 / 需重启会话」提示。
3. **模型降级失配**：harness 预设了 `gpt-5`，但用户当前 agent 是 Cursor（UI-only）。对策：`harness list` 标注各 agent 的模型可控制性，投影时明确提示「已生成待办，请到 UI 选择」。
4. **误覆盖手工配置**：用户手写的 `.mcp.json` 可能被 harness 投影覆盖。对策：沿用「非受管文件受保护」原则——`.mcp.json` 若存在非 harness 声明的 server，合并而非整体覆盖（harness 声明 `enabledMcpjsonServers` 风格），并强制备份。
5. **切换原子性**：harness use = 切 scene + MCP + 模型三个动作，中途失败可能半套生效。对策：每步前备份（`*.bak.<时间戳>`），lock 记录每步结果，失败时提示 `--restore` 回滚路径。

### 6.2 明确不做（本期边界）

- 不替代各工具的模型选择 UI（Cursor/Copilot 仅提示降级）；
- 不把 MCP server 的运行时管理（启停进程）纳入本工具——只负责配置文件投影；
- 不为每个工具做 MCP 字段的双向映射，只做「harness 定义 → 目标 .mcp.json」的单向投影；
- 不改变 scene 现有任何行为（`use/add/remove/prune` 语义完全保留）。

### 6.3 验证清单

1. `skills harness use code --dry-run` → 预览 scene/MCP/模型三个动作；
2. 实际执行后在 CodeBuddy 会话中 `/mcp` 确认 server 已加载、可调用；
3. 切换模型后会话模型下拉/实际调用为预设模型；
4. 手工修改 `.mcp.json` 后再次 `harness use`，确认不覆盖非 harness 管理的 server；
5. `--restore` 回滚后配置与切换前一致。

---

## 7. 决策记录（2026-08-17 全部拍板并落地）

1. **harness 引用 scene 作为技能来源，不内嵌技能列表**（决策 A，见 2.2）。落地：`harness.<name>.scene` 引用场景名，`harness use` 写 `active_scene` 并沿用现有 `sync`（prune=false 语义不变）。
2. **MCP 定义库集中存储、harness 只持启用列表**（与 registry/订阅范式同构）。落地：`config.toml` 新增 `[[mcp]]`（command/args/env/url/headers）+ `[harness.<name>].mcp` 启用名单；CLI 提供 `mcp add/list/remove` 与 `harness add-mcp/remove-mcp`。
3. **`.mcp.json` 合并重建而非整体覆盖**：`harness.lock` 记录「上次由 harness 投影管理的 server 名集合」，重建时先移除这些名字、再写入当前启用的 server、保留其余手工 server——对齐「非受管内容受保护」原则，防误覆盖用户手写配置。
4. **模型按 agent 能力分档投影**：落地为 `profile.modelConfig.shape` 三态——`codebuddy-models`（models.json 的 models 数组 + `availableModels` 收窄）、`claude-settings`（settings.json 顶层 `model` 字段）、`ui-only`（输出「请在 UI 中选择模型 X」提示，明示降级）。
5. **harness 为全局概念，`--agent` 控制投影目标**；项目根存在 `.skills.toml` 时写项目级配置，否则写用户级路径（项目级优先，与各工具既有优先级一致）。
6. **安全机制全程对齐现有 sync**：投影前备份（`<file>.bak.<时间戳>`）、`--dry-run` 零副作用（不写配置/不写 lock/不备份）、lock 原子写（临时文件 + rename）、`harness restore <name>` 按 lock 备份路径回滚。
7. **领域知识不写死在投影器**：MCP 路径与模型格式差异全部下沉到 `AgentProfile.mcpConfigPaths` / `modelConfig` 元数据，新增 agent 只需补 profile 表（`b()` 辅助或 agents.toml 自定义）。
8. **cursor 不内置 profile**：其 `.mdc` 规则模型与本工具技能管理范式异构，RFC-multi-agent 已决策不内置；MCP 一维如需接入，用户可通过 agents.toml 自定义（`view_format = "projection"` + `mcp_project`/`mcp_user`）。

---

## 8. 参考

- [CodeBuddy 官方文档 - Config MCP](https://www.codebuddy.ai/docs/zh/ide/User-guide/MCP)
- [CodeBuddy 官方 CLI 参考（--model / --settings / --mcp-config / --strict-mcp-config）](https://www.codebuddy.ai/docs/zh/cli/cli-reference)
- [腾讯云 - CodeBuddy models.json 配置指南](https://cloud.tencent.com/document/product/1831/134513)
- [Claude Code Docs - 模型配置](https://code.claude.com/docs/zh-CN/model-config)
- [Claude Code 文档 - 配置（settings.json 优先级）](https://code.claude.com/docs/zh-CN/settings)
- [Cursor 官方文档 - MCP](https://cursor.com/docs/mcp)
- [GitHub 官方文档 - 为 Copilot CLI 添加 MCP 服务器](https://docs.github.com/zh/enterprise-cloud@latest/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers)
- [Codex - 高级配置（model 字段）](https://developers.openai.ac.cn/codex/config-advanced)
- [CSDN - Agent = LLM + Harness（harness 定义）](https://blog.csdn.net/qq_41575489/article/details/162314539)
- [知乎 - Claude 官方 Harness 发布（LLM/Agent/Harness 关系）](https://zhuanlan.zhihu.com/p/2028205288826631179)
