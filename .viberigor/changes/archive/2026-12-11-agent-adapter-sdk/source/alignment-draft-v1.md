# 对齐设计草案 v1（待用户审阅；未立提案，未改代码）

来源：与用户的逐条对话 + 三组只读调研（调研原文标注“未确认”的一律不当默认值）。

## 一、已确认的结论

1. 桌面端 = CLI 的可视化；两者共用同一套能力接口，形态为**进程内 SDK**（TypeScript 库），各自只负责渲染。
2. 项目分两层：
   - **底座（所有 Agent 通用）**：中央注册表；技能的安装（仓库/ZIP/本地）、更新（哈希比对，手动确认）、删除；导入各 Agent 目录里已有的技能（现 `init`）；删改前自动备份（保留 20 份）；跨 Agent 总览（某技能在哪些 Agent 里生效）；健康检查（悬空链接、副本过期）。
   - **场景层（本项目特色）**：场景 = 工作台（写作/绘画/设计/编程…）。切换场景改变 Agent 感知的范围：技能 + MCP + 模型。
3. “不设场景”= **通用场景** `general`，它也是一个场景，始终存在、不可删除。不再有“空订阅 = 全量”的例外。
4. **harness 并进场景**：场景 = 技能订阅 + MCP 启用名单 + 模型档位。
5. **场景与具体 Agent 无关**，一套配置作用于**本机检测到已安装的全部适配 Agent**；没装的不建目录。
6. 链接：每技能一个链接（不整目录链接）；Auto：symlink → Windows 上 junction → 复制；复制采用“临时目录 + 改名”避免半成品。注册表默认共享。
7. 模型：统一档位 **Lite / Standard / Pro / Fast / Max**，用户可配；系统提供**多套预设映射体系**（如 Claude 家族、OpenAI 家族、Gemini 家族、自定义），每个 Agent 选一套。档位在某 Agent 无映射 → 跳过并在界面标明，不自动取近似。
8. Agent 接入要**可扩展**：新增 Agent 不改核心代码，靠声明式“适配描述”，格式差异大的用代码适配器兜底。
9. 默认值：技能更新手动；同步默认不 prune（场景切换是否自动收窄，留到命令行为那组再定）。

## 二、适配描述需要声明的内容（由调研得出）

检测依据 · 全局/项目技能目录 · 链接风格 · MCP 文件路径（全局/项目）+ **格式（JSON/TOML/YAML 都出现了）** + server 条目字段映射（type 取值各家不同）· 模型写入位置或“仅 UI”· 档位映射预设。

## 三、各 Agent 调研摘要（✓ 官方来源；? 未确认）

| Agent | MCP 位置与格式 | 模型 | 技能目录 / symlink | 已安装依据 |
|---|---|---|---|---|
| Claude Code | ✓ 用户 `~/.claude.json` 顶层 `mcpServers`；项目 `.mcp.json`；本地 `~/.claude.json` 的 `projects.<路径>`。settings.json 不定义 server | ✓ settings `model`、`--model`、`ANTHROPIC_MODEL`；别名 sonnet/opus/haiku/fable 自动解析到当前版本 | ✓ `~/.claude/skills`、`.claude/skills`；条目级 symlink 官方保证；**整个 skills 根目录是 symlink 有回归报告** | `claude --version` 成功；配置目录仅辅助 |
| CodeBuddy / WorkBuddy | ✓ 用户 `~/.codebuddy/.mcp.json`，项目 `.mcp.json`；同作用域多候选文件只取第一个存在的；支持 JSONC | ✓ settings `model`、`variantModels`、models.json（`models[]`+`availableModels`） | ✓ `~/.codebuddy/skills`、`.codebuddy/skills`；? symlink 官方未写（本项目实测可跟随） | ? 官方无版本命令；`~/.codebuddy/` 辅助。**WorkBuddy 本轮未调研** |
| Codex | 摘要级 用户 `~/.codex/config.toml`，项目 `.codex/config.toml`（受信任项目）；**TOML** `[mcp_servers.<name>]`；字段 command/args/env、url/bearer_token_env_var/http_headers | ✓ 顶层 `model`、`--model`、`-c key=value`；? 环境变量 | 摘要级 用户 `~/.agents/skills`；官方称跟随 symlink，社区有反例 | 推断：`~/.codex/` 或 PATH 上有 `codex` |
| Gemini CLI | ✓ 用户 `~/.gemini/settings.json`，项目 `.gemini/settings.json`；JSON `mcpServers`；字段 command/args/env、url(SSE)/httpUrl/headers | ✓ `model.name`、`--model`、`GEMINI_MODEL` | ✓ `~/.gemini/skills` 或 `~/.agents/skills`；? symlink 未说明（有官方 `gemini skills link` 命令） | 推断 |
| Copilot CLI | ✓ 用户 `~/.copilot/mcp-config.json`；项目 `.mcp.json`、`.github/mcp.json`；JSON `mcpServers`；**? 本地进程 type 写 `local` 还是 `stdio` 文档不一致** | ✓ 仅 UI/`--model`/`/config model`，无配置文件键 → 模型投影为“仅提示” | ✓ `~/.copilot/skills`、`~/.agents/skills`、项目 `.github/skills`/`.claude/skills`/`.agents/skills`；? symlink 未说明 | 推断：`copilot` 可执行；`~/.copilot` 与 VS Code 共用，不可区分 |
| Copilot VS Code | ✓ 旧：`.vscode/mcp.json` 顶层 `servers`；新：与 CLI 共用 | 仅 UI | 同上 | ? |
| Trae IDE | ? 官方正文读不到。第三方：项目 `.trae/mcp.json`，JSON `mcpServers`；用户级路径来源互相矛盾 | ? | ? 第三方：`.trae/skills`、`~/.trae/skills` | ? |
| Trae Agent（开源 CLI，另一产品） | ✓ `trae_config.yaml` 的 `mcp_servers`（**YAML**） | ✓ 配置文件 models 段 | ? | ? |

## 四、调研带来的设计影响

- **没有任何 Agent 提供官方“列出可用模型”命令**（仅会话内 `/model`；Anthropic 有 `GET /v1/models` 但要 API 密钥，订阅用户未必有）。→ 动态获取模型作为**可选增强**，主路径是预设映射 + 用户配置。
- 多个 Agent 开始共同读取 **`~/.agents/skills`**（Codex、Gemini、Copilot）。→ 可作为“通用技能目录”候选：链接到这里一次，多个 Agent 同时可见。待验证各自 symlink 行为后再定。
- Claude Code 别名（sonnet/opus/haiku/fable）可直接作档位默认映射，不会随版本过期。
- Trae 的官方文档读不到正文，**不能给默认适配**，只能标“待本机验证”，由用户确认后启用。
- Trae IDE 与 Trae Agent 是两个产品，适配需要分开。

## 五、待用户确认 / 待办

1. Fast 默认映射（暂定同 Lite）。
2. WorkBuddy、Trae IDE 的适配细节需在本机验证（官方资料不足）。
3. 命令行为组（B 组）与桌面端页面需求（原清单）要按新模型重新对一遍：场景管理、harness 并入、场景切换是否自动收窄、`store prune` 命名、`why`/`list` 语义。
4. 与 I-006（界面重做会话）的同步：功能范围未定前，让它别动页面结构。尚未通知。
5. 之后：是否按 vr-spec-propose 立提案；建议拆成多个变更（SDK 与 Agent 适配层 / 底座能力 / 场景模型迁移 / 桌面端重做），不要一个大提案。

## 六、范围决定（用户确认）

- 平台：**Windows**（首版只保证 Windows；macOS/Linux 因 symlink 不受限，原则上可用，但不在首版验证范围）。
- 首版适配的 Agent：**Claude Code、Codex、CodeBuddy**。其余分三批留给适配描述的扩展机制：
  - 第一批已查证但首版不做：WorkBuddy、Copilot CLI、Gemini CLI
  - 第二批（参照 cc-switch 清单，需先查证）：OpenCode、OpenClaw、Hermes、Pi、Kimi Code、Grok Build、Qoder、MiniMax Code、Antigravity、Claude Desktop
  - 第三批：Trae、DeepSeek Harness、ZCode、Oh My Pi
- 含义：现在代码里的默认 Agent（硬编码 workbuddy）不再合适，用户并不使用它；默认应由“检测到的已安装 Agent”决定。
- 首版仍待在本机验证的点（均不涉及改动用户真实目录，只做只读命令或沙箱）：
  1. Codex：官方 MCP 示例 TOML 原文（调研只拿到摘要）；技能目录是 `~/.agents/skills` 还是 `~/.codex/skills`；Windows 上 junction/symlink 是否被发现（社区有“未发现”反例）。
  2. CodeBuddy：技能 symlink/junction 行为官方未写，需实测；是否有 `--version`。
  3. Claude Code：Windows 上 junction 作为技能条目是否被识别（官方只保证“条目级 symlink”）。

## 七、命令行为（B 组）对齐结果

术语：用户口中的 harness = Agent 工具本身（业界用法）。项目原有的“harness（环境预设）”并入场景，新模型不再使用 harness 一词；旧 `harness` 命令保留为过期别名。

第一组（用户确认“都可以”）：
- `init` 只做首次引导（建配置、建 general、检测 Agent）；新增 `import`（预览默认，`--apply` 执行）吸入已有技能；新增 `install <来源>`（仓库/ZIP/本地）。
- `use <场景>`：场景不存在报错并提示 `scene add`（不再隐式新建）；作用于所有检测到的 Agent；**默认收窄视图**（prune），收窄前自动备份，`--keep` 保留旧技能。
- `sync`：重建所有检测到的 Agent，`--agent` 限定；默认行为同 `use`；保留 `--dry-run`、`--restore`。
- `add`：先校验技能在注册表存在、版本可解析、场景存在，否则报错不写配置。
- `remove`：订阅里没有时明确提示；移除后同 `use` 收窄。

第二组（B6–B8 按“可以”记；B9 用户明确修改）：
- `list` 以注册表为主：版本、来源、是否在当前场景、在哪些 Agent 生效、链接状态（链接/副本/悬空）；`--scene`、`--agent` 筛选；原三组视图放 `list --effective`。
- `why` 讲清来龙去脉：注册表有无、来源、被哪些场景订阅、在哪些 Agent 视图、依赖；找不到时区分原因。
- `doctor` 升级为健康检查（配置可解析、视图链接/副本/悬空、副本哈希、Agent 目录、投影文件被外部改动、依赖扫描）；默认只报告，`--fix` 仅重建链接和刷新副本。
- **B9：不提供删除孤立版本**（旧版本以后可能用到）。`store prune` 改为只读的 `store orphans`（或 `list --orphans`），只列出和占用空间。技能删除只走显式 `uninstall <名>[@版本]`：必须点名、删前备份、被场景订阅时先提示。

第三组（B10–B14，建议，待用户逐项确认三处关键改动）：
- 场景管理 `scene list/show/add/remove/rename/set-model/add-mcp/remove-mcp`，`add --from` 复制；`use` 一次完成技能+MCP+模型。
- 旧 `[harness.x]` 配置首次运行自动迁移为同名场景（备份 config.toml，输出迁移内容）——**待确认**。
- `restore`：无参数列出所有备份，`restore <编号>` 恢复；新实现不沿用 I-001、I-003。
- `mcp add/list/remove` + `mcp edit`；`--env` 改为可重复 `K=V`；删除被场景引用的定义默认拒绝，`--force` 才删——**待确认**。
- `config get/set`：同步方式、模式、共享注册表、档位预设。
- `agent list`（检测状态、目录、MCP 文件与格式、模型能否投影）、`agent set-path`。
- 所有命令支持 `--json`。
- 桌面端不再“切换 Agent 并重启”，改为“每个 Agent 一行的状态”——**待确认**。

## 八、场景的含义与创建（用户确认）

- 场景（工作台）内容：**技能订阅、MCP 启用、模型档位、指令/规则文件**（四项全选）。
- 创建方式：**空白新建、复制已有场景、抓取当前状态、模板或导入**（四种全选）。
- 另有“范围”维度：全局 / 项目。项目级是本项目独有能力（cc-switch 没有）。用户已确认要保留；三个具体问题（项目是否有自己的当前场景、追加或覆盖、桌面端怎么选项目）待答。
- 新增的设计影响：
  1. **指令/规则文件**要随场景切换，需要各 Agent 的指令文件适配（Claude Code `CLAUDE.md`、Codex `AGENTS.md`、CodeBuddy 的对应文件；路径与项目级、全局级位置均待查证）。必须用“受管区块”方式写入（只改标记区块，保留用户自己写的内容），否则会覆盖用户文件。
  2. **抓取当前状态**要读取某个 Agent 的实际生效状态（视图里的技能、MCP 文件、模型、指令文件）并反推成场景；模型要从具体名反推档位，反推不了的要让用户确认。
  3. **模板或导入**要有可移植的场景文件格式：按“名称@版本 + 安装来源”引用技能，导入时能自动安装缺失技能；密钥不得导出。
  4. 场景的存储位置要能区分全局场景与项目场景。

## 九、场景内容的扩展项（用户补充截图后的取舍）

候选：专属上下文/知识库、独立记忆空间、权限与安全策略、环境变量与凭证、快捷指令/预设工作流。
- 设计原则：场景 = 一组可扩展的“配置面”（facet），每个 Agent 的适配描述声明它支持哪几个面；界面显示“哪些面对该 Agent 生效、哪些不支持”。
- 首版纳入（用户选择）：**上下文/知识库**、**记忆 + 环境变量/凭证**。加上此前确认的 技能 / MCP / 模型档位 / 指令文件。
- 后续扩展（设计预留位置，首版不做）：**快捷指令/工作流**（与技能同机制，成本低）、**权限与安全策略**（风险高，需“默认只能收紧、放宽要确认”的规则）。
- 知识库的实现思路（用户：简单使用 LLM wiki）：场景绑定一个 wiki 目录（由 LLM 维护的 markdown 页面集合），通过指令文件的受管区块告诉 Agent“知识库在哪、先读哪个入口页”，不依赖各 Agent 的“附加目录”机制。记忆并入同一个 wiki（按场景隔离）。
- 凭证原则：场景文件和导出文件**不含密钥**，只记环境变量名或凭据库引用；非敏感值可随场景。

知识库（用户确认）：全局场景的 wiki 放在固定目录；项目级场景的 wiki 放在项目里；由 Agent 自己维护（首版工具只负责创建空 wiki 与绑定，并在指令文件受管区块里写入位置与入口页）。待答：wiki 是否自动 git init；项目级三问题（项目是否有自己的当前场景、追加/覆盖/排除、桌面端项目列表）。

## 十、项目级与 wiki 的定案（用户“都按建议”）
- wiki 默认自动 git init；项目可固定自己的当前场景（覆盖全局，不固定则跟随全局）；项目内容首版只做追加与同名覆盖，不做排除；桌面端用“已登记项目列表”替代自由输入框，工作台顶部有范围条。
- 桌面端页面重写见同目录 `desktop-page-requirements-v2.md`。
