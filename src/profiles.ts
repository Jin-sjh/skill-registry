// Agent Profile：把 agent 从「字符串前缀」升级为「描述符表」。
//
// 每个 profile 描述一种编码工具的技能落地约定：路径、受管技能判定文件、
// 视图格式。内置常见工具（A 档原生 SKILL.md 同构），用户可通过
// ~/.config/skills/agents.toml 注册自定义 agent（同名覆盖内置）。
//
// 本模块只依赖 node + smol-toml，不依赖 config.ts，保证在 ESM 求值顺序上
// 先于 config.ts 执行（agent.ts -> profiles.ts -> config.ts）。

import { homedir } from 'node:os';
import { BUILTIN_ADAPTERS } from './adapters/builtin/index.js';
import { agentsTomlPath, loadUserAdapters, templateAdapter, toLegacyProfile } from './adapters/load.js';
import type { AgentProfile } from './adapters/schema.js';

// 类型定义已移到 adapters/schema.ts，这里重新导出，保持既有 import 路径可用。
export type {
  AgentProfile,
  McpConfigPaths,
  ModelConfig,
  ModelConfigShape,
  ViewFormat,
} from './adapters/schema.js';

const home = homedir();

// 内置 profile 表现在由 adapters/builtin/* 的适配描述派生（toLegacyProfile），
// 输出与改造前逐字段一致（test/profiles-snapshot.test.ts 守住）。
// cursor/windsurf（.mdc 规则模型）已决策本期不做，未内置；确有需要时用户可通过 agents.toml 自定义。
//
// linkStyle 说明：workbuddy/codebuddy 经实测可跟随目录级 symlink，沿用 'dir'；
// 其余外部工具（claude-code/codex/gemini/copilot/trae）采用 'contents' 模式，
// 因 Claude Code 等不跟随 ~/.claude/skills 下的目录级 symlink（见 GitHub #37590/#25367）。
const BUILTIN: AgentProfile[] = BUILTIN_ADAPTERS.map((a) => toLegacyProfile(a, home));

export const AGENTS_TOML_PATH = agentsTomlPath(home);

// agents.toml 格式：
//   [[agents]]
//   name = "my-agent"
//   view_dir = "~/.my-agent/skills"
//   project_view_name = ".my-agent"
//   skill_marker = "SKILL.md"
//   view_format = "native"
//   link_style = "contents"   # 可选：dir（默认）| contents
//   mcp_project = ".mcp.json" # 可选：harness MCP 项目级配置路径
//   mcp_user = "~/.my-agent/.mcp.json" # 可选：harness MCP 用户级配置路径
//   model_kind = "file"       # 可选：file（写配置）| ui-only（仅提示）
//   model_shape = "codebuddy-models" # 可选：codebuddy-models | claude-settings | none
//   model_path = ".my-agent/models.json" # 可选：项目级模型配置路径
//   model_file = "~/.my-agent/models.json" # 可选：用户级模型配置路径
//   model_field = "model"     # 可选：模型字段名提示
//   aliases = ["my"]
const USER: AgentProfile[] = loadUserAdapters(home).map((a) => toLegacyProfile(a, home));

// 未知 agent 的兜底：沿用旧模板推导（~/.<name>/skills 等），保持向后兼容。
const templateProfile = (name: string): AgentProfile => toLegacyProfile(templateAdapter(name), home);

// 按名字/alias 解析 profile：用户定义 > 内置 > 模板推导。
export function resolveProfile(name: string): AgentProfile {
  const lower = name.toLowerCase();
  const hit = [...USER, ...BUILTIN].find(
    (x) => x.name.toLowerCase() === lower || x.aliases.some((a) => a.toLowerCase() === lower),
  );
  return hit ?? templateProfile(lower);
}

// 全部已知 agent（用户 + 内置，用户覆盖同名内置），用于 help / doctor 提示。
export function allProfiles(): AgentProfile[] {
  const userNames = new Set(USER.map((x) => x.name));
  return [...USER, ...BUILTIN.filter((x) => !userNames.has(x.name))];
}

// 内置 agent 名单（固定顺序，不含用户自定义），用于桌面端决定「第一个已检测到」的先后。
export function builtinAgentNames(): string[] {
  return BUILTIN.map((x) => x.name);
}

export const KNOWN_AGENT_NAMES: string[] = allProfiles().map((x) => x.name);
