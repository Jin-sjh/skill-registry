// Agent Profile：把 agent 从「字符串前缀」升级为「描述符表」。
//
// 每个 profile 描述一种编码工具的技能落地约定：路径、受管技能判定文件、
// 视图格式。内置常见工具（A 档原生 SKILL.md 同构），用户可通过
// ~/.config/skills/agents.toml 注册自定义 agent（同名覆盖内置）。
//
// 本模块只依赖 node + smol-toml，不依赖 config.ts，保证在 ESM 求值顺序上
// 先于 config.ts 执行（agent.ts -> profiles.ts -> config.ts）。

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';

export type ViewFormat = 'native' | 'projection' | 'concat';

// MCP 配置文件路径约定（相对项目根或绝对/~ 路径）
export interface McpConfigPaths {
  project: string; // 项目级，如 '.mcp.json'
  user: string; // 用户级，如 '~/.codebuddy/.mcp.json'
}

// 模型配置的结构形态（决定 harness.ts 中投影器的写入方式）
export type ModelConfigShape =
  | 'codebuddy-models' // models.json：models 数组 + availableModels 收窄
  | 'claude-settings' // settings.json：顶层 model 字段（单值覆盖）
  | 'none';

export interface ModelConfig {
  kind: 'file' | 'ui-only'; // file=可写配置；ui-only=仅提示 UI 选择
  shape?: ModelConfigShape; // kind=file 时指定结构
  path?: string; // 项目级配置路径（相对项目根）
  filePath?: string; // 用户级配置路径（绝对或 ~）
  field?: string; // 模型字段名提示（如 'model'）
}

export interface AgentProfile {
  name: string; // claude-code, codex, gemini, trae, copilot...
  registryDir: string; // 真源目录（share_registry=false 时的专属 registry）
  viewDir: string; // 全局视图目录
  configDir: string; // 配置文件目录（含 config.toml 与 lock）
  projectViewName: string; // 项目视图目录名（如 .claude, .codex, .trae）
  skillMarker: string; // 受管技能判定文件，默认 "SKILL.md"
  viewFormat: ViewFormat; // 物化策略
  // 目录级 symlink 的落地方式：
  //  - 'dir'：整个技能目录 symlink（pnpm 式，要求消费方跟随目录 symlink）
  //  - 'contents'：真实目录 + 内部分文件 symlink（兼容不跟随目录 symlink 的工具，如 Claude Code）
  linkStyle: 'dir' | 'contents';
  aliases: string[]; // 如 "claude" -> "claude-code"
  mcpConfigPaths?: McpConfigPaths; // MCP 配置文件路径约定（harness 投影目标）
  modelConfig?: ModelConfig; // 模型配置约定（harness 投影目标）
}

const home = homedir();
// 展开开头的 ~；用 join 规范分隔符，避免 Windows 上出现 C:\Users\x/.claude 这类混用路径。
const p = (s: string): string => (s === '~' || s.startsWith('~/') || s.startsWith('~\\') ? join(home, s.slice(1)) : s);

function b(
  name: string,
  view: string,
  projView: string,
  cfgDir: string,
  aliases: string[] = [],
  linkStyle: 'dir' | 'contents' = 'dir',
  mcpConfigPaths?: McpConfigPaths,
  modelConfig?: ModelConfig,
): AgentProfile {
  return {
    name,
    registryDir: p(`~/.${name}/skills-registry`),
    viewDir: p(view),
    configDir: p(cfgDir),
    projectViewName: projView,
    skillMarker: 'SKILL.md',
    viewFormat: 'native',
    linkStyle,
    aliases,
    mcpConfigPaths: mcpConfigPaths
      ? { project: mcpConfigPaths.project, user: p(mcpConfigPaths.user) }
      : undefined,
    modelConfig: modelConfig
      ? { ...modelConfig, filePath: modelConfig.filePath ? p(modelConfig.filePath) : undefined }
      : undefined,
  };
}

// 内置 profile 表。cursor/windsurf（.mdc 规则模型）已决策本期不做，未内置；
// 确有需要时用户可通过 agents.toml 自定义（view_format = "projection"）。
//
// linkStyle 说明：workbuddy/codebuddy 经实测可跟随目录级 symlink，沿用 'dir'；
// 其余外部工具（claude-code/codex/gemini/copilot/trae）采用 'contents' 模式，
// 因 Claude Code 等不跟随 ~/.claude/skills 下的目录级 symlink（见 GitHub #37590/#25367）。
//
// mcpConfigPaths / modelConfig：harness 投影目标。仅配置了官方文档确认的路径；
// 未配置的 agent 在 harness use 时提示「该 agent 不支持 MCP/模型投影」。
//   - workbuddy/codebuddy 同源，MCP 沿用 .mcp.json，模型用 models.json（CodeBuddy 官方文档确认）；
//   - claude-code：.mcp.json + settings.json 顶层 model（官方确认）；
//   - cursor：.cursor/mcp.json（官方确认），模型 ui-only（仅 UI 选择）；
//   - copilot：.mcp.json（官方确认），模型 ui-only；
//   - codex/gemini/trae：MCP 与模型配置路径未经官方文档确证，暂不配置。
const BUILTIN: AgentProfile[] = [
  b(
    'workbuddy',
    '~/.workbuddy/skills',
    '.workbuddy',
    '~/.config/skills',
    [],
    'dir',
    { project: '.mcp.json', user: '~/.workbuddy/.mcp.json' },
    { kind: 'file', shape: 'codebuddy-models', path: '.workbuddy/models.json', filePath: '~/.workbuddy/models.json' },
  ),
  b(
    'codebuddy',
    '~/.codebuddy/skills',
    '.codebuddy',
    '~/.config/skills-codebuddy',
    [],
    'dir',
    { project: '.mcp.json', user: '~/.codebuddy/.mcp.json' },
    { kind: 'file', shape: 'codebuddy-models', path: '.codebuddy/models.json', filePath: '~/.codebuddy/models.json' },
  ),
  b(
    'claude-code',
    '~/.claude/skills',
    '.claude',
    '~/.config/skills-claude-code',
    ['claude'],
    'contents',
    { project: '.mcp.json', user: '~/.claude.json' },
    { kind: 'file', shape: 'claude-settings', path: '.claude/settings.json', filePath: '~/.claude/settings.json', field: 'model' },
  ),
  b('codex', '~/.codex/skills', '.codex', '~/.config/skills-codex', [], 'contents'),
  b('gemini', '~/.gemini/skills', '.gemini', '~/.config/skills-gemini', [], 'contents'),
  b(
    'copilot',
    '~/.agents/skills',
    '.agents',
    '~/.config/skills-copilot',
    [],
    'contents',
    { project: '.mcp.json', user: '~/.agents/mcp.json' },
    { kind: 'ui-only' },
  ),
  b('trae', '~/.traecli/skills', '.trae', '~/.config/skills-trae', [], 'contents'),
];

export const AGENTS_TOML_PATH = join(home, '.config', 'skills', 'agents.toml');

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
function loadUserProfiles(): AgentProfile[] {
  if (!existsSync(AGENTS_TOML_PATH)) return [];
  try {
    const parsed = parse(readFileSync(AGENTS_TOML_PATH, 'utf8')) as Record<string, unknown>;
    const list = Array.isArray(parsed.agents) ? parsed.agents : [];
    return list
      .map((raw): AgentProfile | undefined => {
        const r = (raw ?? {}) as Record<string, unknown>;
        const name = String(r.name ?? '').trim();
        if (!name) return undefined;
        const fmt = String(r.view_format ?? 'native');
        const ls = String(r.link_style ?? 'dir');
        const modelKind = String(r.model_kind ?? '');
        const modelShape = String(r.model_shape ?? 'none');
        const mcpConfigPaths = r.mcp_project || r.mcp_user
          ? {
              project: p(String(r.mcp_project ?? '.mcp.json')),
              user: p(String(r.mcp_user ?? `~/.${name}/.mcp.json`)),
            }
          : undefined;
        const modelConfig: ModelConfig | undefined = modelKind === 'file' || modelKind === 'ui-only'
          ? {
              kind: modelKind,
              shape: (['codebuddy-models', 'claude-settings', 'none'] as ModelConfigShape[]).includes(modelShape as ModelConfigShape)
                ? (modelShape as ModelConfigShape)
                : 'none',
              path: r.model_path ? String(r.model_path) : undefined,
              filePath: r.model_file ? p(String(r.model_file)) : undefined,
              field: r.model_field ? String(r.model_field) : undefined,
            }
          : undefined;
        return {
          name,
          registryDir: p(String(r.registry_dir ?? `~/.${name}/skills-registry`)),
          viewDir: p(String(r.view_dir ?? `~/.${name}/skills`)),
          configDir: p(String(r.config_dir ?? `~/.config/skills-${name}`)),
          projectViewName: String(r.project_view_name ?? `.${name}`),
          skillMarker: String(r.skill_marker ?? 'SKILL.md'),
          viewFormat: (['native', 'projection', 'concat'] as ViewFormat[]).includes(fmt as ViewFormat)
            ? (fmt as ViewFormat)
            : 'native',
          linkStyle: ls === 'contents' ? 'contents' : 'dir',
          aliases: Array.isArray(r.aliases) ? r.aliases.map(String) : [],
          mcpConfigPaths,
          modelConfig,
        };
      })
      .filter((x): x is AgentProfile => Boolean(x));
  } catch {
    return [];
  }
}

// 未知 agent 的兜底：沿用旧模板推导（~/.<name>/skills 等），保持向后兼容。
function templateProfile(name: string): AgentProfile {
  return {
    name,
    registryDir: p(`~/.${name}/skills-registry`),
    viewDir: p(`~/.${name}/skills`),
    configDir: p(`~/.config/skills-${name}`),
    projectViewName: `.${name}`,
    skillMarker: 'SKILL.md',
    viewFormat: 'native',
    linkStyle: 'dir',
    aliases: [],
  };
}

const USER: AgentProfile[] = loadUserProfiles();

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
