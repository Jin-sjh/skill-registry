# OpenAI Codex CLI 适配调研（只读，调研日 2026-12-09）

## 方法与限制（先读）
- `developers.openai.com/codex/*` 对 WebFetch/curl 一律返回 HTTP 403（反爬），未绕过。官方文档原文只能通过两种间接途径获得：
  - (a) WebSearch 返回的对官方页面的摘要（标"官方文档（搜索摘要）"）；
  - (b) 第三方镜像 `doc.jarvisuni.com/openai/codex/...`，内容与官方页一致但**无页面日期、可能不是最新版**（标"官方文档镜像"，等级低于原文）。
- 官方源码来自 `github.com/openai/codex` main 分支（raw.githubusercontent.com，2026-12-09 抓取；`codex-rs/Cargo.toml` version 为占位 0.0.0，无法给出具体版本号）。源码证据最可靠，因为官方文档站读不到。
- 本机未安装 codex（`codex --version` → command not found，Git Bash 环境）。未触碰 ~/.codex。
- 仓库内 `docs/skills.md`、`docs/config.md`、`docs/agents_md.md` 现在只是指向 developers.openai.com 的桩文件。

## 1. 技能（skills）目录与格式
**结论（用户级）**：`$HOME/.agents/skills`（现行）；`$CODEX_HOME/skills`（即默认 `~/.codex/skills`）是**已弃用但仍被扫描**的旧位置。
- 官方源码 `codex-rs/ext/skills/src/host_roots.rs`：User 层依次加入 `config_folder/skills`（注释 "Deprecated user skills location (`$CODEX_HOME/skills`), kept for backward compatibility"）、`home_dir/.agents/skills`、system 缓存目录。证据：官方源码。 https://github.com/openai/codex/blob/main/codex-rs/ext/skills/src/host_roots.rs
- 官方文档（搜索摘要）：skills 页列 `$HOME/.agents/skills` 为 user 位置；同时 `skills/create-skill` 页仍写 `~/.codex/skills/<skill-name>`，两页自相矛盾。证据：官方文档（搜索摘要）。 https://developers.openai.com/codex/skills ；https://developers.openai.com/codex/skills/create-skill
- 社区：旧版 CLI 只读 `~/.codex/skills/`。证据：社区报告（搜索摘要，zakelfassi.github.io 等）。

**项目级**：
- `<仓库内每一层目录>/.agents/skills`：从 cwd 向上到项目根（根 = `project_root_markers`，默认 `.git`）逐层扫描，每层一个 root。证据：官方源码 host_roots.rs `repo_agents_skill_roots`；官方文档（搜索摘要）"scans .agents/skills in every directory from cwd up to repository root"。
- 同时，Project 配置层的 `.codex/skills`（`config_folder/skills`，Repo 作用域）也被扫描（源码 `roots_from_layer_stack`，ConfigLayerSource::Project）。证据：官方源码。官方文档是否记载：未确认。
- Admin：System 配置层 `skills`（Unix 为 /etc/codex/skills，Windows 未确认）。证据：官方源码（路径细节未确认）。

**SKILL.md 格式**（官方源码 `codex-rs/skills/src/parser.rs`）：
- 必须有以 `---` 分隔的 YAML frontmatter（否则报 MissingFrontmatter）。
- `name`：可选（缺省取默认名），最长 64 字符，空白折成单行。
- `description`：**必填**，非空。
- `metadata.short-description`：可选。
- 其它字段被忽略（未设 deny_unknown）。官方文档（搜索摘要）称 SKILL.md 必须含 name 和 description。
- 可选 `agents/openai.yaml`（`SKILLS_METADATA_FILENAME`，interface/dependencies/policy）。证据：官方源码 loader/metadata.rs（文件名常量具体值未核对，标"未确认"）。
- 扫描上限：深度 6、每 root 最多 2000 目录、20000 条目（官方源码 loader/mod.rs、discovery.rs）。隐藏目录（. 开头）默认跳过。

## 2. symlink / Windows junction
- **结论**：官方声明支持；修复经 PR #8801，据评论者称发布于 rust-v0.80.0（维护者 etraut-openai 2026-01-15 关闭 #8369）。
  - 官方 issue #8369 "Allow symlinked Skill folders/files"，Closed as completed。https://github.com/openai/codex/issues/8369 证据：官方 issue 或维护者回复（版本号 0.80.0 仅来自评论者 WiSaGaN，未独立确认）。
  - #8400 "skills not detected on Windows with symlink or junctions" 被维护者标为 #8369 的重复；#8943（~/.codex/skills/public 下目录 symlink 不跟随）同样标重复。证据：官方 issue（经 #8369 页面转述）。
- 官方源码：User/Repo/Admin 作用域 `DirectorySymlinkPolicy::Follow`，System 作用域 Ignore（loader/host.rs:161-163）；walk 带 `follow_directory_symlinks`。证据：官方源码。
- **Windows junction 是否被跟随：未确认**。源码未见 junction 专门处理（grep junction/windows 无命中）；跟随依赖底层 walk 实现。#8400 修复后的 Windows 行为无官方明示。建议实测，或首版同步时优先用复制而非 junction 作为兜底。
- 社区反例：community.openai.com 帖 "Local skills in ~/.agents/skills are no longer discovered in new Codex sessions"（2026-04，macOS 桌面端，~/.agents/skills 下为 symlink，重启后仍不可见，无结论）https://community.openai.com/t/local-skills-in-agents-skills-are-no-longer-discovered-in-new-codex-sessions/1379522 证据：社区报告。另有 spec-kit 仓库 issue 称 symlink 技能未被识别（ohotnik.duckdns.org 镜像，证据：社区报告）。
- 文档（搜索摘要）称 "Codex supports symlinked skill folders and follows the symlink target"。证据：官方文档（搜索摘要）。
- 注意：每个技能条目是 `<root>/<skill>/SKILL.md`；symlink 指向的是技能目录（目录 symlink）。文件 symlink 在 discovery.rs 注释中提到"file symlinks omitted by the walk"——即**文件级 symlink 可能被 walk 省略**（官方源码 discovery.rs:222 附近，语义未完全确认）。

## 3. MCP 配置
**位置**：用户 `~/.codex/config.toml`（即 `$CODEX_HOME/config.toml`）；项目 `.codex/config.toml`，仅受信任项目生效。证据：官方文档镜像（doc.jarvisuni.com/openai/codex/mcp 与 config-basic）；源码 `mcp_cmd.rs` 注释 "add — add a server launcher entry to `~/.codex/config.toml`"。
表名：`[mcp_servers.<name>]`。

**官方示例（镜像摘录，stdio）**：
```toml
[mcp_servers.context7]
command = "npx"
args = ["-y", "@upstash/context7-mcp"]
env_vars = ["LOCAL_TOKEN"]

[mcp_servers.context7.env]
MY_ENV_VAR = "MY_ENV_VALUE"
```
**官方示例（镜像摘录，streamable HTTP）**：
```toml
[mcp_servers.figma]
url = "https://mcp.figma.com/mcp"
bearer_token_env_var = "FIGMA_OAUTH_TOKEN"
http_headers = { "X-Figma-Region" = "us-east-1" }
```
来源：https://doc.jarvisuni.com/openai/codex/mcp（镜像自 https://developers.openai.com/codex/mcp ；WebSearch 摘要确认官方页含同样的 context7/figma 示例）。证据：官方文档镜像（非原站直取）。

**字段名全集**（官方源码 `codex-rs/core/config.schema.json` → `RawMcpServerConfig.properties`，main 分支）：
`command, args, env, env_vars, cwd, url, bearer_token_env_var, http_headers, env_http_headers, http_headers_helper, http_headers_helper_env_vars, enabled, required, startup_timeout_sec, startup_timeout_ms, tool_timeout_sec, enabled_tools, disabled_tools, default_tools_approval_mode, tools, supports_parallel_tool_calls, startup_readiness, tool_input_schema_max_bytes, omit_tools_from, auth, oauth, oauth_resource, scopes, environment_id, name`（`name` 是旧版展示名兼容字段）。
- 文档镜像另列 `experimental_environment`（"remote"），schema 里对应 `environment_id`，未核对是否同一字段，标"未确认"。
- `env_vars` 元素：字符串，或 `{name, source}` 对象（schema `McpServerEnvVar`）。
- stdio 与 http 互斥：有 `command` 即 stdio，有 `url` 即 streamable HTTP（官方文档镜像；源码 `McpServerTransportConfig::Stdio` 见 mcp_cmd.rs）。
- 文档默认值：startup_timeout_sec 10、tool_timeout_sec 60（镜像）。
- 注意 `bearer_token_env_var` 填的是环境变量**名**，不是 token。

**`codex mcp add`**：存在。子命令 list/get/add/remove/login/logout（官方源码 mcp_cmd.rs）。
- 用法：`codex mcp add [OPTIONS] <NAME> (--url <URL> | -- <COMMAND>...)`，`--env KEY=VALUE`（仅 stdio）等。
- 改写行为：`run_add` 调用 `ConfigEditsBuilder::new(codex_home).set_mcp_server(&name,&entry).apply()`，写**全局** `$CODEX_HOME/config.toml`，输出 "Added global MCP server"；`remove` 同样只编辑全局配置（"removal scope: `codex mcp remove` only edits the global config."）。证据：官方源码。
- 对已有 config.toml 的保留注释/格式程度：未确认（ConfigEditsBuilder 内部未读，可能用 toml_edit，但未验证）。写入时 `--env` 的值明文落盘（社区指南称，证据：社区报告）。

## 4. 模型配置
- `config.toml` 顶层 `model`（string，"Optional override of model selection."）；`model_provider`、`model_reasoning_effort`、`review_model`、`model_providers` 等。证据：官方源码 config.schema.json。
- Profile：schema 有 `profile`（"Profile to use from the `profiles` map"）与 `profiles`（named profiles map，`ConfigProfile` 内含 model、model_provider 等）。CLI `--profile <name>`。证据：官方源码。
- **注意版本分歧**：配置基础页镜像写 profile 为独立文件 `~/.codex/profile-name.config.toml`，用 `--profile` 选择；源码 schema 仍是 `[profiles.<name>]` 表。是否新旧并存：未确认。适配时应先按 `[profiles.x]` 表 + 顶层 `model`，不依赖 profile 文件。
- `-c`/`--config key=value` 一次性覆盖（TOML 引用规则），优先级最高。优先级（高→低）：CLI flags 与 `--config` > 项目 `.codex/config.toml`（根→cwd）> `--profile` 文件 > 用户 `~/.codex/config.toml` > 系统 `/etc/codex/config.toml`（Unix）> 内置默认。证据：官方文档镜像 config-basic。
- 环境变量：模型相关专用环境变量未确认（`openai_base_url`、`model_providers.<id>.env_key` 为配置项而非全局变量，schema 有 `openai_base_url`、`model_providers`；env_key 字段是否存在未核对）。API key 登录见 https://developers.openai.com/codex/auth#sign-in-with-an-api-key （README 链接）。
- **文档列出的模型名（时间敏感，互相冲突）**：
  - config-basic 镜像（无日期）示例：`model = "gpt-5.5"`。
  - 官方 models 页（WebSearch 摘要，抓取日 2026-12-09，原站 403 未取到原文）：推荐 "GPT-6.2 Sol"（日常）与 "GPT-6.2 Astra"（复杂项目），示例 `model = "gpt-6.2-sol"`，建议选各客户端都可用的 `gpt-6.1-sol`；称 GPT-5.4 / GPT-5.4-mini 在 ChatGPT 登录下已退役，GPT-5.2 与 GPT-5.3-codex 已弃用；省略 `model` 时回退到推荐模型。证据：官方文档（搜索摘要，未取原文）。此条为 AI 摘要，名称拼写须在可访问站点复核。https://developers.openai.com/codex/models
  - 结论：模型名变化快；工具不应硬编码模型清单，写 `model` 时只透传用户给的字符串。

## 5. 指令文件（AGENTS.md）
- 全局：`$CODEX_HOME/AGENTS.override.md`（存在则优先）否则 `$CODEX_HOME/AGENTS.md`，默认 `~/.codex/AGENTS.md`。证据：官方文档镜像（agents-md 页："Codex reads `AGENTS.override.md` if it exists. Otherwise, Codex reads `AGENTS.md`."）。
- 项目：从项目根向下到 cwd 逐目录；每目录依次找 `AGENTS.override.md`、`AGENTS.md`、`project_doc_fallback_filenames`；每目录至多一个文件，根→cwd 顺序拼接。证据：官方源码 `codex-rs/core/src/agents_md.rs` 顶部注释与 392-395 行；文档镜像一致。
- 项目根 = 从 cwd 向上找 `project_root_markers`（默认 `[".git"]`）；找不到则只看 cwd；空 marker 列表禁用向上查找；不越过项目根。证据：官方源码。
- 大小上限：`project_doc_max_bytes` 默认 32768（32 KiB），为所有选定环境项目指令总字节数；为 0 则不加载。证据：官方源码 schema（default 32768）；文档镜像 "32 KiB by default"。
- 未受信任项目（`active_project.is_untrusted()`）不加载项目级指令。证据：官方源码 agents_md.rs:74。
- `project_doc_fallback_filenames` 默认空；含路径语法的条目被忽略。证据：官方源码。
- 社区 issue #8369 评论称 `~/.codex/AGENTS.md` 已跟随 symlink（证据：社区报告/评论，未独立验证）。

## 6. 环境变量
- `shell_environment_policy`（官方源码 schema `ShellEnvironmentPolicyToml`）：控制 Codex 派生 shell 子进程时的 env。字段：`inherit`（core / all / none 之类，枚举全集未取全）、`set`（map，显式注入键值）、`include_only`、`exclude`、`ignore_default_excludes`、`filters`（新表形式）、`experimental_use_profile`。文档镜像示例 `include_only = ["PATH","HOME"]`。**这是"传给 shell 工具子进程"的机制，不等于 MCP 进程。**
- MCP 进程：每个 server 的 `env`（键值，值明文落盘）、`env_vars`（只转发名字，值取自 Codex 自身环境）、`bearer_token_env_var`、`env_http_headers`。证据：官方源码 schema + 官方文档镜像。
- 对"想给 Codex 注入环境变量"的结论：config.toml 内无"全局给 Codex 进程自身设 env"的机制（未在 schema 顶层键中发现）；可用 `shell_environment_policy.set` 影响工具子进程，用 MCP `env` 影响 MCP 进程。证据：官方源码（以顶层 properties 清单为依据，推断"无"，严格说"未发现"）。
- `CODEX_HOME`：可改配置目录。官方源码 `codex-rs/utils/home-dir/src/lib.rs`：设置了则**必须已存在且为目录**（否则报错），并 canonicalize；未设置则 `~/.codex`（不校验存在）。空字符串视为未设置。证据：官方源码。官方文档（搜索摘要）还给了 WSL 中用 `CODEX_HOME=/mnt/c/Users/<user>/.codex` 共享 Windows 配置的做法。
- `allow_symlinked_codex_home`：仅 macOS 沙箱相关，在 Linux/Windows 无效（schema 描述）。

## 7. "已安装"判定
- 可执行文件名：`codex`（Windows 下 `codex.exe`）。证据：官方 README（二进制发布包内重命名为 `codex`）。 https://github.com/openai/codex/blob/main/README.md
- 安装形态（README，官方）：`npm install -g @openai/codex`；`brew install --cask codex`；macOS/Linux `curl -fsSL https://chatgpt.com/codex/install.sh | sh`；Windows `powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"`；GitHub Releases 二进制。README 未列 winget。官方 Windows 页用 `winget install Codex -s msstore` 装的是**桌面 App**（搜索摘要），不是 CLI。npm 全局装在 Windows 上会生成 `codex.cmd`/`codex.ps1` shim（常识性推断，未在官方文档查到，标"未确认"）。
- 安装路径：install.ps1 的落点未确认（官方未在已读页面写明）。
- 配置目录：`%USERPROFILE%\.codex`（官方 Windows 页：Windows App 与 Windows 原生 Codex 共用同一 Codex home）；`CODEX_HOME` 可覆盖。证据：官方文档（搜索摘要）+ 官方源码（`dirs::home_dir()` + `.codex`）。
- **可靠判定建议**：以"能在 PATH 找到 codex 可执行"（`where codex`）为主，`codex --version` 为确认；`%CODEX_HOME%`/`~/.codex` 目录存在**不可靠**（桌面 App、IDE 扩展、WSL 共享、残留都会产生该目录）。判定"可写入目标"时用 `CODEX_HOME` 环境变量优先，缺省 `~/.codex`。
- WSL：CLI 在 WSL 里用 Linux 家目录，与 Windows 侧配置不共享（官方 Windows 页，搜索摘要）。首版 Windows 原生范围可不处理。

## 未确认清单（汇总）
1. Windows junction 是否被技能扫描跟随（#8400 被并入 #8369，无 Windows 专门说明）。
2. 文件级 symlink（SKILL.md 本身是 symlink）是否可读。
3. `agents/openai.yaml` 的确切文件名常量与字段（源码有常量但未取值）。
4. `codex mcp add` 对已有 config.toml 注释/格式的保留程度。
5. profile 是 `[profiles.x]` 表还是独立 `*.config.toml` 文件，或两者并存。
6. 当前官方推荐模型名的原文（官方站点 403，仅有搜索摘要与无日期镜像，二者冲突）。
7. install.ps1 与 npm 在 Windows 的具体安装路径。
8. Windows 下 admin/system 配置层路径。

## 主要来源
- 官方源码（github.com/openai/codex main，2026-12-09）：codex-rs/ext/skills/src/host_roots.rs、loader/{mod,host,discovery,metadata}.rs；codex-rs/skills/src/parser.rs；codex-rs/core/src/agents_md.rs；codex-rs/core/config.schema.json；codex-rs/cli/src/mcp_cmd.rs；codex-rs/utils/home-dir/src/lib.rs；README.md
- 官方 issue：https://github.com/openai/codex/issues/8369（含 #8400、#8943、PR #8801 引用）
- 官方文档镜像：https://doc.jarvisuni.com/openai/codex/mcp 、/config-basic 、/guides/agents-md
- 官方文档搜索摘要：https://developers.openai.com/codex/skills 、/codex/models 、/codex/windows
