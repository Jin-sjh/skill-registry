# CodeBuddy 适配调研（只读，调研日 2026-12-09）

说明：官方文档站 codebuddy.ai/docs/cli/* 与 workbuddy.ai/docs/cli/* 内容同源，页面均无日期（"Last updated" 为空）。内容经 WebFetch 摘要工具读取，非逐字抓取，落地前建议对关键字段人工复核原页。本次未抓到 copilot.tencent.com 的 IDE 文档，IDE 相关全部为"未确认"。

## 1. 技能 (skills)
- 用户级 `~/.codebuddy/skills/`，项目级 `.codebuddy/skills/`（项目根）；项目级优先于用户级。每个 Skill 一个目录，内含 `SKILL.md`；Markdown + 可选 YAML frontmatter，所有字段非必填，缺省 `name` 用目录名。
  - 来源：https://www.codebuddy.ai/docs/cli/skills ；https://www.workbuddy.ai/docs/cli/codebuddy-dir　证据：官方文档原文
- symlink / Windows junction 的技能条目是否被发现：未确认。skills 页未提及；检索未找到 CodeBuddy 官方 issue（搜到的均为 Claude Code/Cursor/Codex 的类比问题，不可套用）。证据：未确认
  - 旁证：rules 目录文档写明"Symlinks are resolved and loaded"（https://www.codebuddy.ai/docs/cli/memory，官方文档原文），仅限 rules，不能推到 skills。
- 相关环境变量 `CODEBUDDY_SKILL_DESC_MAX_OVERRIDES`、`CODEBUDDY_SKILL_TIERS`（https://www.codebuddy.ai/docs/cli/env-vars，官方文档原文）。

## 2. 指令/规则文件
来源：https://www.codebuddy.ai/docs/cli/memory　证据：官方文档原文
- 用户级：`~/.codebuddy/CODEBUDDY.md`；`~/.codebuddy/rules/*.md`
- 项目级：`./CODEBUDDY.md` 或 `./.codebuddy/CODEBUDDY.md`；`./.codebuddy/rules/*.md`；个人本地 `./CODEBUDDY.local.md`（自动加入 .gitignore）
- AGENTS.md：兼容，仅当不存在 CODEBUDDY.md 时作为项目记忆使用。
- CLAUDE.md：页面未提及 -> 未确认（不要假定兼容）。
- 向上查找：从工作目录向上走到根（止于 `/` 之前），逐级找项目主文件；可用 settings `memory.parentDiscovery=false` 或环境变量 `CODEBUDDY_DISABLE_PARENT_MEMORY=1`（优先）关闭。
- rules：只从工作目录的 `.codebuddy/rules/` 加载（不向父目录）；递归子目录；frontmatter 可选 `enabled`、`alwaysApply`（默认 true）、`paths`（glob）。
- 导入：`@path`，最深 5 层。

## 3. 环境变量与 settings
来源：https://www.codebuddy.ai/docs/cli/settings　证据：官方文档原文
- 有 `env` 字段："Environment variables applied to every session"，例：`"env": {"NODE_ENV":"development","DEBUG":"codebuddy:*"}`。
- 路径：`~/.codebuddy/settings.json`（用户）、`.codebuddy/settings.json`（项目共享）、`.codebuddy/settings.local.json`（项目本地，CLI 配置 git 忽略）。
- 优先级高到低：命令行参数 > settings.local.json > 项目 settings.json > 用户 settings.json。
- 配置目录可由 `CODEBUDDY_CONFIG_DIR` 覆盖（https://www.codebuddy.ai/docs/cli/env-vars，官方文档原文；该页描述文字写作 "WorkBuddy Code CLI"）。适配时需考虑该变量改变根目录。
- 官方 codebuddy-dir 页补充：用户目录含 `settings.json`、`settings.local.json`、`CODEBUDDY.md`、`rules/`、`skills/`、`agents/`（https://www.workbuddy.ai/docs/cli/codebuddy-dir）。

## 4. 模型
- settings `model`：覆盖默认模型，例 `"model": "gpt-5"`。直接编辑 settings 不影响已打开会话，需重启或 `/clear`。（settings 页，官方文档原文）
- `variantModels`：`{"lite": "<模型ID或别名>", "reasoning": "<模型ID或别名>"}`；优先级：变量环境变量 > 项目 > 用户 > 主模型 relatedModels > 内置默认。（settings 页，官方文档原文）
- models.json（https://www.codebuddy.ai/docs/cli/models，官方文档原文）：
  - 用户 `~/.codebuddy/models.json`；项目 `<项目根>/.codebuddy/models.json`（同 `id` 时项目优先；`availableModels` 项目整体覆盖用户，不合并）。
  - 顶层 `models`（数组，每项必须有 `id`；可选 `name, vendor, apiKey, url, maxInputTokens, maxOutputTokens, temperature, supportsToolCall, supportsImages, supportsReasoning, provider, api, relatedModels`）与 `availableModels`（模型 ID 字符串数组；缺失或为空则下拉显示全部）。
  - `apiKey`/`url` 支持 `${VAR_NAME}` 引用，CLI 启动时解析。
  - 注意：codebuddy-dir 目录结构页未列出 models.json（未确认其为"必有"文件，仅 models 页声明）。
- 当前文档列出的模型名（models 页示例，页面无日期，且多为示例而非官方模型清单）：DeepSeek V4 Pro (`deepseek-v4-pro`)、DeepSeek V4 Flash (`deepseek-v4-flash`)、GPT-6 Sol (`gpt-6-sol`)、GPT-4o (`gpt-4o`)、GPT-4 Turbo（自定义端点示例）。官方内置模型的完整清单：未确认。
- `--model`：`codebuddy --model <别名或完整名>`；cli-reference 页写别名如 `sonnet`/`opus` 或完整名，示例 `codebuddy --model gpt-5`（https://www.codebuddy.ai/docs/cli/cli-reference，官方文档原文）。
- 环境变量：`CODEBUDDY_MODEL`、`CODEBUDDY_SMALL_FAST_MODEL`（优先于 variantModels.lite）、`CODEBUDDY_BIG_SLOW_MODEL`（优先于 variantModels.reasoning）、`CODEBUDDY_CODE_SUBAGENT_MODEL`、`CODEBUDDY_API_KEY`、`CODEBUDDY_BASE_URL`、`CODEBUDDY_AUTH_TOKEN`（https://www.codebuddy.ai/docs/cli/env-vars 与 models 页，官方文档原文）。

## 5. MCP
来源：https://www.codebuddy.ai/docs/cli/mcp　证据：官方文档原文
- 用户级候选（取第一个存在的，不合并）：`~/.codebuddy/.mcp.json`（推荐）> `~/.codebuddy/mcp.json`（deprecated）> `~/.codebuddy.json`（legacy）。
- 项目级候选（同上）：`<项目根>/.mcp.json`（推荐）> `<项目根>/mcp.json`（deprecated）。
- local 级：存于 `~/.codebuddy.json` 的 `#/projects/<workspace_path>`，无独立文件。
- 格式：JSONC（允许注释与尾逗号）；顶层 `"mcpServers"`；`"projects"` 仅用户级文件有效。
- `type`：`stdio`（必填 `command`，可选 `args`,`env`）、`sse`（`url`，可选 `headers`）、`http`（`url`，可选 `headers`）；均可有 `defer_loading`、`tools`；`type` 可省略（按 command/url 推断），官方建议显式写。
- 写入规则：所选 scope 已有文件则写入第一个存在的文件；都没有则创建最高优先级文件。
- `codebuddy mcp add --scope user|project`：文档示例出现，具体行为（默认 scope、参数语法）未单独文档化 -> 未确认细节；cli-reference 页也未列。
- 跨 scope 同名：local > project > user。
- 冲突提示：codebuddy-dir 页把全局文件写作 `~/.codebuddy/mcp.json`（https://www.workbuddy.ai/docs/cli/codebuddy-dir），与 mcp 页"推荐 .mcp.json、mcp.json 已 deprecated"不一致；以 mcp 页为准，读取需兼容候选列表。

## 6. "已安装"判定
- npm 包 `@tencent-ai/codebuddy-code`；可执行文件 `codebuddy`；`codebuddy --version`；配置目录 `~/.codebuddy`（Windows `%USERPROFILE%\.codebuddy`）。Windows 原生二进制（x86_64，Beta），PowerShell 安装 `irm https://www.codebuddy.cn/cli/install.ps1 | iex`；找不到命令时需把 `%USERPROFILE%\AppData\Local\codebuddy\bin` 加入 PATH。（https://www.codebuddy.ai/docs/cli/installation，官方文档原文）
  - 提醒：cli-reference 页命令表未列 `--version`，仅 installation 页写了。
  - 判定建议：优先查 PATH 上的 `codebuddy`（含 `%USERPROFILE%\AppData\Local\codebuddy\bin\codebuddy.exe` 推断路径，未确认文件名后缀）。
- CodeBuddy Code / IDE / WorkBuddy 是否共用 `~/.codebuddy`：
  - IDE：未确认（未取得 IDE 官方文档；第三方站点称 IDE 用 `.codebuddy/mcp.json`、`codebuddy.mcp.servers` 设置，来源不官方且可能涉及旧 VS Code 扩展，证据：社区报告）。IDE 官方文档的 rules 写明项目 `.codebuddy/rules`（Tencent Cloud 文档 https://intl.cloud.tencent.com/document/product/1256/77277 经搜索摘要，未逐字核验）。
  - WorkBuddy：官方 CLI 文档页把 CLI 称作 "WorkBuddy Code CLI"，并称"使用两个配置目录"（codebuddy-dir 页，具体是哪两个未读全 -> 未确认）；第三方集成指南称 WorkBuddy 配置在 `.workbuddy` 而非 `.codebuddy`（https://mem.nowledge.co/docs/integrations/codebuddy，社区报告）。是否与 `~/.codebuddy` 共用：未确认。

## 待人工复核
1. 技能 symlink/junction 行为需实测（用临时目录，不碰真实 ~/.codebuddy）。
2. `codebuddy mcp add --scope` 默认值与写入文件。
3. IDE 的 skills/MCP/settings 路径与是否共用 `~/.codebuddy`。
4. codebuddy-dir 页"两个配置目录"具体内容。
